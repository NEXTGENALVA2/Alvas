/**
 * After the sale: exchanges and refunds.
 *
 * An order can have any number of exchanges. Each one lists items coming back and items going out.
 * Items going out leave stock when the exchange is opened; items coming back go into stock when the
 * exchange is marked received. If the new items cost less, a refund is due for the difference.
 */
import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { getOrder, orderInclude, reserveLines, serializeOrder } from "./orders.ts";
import { locationOrDefault, move, takeForSale } from "./stock.ts";
import type { Prisma } from "../generated/prisma/client.ts";

export interface ExchangeLine {
  productId: string | null;
  variantId: string | null;
  name: string;
  quantity: number;
  unitPricePaisa: number;
}

export const EXCHANGE_STATUSES = ["OPEN", "SENT", "RECEIVED", "COMPLETED", "CANCELLED"] as const;
type ExStatus = (typeof EXCHANGE_STATUSES)[number];
const BACK_IN = new Set<ExStatus>(["RECEIVED", "COMPLETED"]);

export interface ExchangeInput {
  returnItems: { orderItemId?: string; productId?: string; variantId?: string; quantity: number }[];
  newItems: { productId: string; variantId?: string; quantity: number; unitPricePaisa?: number }[];
  reason?: string;
  deliveryChargePaisa?: number;
  note?: string;
  locationId?: string | null;
}

export async function openExchange(workspaceId: string, orderId: string, input: ExchangeInput, actorId: string) {
  const order = await getOrder(workspaceId, orderId);
  if (order.status === "CANCELLED") throw badRequest("This order was cancelled");
  if (!input.returnItems.length && !input.newItems.length) throw badRequest("Add the items coming back or going out");

  // Price returned items at what the customer paid for them on this order (or earlier exchanges).
  const returns: ExchangeLine[] = [];
  for (const r of input.returnItems) {
    if (r.quantity < 1) throw badRequest("Quantity must be at least 1");
    const item = r.orderItemId ? order.items.find((i) => i.id === r.orderItemId) : order.items.find((i) => i.productId === r.productId && (i.variantId ?? null) === (r.variantId ?? null));
    if (item) {
      returns.push({ productId: item.productId, variantId: item.variantId, name: item.name, quantity: r.quantity, unitPricePaisa: item.unitPricePaisa });
      continue;
    }
    if (!r.productId) throw badRequest("Pick the item coming back");
    const p = await prisma.product.findFirst({ where: { id: r.productId, workspaceId }, include: { variants: true } });
    if (!p) throw notFound("Product");
    const v = r.variantId ? p.variants.find((x) => x.id === r.variantId) : undefined;
    returns.push({ productId: p.id, variantId: v?.id ?? null, name: v ? `${p.name} (${v.name})` : p.name, quantity: r.quantity, unitPricePaisa: v?.pricePaisa ?? p.pricePaisa });
  }

  const delivery = Math.max(0, input.deliveryChargePaisa ?? 0);
  const ex = await prisma.$transaction(async (tx) => {
    const location = await locationOrDefault(tx, workspaceId, input.locationId ?? order.locationId);
    const lines = input.newItems.length ? await reserveLines(tx, workspaceId, input.newItems) : [];
    for (const l of lines) await takeForSale(tx, workspaceId, l, location.id, false, order.id, actorId);
    const outgoing: ExchangeLine[] = lines.map((l) => ({ productId: l.productId, variantId: l.variantId ?? null, name: l.name, quantity: l.quantity, unitPricePaisa: l.unitPricePaisa }));
    const diff = outgoing.reduce((n, l) => n + l.quantity * l.unitPricePaisa, 0) - returns.reduce((n, l) => n + l.quantity * l.unitPricePaisa, 0);
    const count = await tx.exchange.count({ where: { orderId } });
    const created = await tx.exchange.create({
      data: { workspaceId, orderId, number: count + 1, reason: input.reason ?? null, returnItems: returns as any, newItems: outgoing as any, priceDiffPaisa: diff, deliveryChargePaisa: delivery, note: input.note ?? null, createdById: actorId },
    });
    if (diff < 0) {
      await tx.refund.create({ data: { workspaceId, orderId, exchangeId: created.id, contactId: order.contactId, amountPaisa: -diff, reason: `Exchange ${count + 1} on order #${order.number}: new items cost less`, createdById: actorId } });
    }
    const parts = [returns.length ? `back: ${returns.map((l) => `${l.quantity} × ${l.name}`).join(", ")}` : "", outgoing.length ? `out: ${outgoing.map((l) => `${l.quantity} × ${l.name}`).join(", ")}` : ""].filter(Boolean).join("; ");
    const money = diff + delivery > 0 ? `, collect ${(diff + delivery) / 100}` : diff < 0 ? `, refund ${-diff / 100}` : "";
    await tx.orderEvent.create({ data: { orderId, status: order.status, note: `Exchange ${count + 1} opened (${parts}${money})`, actorType: "HUMAN", actorId } });
    return created;
  });
  await emitOrder(workspaceId, orderId);
  return ex;
}

