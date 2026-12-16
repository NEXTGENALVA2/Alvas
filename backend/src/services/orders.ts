import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound, conflict } from "../lib/errors.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { afterOrderChange } from "./automation.ts";
import { decryptJson } from "../lib/crypto.ts";
import { getProvider, runnerFor, servesCountry } from "../couriers/index.ts";
import { formatTaka } from "../lib/money.ts";
import type { ActorType, ChannelType, OrderSource, OrderStatus, PaymentMode, PaymentStatus } from "../generated/prisma/enums.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { orderVia } from "./orderLinks.ts";

export const orderInclude = {
  items: true,
  events: { orderBy: { createdAt: "asc" } },
  payments: { orderBy: { createdAt: "asc" } },
  links: { include: { conversation: { select: { id: true, channel: { select: { type: true, name: true } }, contact: { select: { name: true } } } } }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.OrderInclude;
export type OrderFull = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

/** Pick the delivery zone whose keywords appear in the address, else the default zone. */
export async function deliveryZoneFor(workspaceId: string, address: string | null | undefined) {
  const zones = await prisma.deliveryZone.findMany({ where: { workspaceId } });
  const a = (address ?? "").toLowerCase();
  const hit = zones.find((z) => z.keywords.some((k) => a.includes(k.toLowerCase())));
  return hit ?? zones.find((z) => z.isDefault) ?? zones[0] ?? null;
}

export interface CreateOrderInput {
  workspaceId: string;
  contactId: string;
  conversationId?: string | null;
  /** unitPricePaisa overrides the catalog price (a counter discount on one line). */
  items: { productId?: string; sku?: string; barcode?: string; variantId?: string; quantity: number; unitPricePaisa?: number }[];
  customerName: string;
  phone?: string | null;
  address: string;
  paymentMode?: PaymentMode;
  deliveryChargePaisa?: number;
  note?: string;
  actorType: ActorType;
  actorId?: string | null;
  source?: OrderSource;
  status?: OrderStatus;
  channelType?: ChannelType | null;
  discountPaisa?: number;
  taxPaisa?: number;
  paymentStatus?: PaymentStatus;
  paidPaisa?: number;
  shiftId?: string | null;
  customerCountry?: string | null;
  /** First line of the order timeline. */
  eventNote?: string;
  /** How it came in when the source does not say: chat, comment, phone, manual. */
  origin?: string | null;
}

type Tx = Prisma.TransactionClient;
export interface OrderLine {
  productId: string;
  variantId?: string;
  name: string;
  quantity: number;
  unitPricePaisa: number;
  unitCostPaisa: number;
}

/**
 * Look up each item (by id, SKU or barcode), take it out of stock atomically, and snapshot name,
 * price and cost. Throws if anything is short, so the whole order rolls back.
 */
export async function reserveLines(tx: Tx, workspaceId: string, items: CreateOrderInput["items"]): Promise<OrderLine[]> {
  const lines: OrderLine[] = [];
  for (const it of items) {
    if (it.quantity < 1) throw badRequest("Quantity must be at least 1");
    let variantId = it.variantId;
    let product = null as Prisma.ProductGetPayload<{ include: { variants: true } }> | null;
    if (it.productId || it.sku) {
      product = await tx.product.findFirst({ where: { workspaceId, active: true, ...(it.productId ? { id: it.productId } : { sku: it.sku ?? "" }) }, include: { variants: true } });
    } else if (it.barcode) {
      product = await tx.product.findFirst({ where: { workspaceId, active: true, OR: [{ barcode: it.barcode }, { sku: it.barcode }, { variants: { some: { OR: [{ barcode: it.barcode }, { sku: it.barcode }] } } }] }, include: { variants: true } });
      if (product && !variantId) variantId = product.variants.find((v) => v.barcode === it.barcode || v.sku === it.barcode)?.id;
    }
    if (!product) throw badRequest(`Product ${it.productId ?? it.sku ?? it.barcode} not found`);
    const variant = variantId ? product.variants.find((v) => v.id === variantId) : undefined;
    if (variantId && !variant) throw badRequest(`Variant not found for ${product.name}`);
    const stock = variant ? variant.stock : product.stock;
    if (stock < it.quantity) throw conflict(`Only ${stock} of ${product.name}${variant ? ` (${variant.name})` : ""} in stock`);
    // Atomic decrement guarded by stock, so two orders can never oversell.
    const updated = variant
      ? await tx.productVariant.updateMany({ where: { id: variant.id, stock: { gte: it.quantity } }, data: { stock: { decrement: it.quantity } } })
      : await tx.product.updateMany({ where: { id: product.id, stock: { gte: it.quantity } }, data: { stock: { decrement: it.quantity } } });
    if (updated.count === 0) throw conflict(`${product.name} just went out of stock`);
    lines.push({
      productId: product.id,
      variantId: variant?.id,
      name: variant ? `${product.name} (${variant.name})` : product.name,
      quantity: it.quantity,
      unitPricePaisa: it.unitPricePaisa ?? variant?.pricePaisa ?? product.pricePaisa,
      unitCostPaisa: variant?.costPaisa ?? product.costPaisa,
    });
  }
  return lines;
}

export async function createOrder(input: CreateOrderInput): Promise<OrderFull> {
  if (!input.items.length) throw badRequest("An order needs at least one item");
  const conv = input.conversationId
    ? await prisma.conversation.findFirst({ where: { id: input.conversationId, workspaceId: input.workspaceId }, include: { channel: true } })
    : null;

  // Read the delivery zone before the transaction: a query on the global client inside it would wait for a
  // second connection, and on a single-connection database (local dev) that never comes.
  const zone = input.deliveryChargePaisa === undefined ? await deliveryZoneFor(input.workspaceId, input.address) : null;

  const order = await prisma.$transaction(async (tx) => {
    const lines = await reserveLines(tx, input.workspaceId, input.items);
    const subtotal = lines.reduce((n, l) => n + l.quantity * l.unitPricePaisa, 0);
    const delivery = input.deliveryChargePaisa ?? zone?.chargePaisa ?? 0;
    const discount = Math.max(0, input.discountPaisa ?? 0);
    const tax = Math.max(0, input.taxPaisa ?? 0);
    if (discount > subtotal) throw badRequest("The discount is more than the items cost");
    const total = subtotal + delivery - discount + tax;
    const status = input.status ?? "CONFIRMED";
    const last = await tx.order.findFirst({ where: { workspaceId: input.workspaceId }, orderBy: { number: "desc" }, select: { number: true } });
    const number = (last?.number ?? 1000) + 1;

    const created = await tx.order.create({
      data: {
        workspaceId: input.workspaceId,
        number,
        contactId: input.contactId,
        conversationId: conv?.id,
        channelType: conv?.channel.type ?? input.channelType ?? null,
        origin: input.origin ?? (input.source === "POS" ? "pos" : input.source === "STOREFRONT" ? "website" : conv || input.channelType ? "chat" : "manual"),
        status,
        source: input.source ?? "ONLINE",
        paymentMode: input.paymentMode ?? "COD",
        paymentStatus: input.paymentStatus ?? "UNPAID",
        paidPaisa: input.paidPaisa ?? 0,
        discountPaisa: discount,
        taxPaisa: tax,
        shiftId: input.shiftId ?? null,
        customerCountry: input.customerCountry ?? null,
        customerName: input.customerName,
        phone: input.phone,
        address: input.address,
        subtotalPaisa: subtotal,
        deliveryChargePaisa: delivery,
        totalPaisa: total,
        createdByType: input.actorType,
        createdById: input.actorId ?? null,
        note: input.note,
        items: { create: lines },
        events: { create: { status, actorType: input.actorType, actorId: input.actorId ?? null, note: input.eventNote ?? "Order placed" } },
        ...(conv ? { links: { create: { workspaceId: input.workspaceId, conversationId: conv.id, reason: "placed", linkedById: input.actorId ?? null, linkedByType: input.actorType } } } : {}),
      },
      include: orderInclude,
    });

    await tx.contact.update({
      where: { id: input.contactId },
      data: {
        lifetimePaisa: { increment: created.totalPaisa },
        phone: input.phone ?? undefined,
        address: input.address,
        name: input.customerName,
      },
    });
    if (conv) await tx.conversation.update({ where: { id: conv.id }, data: { label: "ORDER" } });
    // A lead for this contact that is still open becomes Won.
    await tx.lead.updateMany({
      where: { workspaceId: input.workspaceId, contactId: input.contactId, stage: { in: ["NEW", "CONTACTED", "QUALIFIED"] } },
      data: { stage: "WON", note: `Order ${number}` },
    });
    return created;
  });

  if (conv) await postOrderCard(order);
  emitToWorkspace(input.workspaceId, "order.updated", serializeOrder(order));
  afterOrderChange(input.workspaceId, order.id, order.status);
  return order;
}

/** The inline order card ("Order #1042 placed") inside the chat thread. */
export async function postOrderCard(order: OrderFull) {
  if (!order.conversationId) return;
  const msg = await prisma.message.create({
    data: {
      workspaceId: order.workspaceId,
      conversationId: order.conversationId,
      direction: "OUT",
      senderType: "SYSTEM",
      type: "ORDER_CARD",
      text: `Order #${order.number} placed, ${formatTaka(order.totalPaisa)}`,
      orderId: order.id,
      deliveryStatus: "SENT",
    },
  });
  emitToWorkspace(order.workspaceId, "message.created", { conversationId: order.conversationId, message: msg });
}

export async function setOrderStatus(workspaceId: string, orderId: string, status: OrderStatus, actor: { type: ActorType; id?: string | null }, note?: string) {
  const order = await prisma.order.findFirst({ where: { id: orderId, workspaceId, deletedAt: null } });
  if (!order) throw notFound("Order");
  if (order.status === status) return getOrder(workspaceId, orderId);
  const updated = await prisma.$transaction(async (tx) => {
    // Returned or cancelled orders go back into stock and come off the customer's lifetime value.
    if ((status === "RETURNED" || status === "CANCELLED") && !["RETURNED", "CANCELLED"].includes(order.status)) {
      const items = await tx.orderItem.findMany({ where: { orderId } });
      for (const it of items) {
        if (it.variantId) await tx.productVariant.update({ where: { id: it.variantId }, data: { stock: { increment: it.quantity } } });
        else if (it.productId) await tx.product.update({ where: { id: it.productId }, data: { stock: { increment: it.quantity } } });
      }
      await tx.contact.update({ where: { id: order.contactId }, data: { lifetimePaisa: { decrement: order.totalPaisa } } });
    }
    return tx.order.update({
      where: { id: orderId },
      data: { status, events: { create: { status, note, actorType: actor.type, actorId: actor.id ?? null } } },
      include: orderInclude,
    });
  });
  emitToWorkspace(workspaceId, "order.updated", serializeOrder(updated));
  afterOrderChange(workspaceId, orderId, status);
  return updated;
}

/** The account to book with: the one named, else the workspace's default, else its first active account. */
export async function courierAccountFor(workspaceId: string, providerKey?: string | null) {
  if (providerKey) {
    const p = getProvider(providerKey);
    const a = await prisma.courierAccount.findUnique({ where: { workspaceId_provider: { workspaceId, provider: p.key } } });
    if (!a || !a.active) throw badRequest(`Connect your ${p.name} account in Store settings first`);
    return a;
  }
  const a = await prisma.courierAccount.findFirst({ where: { workspaceId, active: true }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  if (!a) throw badRequest("Connect a courier in Store settings first");
  return a;
}

export async function bookCourier(workspaceId: string, orderId: string, providerKey: string | null | undefined, actor: { type: ActorType; id?: string | null }, extra: { trackingCode?: string; feePaisa?: number } = {}) {
  const order = await prisma.order.findFirst({ where: { id: orderId, workspaceId, deletedAt: null }, include: { workspace: { select: { country: true, currency: true } } } });
  if (!order) throw notFound("Order");
  if (order.consignmentId) throw conflict(`Order ${order.number} is already booked with ${order.courierProvider}`);
  if (!order.phone) throw badRequest("The order needs a phone number before booking a courier");
  const account = await courierAccountFor(workspaceId, providerKey);
  const provider = getProvider(account.provider);
  const { country, currency } = order.workspace;
  if (!servesCountry(provider, country)) throw badRequest(`${provider.name} does not ship from ${country}`);
  // Collect only what is still unpaid: a partly paid order sends the rest as cash on delivery.
  const due = Math.max(0, order.totalPaisa - order.paidPaisa);
  const cod = order.paymentStatus !== "PAID" && due > 0 && ["COD", "MIXED"].includes(order.paymentMode) ? { amountMinor: due, currency } : null;
  if (cod && !provider.capabilities.cod) throw badRequest(`${provider.name} cannot collect cash on delivery. Mark the order as prepaid or pick another courier.`);
  if (cod && provider.codCurrencies?.length && !provider.codCurrencies.includes(currency)) throw badRequest(`${provider.name} collects cash on delivery in ${provider.codCurrencies.join(", ")} only`);
  const creds = decryptJson<Record<string, string>>(account.credentialsEnc);
  const res = await runnerFor(provider.key).book(creds, {
    reference: String(order.number),
    recipient: { name: order.customerName, phone: order.phone, address: { line1: order.address, country } },
    cod,
    note: order.note ?? undefined,
    trackingCode: extra.trackingCode,
  });
  const updated = await prisma.order.update({
    where: { id: orderId },
    data: {
      courierProvider: provider.key,
      consignmentId: res.consignmentId,
      trackingCode: res.trackingCode,
      courierFeePaisa: extra.feePaisa ?? res.feeMinor ?? 0,
      status: "PICKUP_BOOKED",
      events: { create: { status: "PICKUP_BOOKED", note: `${provider.name} pickup booked, tracking ${res.trackingCode}`, actorType: actor.type, actorId: actor.id ?? null } },
    },
    include: orderInclude,
  });
  emitToWorkspace(workspaceId, "order.updated", serializeOrder(updated));
  afterOrderChange(workspaceId, orderId, "PICKUP_BOOKED");
  return updated;
}

export async function getOrder(workspaceId: string, orderId: string) {
  const o = await prisma.order.findFirst({ where: { id: orderId, workspaceId, deletedAt: null }, include: orderInclude });
  if (!o) throw notFound("Order");
  return o;
}

const courierName = (key: string | null) => {
  if (!key) return null;
  try {
    return getProvider(key).name;
  } catch {
    return key;
  }
};

/** Profit on one order: what the items sold for, less what they cost, plus delivery collected, less the courier's fee. */
export function orderProfit(o: Pick<OrderFull, "items" | "subtotalPaisa" | "discountPaisa" | "deliveryChargePaisa" | "courierFeePaisa" | "status">) {
  const cogs = o.items.reduce((n, i) => n + i.quantity * i.unitCostPaisa, 0);
  const revenue = o.subtotalPaisa - o.discountPaisa;
  const lost = o.status === "RETURNED" || o.status === "CANCELLED";
  // A returned parcel earns nothing and still costs the courier fee; a cancelled one costs nothing.
  const profit = lost ? -(o.status === "RETURNED" ? o.courierFeePaisa : 0) : revenue - cogs + o.deliveryChargePaisa - o.courierFeePaisa;
  return { cogsPaisa: cogs, profitPaisa: profit, marginPct: !lost && revenue ? Math.round(((revenue - cogs) / revenue) * 1000) / 10 : null, costKnown: o.items.every((i) => i.unitCostPaisa > 0) };
}

export function serializeOrder(o: OrderFull) {
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    source: o.source,
    paymentMode: o.paymentMode,
    paymentStatus: o.paymentStatus,
    paidPaisa: o.paidPaisa,
    duePaisa: Math.max(0, o.totalPaisa - o.paidPaisa),
    discountPaisa: o.discountPaisa,
    taxPaisa: o.taxPaisa,
    courierFeePaisa: o.courierFeePaisa,
    customerCountry: o.customerCountry,
    payments: o.payments.map((p) => ({ id: p.id, method: p.method, status: p.status, amountPaisa: p.amountPaisa, currency: p.currency, transactionId: p.transactionId, paidAt: p.paidAt, createdAt: p.createdAt })),
    customerName: o.customerName,
    phone: o.phone,
    address: o.address,
    contactId: o.contactId,
    conversationId: o.conversationId,
    channel: o.channelType,
    items: o.items.map((i) => ({ id: i.id, productId: i.productId, variantId: i.variantId, name: i.name, quantity: i.quantity, unitPricePaisa: i.unitPricePaisa, unitCostPaisa: i.unitCostPaisa })),
    subtotalPaisa: o.subtotalPaisa,
    deliveryChargePaisa: o.deliveryChargePaisa,
    totalPaisa: o.totalPaisa,
    courier: o.courierProvider,
    courierName: courierName(o.courierProvider),
    consignmentId: o.consignmentId,
    trackingCode: o.trackingCode,
    createdBy: o.createdByType,
    createdById: o.createdById,
    note: o.note,
    timeline: o.events.map((e) => ({ status: e.status, note: e.note, by: e.actorType, at: e.createdAt })),
    createdAt: o.createdAt,
    via: orderVia(o),
    links: o.links.map((l) => ({ conversationId: l.conversationId, reason: l.reason, channel: l.conversation.channel.type, page: l.conversation.channel.name, name: l.conversation.contact.name, at: l.createdAt })),
    ...orderProfit(o),
  };
}