/** Move an exchange along. Returned items go back into stock on RECEIVED or COMPLETED; cancelling puts new items back. */
export async function updateExchange(workspaceId: string, id: string, patch: { status?: ExStatus; trackingCode?: string | null; note?: string | null }, actorId: string) {
  const ex = await prisma.exchange.findFirst({ where: { id, workspaceId }, include: { order: { select: { number: true, status: true, locationId: true } } } });
  if (!ex) throw notFound("Exchange");
  const from = ex.status as ExStatus;
  const to = patch.status ?? from;
  if (from === "CANCELLED" || from === "COMPLETED") {
    if (to !== from) throw badRequest(`Exchange ${ex.number} is ${from.toLowerCase()}`);
  }
  if (BACK_IN.has(from) && (to === "OPEN" || to === "SENT")) throw badRequest("The returned items are already back in stock");
  if (BACK_IN.has(from) && to === "CANCELLED") throw badRequest("The returned items are already back in stock. Open a new exchange instead.");

  await prisma.$transaction(async (tx) => {
    const location = await locationOrDefault(tx, workspaceId, ex.order.locationId);
    if (!BACK_IN.has(from) && BACK_IN.has(to)) {
      for (const l of ex.returnItems as unknown as ExchangeLine[]) {
        if (l.productId) await move(tx, { workspaceId, productId: l.productId, variantId: l.variantId, locationId: location.id, change: l.quantity, kind: "exchange", reason: `Exchange ${ex.number} on #${ex.order.number}: returned`, actorId });
      }
    }
    if (to === "CANCELLED" && from !== "CANCELLED") {
      for (const l of ex.newItems as unknown as ExchangeLine[]) {
        if (l.productId) await move(tx, { workspaceId, productId: l.productId, variantId: l.variantId, locationId: location.id, change: l.quantity, kind: "exchange", reason: `Exchange ${ex.number} on #${ex.order.number}: cancelled`, actorId });
      }
      await tx.refund.updateMany({ where: { exchangeId: ex.id, status: "DUE" }, data: { status: "CANCELLED" } });
    }
    await tx.exchange.update({
      where: { id },
      data: { status: to, trackingCode: patch.trackingCode === undefined ? undefined : patch.trackingCode, note: patch.note === undefined ? undefined : patch.note, completedAt: to === "COMPLETED" ? new Date() : undefined },
    });
    if (to !== from) await tx.orderEvent.create({ data: { orderId: ex.orderId, status: ex.order.status, note: `Exchange ${ex.number}: ${to.toLowerCase()}`, actorType: "HUMAN", actorId } });
  });
  await emitOrder(workspaceId, ex.orderId);
  return prisma.exchange.findUniqueOrThrow({ where: { id } });
}

// ---------- refunds ----------

export async function listRefunds(workspaceId: string, status?: string) {
  const rows = await prisma.refund.findMany({
    where: { workspaceId, ...(status ? { status } : {}) },
    include: { order: { select: { number: true, customerName: true, phone: true, paymentMode: true } } },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 300,
  });
  const due = await prisma.refund.aggregate({ where: { workspaceId, status: "DUE" }, _sum: { amountPaisa: true }, _count: true });
  return {
    items: rows.map((r) => ({ id: r.id, orderId: r.orderId, orderNumber: r.order?.number ?? null, customer: r.order?.customerName ?? null, phone: r.order?.phone ?? null, amountPaisa: r.amountPaisa, reason: r.reason, status: r.status, method: r.method, reference: r.reference, paidAt: r.paidAt, createdAt: r.createdAt, exchangeId: r.exchangeId })),
    due: { count: due._count, amountPaisa: due._sum.amountPaisa ?? 0 },
  };
}

export async function createRefund(workspaceId: string, input: { orderId?: string; amountPaisa: number; reason: string; method?: string }, actorId: string) {
  let contactId: string | null = null;
  if (input.orderId) {
    const o = await getOrder(workspaceId, input.orderId);
    contactId = o.contactId;
    const already = (await prisma.refund.aggregate({ where: { orderId: o.id, status: { in: ["DUE", "PAID"] } }, _sum: { amountPaisa: true } }))._sum.amountPaisa ?? 0;
    if (already + input.amountPaisa > o.totalPaisa) throw badRequest(`Refunds would be more than the order total (${o.totalPaisa / 100})`);
    await prisma.orderEvent.create({ data: { orderId: o.id, status: o.status, note: `Refund due: ${input.amountPaisa / 100}, ${input.reason}`, actorType: "HUMAN", actorId } });
  }
  const r = await prisma.refund.create({ data: { workspaceId, orderId: input.orderId ?? null, contactId, amountPaisa: input.amountPaisa, reason: input.reason, method: input.method ?? null, createdById: actorId } });
  if (input.orderId) await emitOrder(workspaceId, input.orderId);
  return r;
}

/** Mark a refund as paid out. A fully refunded order shows payment status Refunded. */
export async function payRefund(workspaceId: string, id: string, input: { method: string; reference?: string }, actorId: string) {
  const r = await prisma.refund.findFirst({ where: { id, workspaceId } });
  if (!r) throw notFound("Refund");
  if (r.status !== "DUE") throw badRequest(`This refund is ${r.status.toLowerCase()}`);
  await prisma.$transaction(async (tx) => {
    await tx.refund.update({ where: { id }, data: { status: "PAID", method: input.method, reference: input.reference ?? null, paidAt: new Date() } });
    if (r.orderId) {
      const o = await tx.order.findUniqueOrThrow({ where: { id: r.orderId } });
      const paidBack = (await tx.refund.aggregate({ where: { orderId: r.orderId, status: "PAID" }, _sum: { amountPaisa: true } }))._sum.amountPaisa ?? 0;
      const data: Prisma.OrderUpdateInput = { events: { create: { status: o.status, note: `Refunded ${r.amountPaisa / 100} by ${input.method}${input.reference ? `, ${input.reference}` : ""}`, actorType: "HUMAN", actorId } } };
      if (o.paidPaisa > 0 && paidBack >= o.paidPaisa) data.paymentStatus = "REFUNDED";
      await tx.order.update({ where: { id: o.id }, data });
    }
  });
  if (r.orderId) await emitOrder(workspaceId, r.orderId);
  return prisma.refund.findUniqueOrThrow({ where: { id } });
}

export async function cancelRefund(workspaceId: string, id: string) {
  const r = await prisma.refund.findFirst({ where: { id, workspaceId } });
  if (!r) throw notFound("Refund");
  if (r.status !== "DUE") throw badRequest(`This refund is ${r.status.toLowerCase()}`);
  return prisma.refund.update({ where: { id }, data: { status: "CANCELLED" } });
}

async function emitOrder(workspaceId: string, orderId: string) {
  const o = await prisma.order.findUnique({ where: { id: orderId }, include: orderInclude });
  if (o) emitToWorkspace(workspaceId, "order.updated", serializeOrder(o));
}
