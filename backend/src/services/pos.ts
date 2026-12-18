import { prisma } from "../lib/prisma.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";
import { phoneKey } from "../integrations/common.ts";
import { createOrder } from "./orders.ts";
import type { PaymentMode } from "../generated/prisma/enums.ts";

/** Money methods at the counter. Kept as plain strings in Payment.method. */
export const COUNTER_METHODS = ["cash", "card", "bkash", "nagad", "rocket", "bank"] as const;
export type CounterMethod = (typeof COUNTER_METHODS)[number];

const MODE_OF: Record<string, PaymentMode> = { cash: "CASH", card: "CARD", bkash: "BKASH", nagad: "NAGAD" };

export async function currentShift(workspaceId: string, register = "Main counter") {
  return prisma.registerShift.findFirst({ where: { workspaceId, register, closedAt: null }, orderBy: { openedAt: "desc" } });
}

/** Find the customer by phone, or make one. Walk-ins without a phone share one "Walk-in customer" contact. */
async function counterContact(workspaceId: string, customer?: { name?: string; phone?: string } | null) {
  const phone = customer?.phone?.trim();
  if (phone) {
    const key = phoneKey(phone);
    const hit = key.length >= 8 ? (await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM "Contact" WHERE "workspaceId" = ${workspaceId} AND "deletedAt" IS NULL AND right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = ${key} LIMIT 1`)[0] : undefined;
    if (hit) return { id: hit.id, name: customer?.name?.trim() || null };
    const c = await prisma.contact.create({ data: { workspaceId, name: customer?.name?.trim() || `Customer ${phone}`, phone, source: "Shop counter" } });
    return { id: c.id, name: c.name };
  }
  const walkIn = await prisma.contact.findFirst({ where: { workspaceId, source: "Walk-in", deletedAt: null } });
  if (walkIn) return { id: walkIn.id, name: customer?.name?.trim() || walkIn.name };
  const c = await prisma.contact.create({ data: { workspaceId, name: "Walk-in customer", source: "Walk-in" } });
  return { id: c.id, name: customer?.name?.trim() || c.name };
}

export interface CounterSale {
  workspaceId: string;
  userId: string;
  register?: string;
  /** The outlet selling; its stock goes down. Defaults to the default location. */
  locationId?: string | null;
  items: { productId?: string; barcode?: string; variantId?: string; quantity: number; unitPricePaisa?: number }[];
  discountPaisa?: number;
  /** Percent of (items - discount). */
  taxPercent?: number;
  payments: { method: CounterMethod; amountPaisa: number; reference?: string }[];
  customer?: { name?: string; phone?: string } | null;
  /** Let the customer take the goods and pay the rest later (baki). Needs a phone number. */
  allowDue?: boolean;
  note?: string;
}

/**
 * Ring up a sale at the counter: stock comes off, the order is marked delivered, and each payment
 * (cash, card, bKash...) is recorded. Cash beyond the total is change, not income.
 */
export async function ringUp(s: CounterSale) {
  if (!s.items.length) throw badRequest("Add at least one item");
  if (s.items.some((i) => !i.productId && !i.barcode)) throw badRequest("Each item needs a product or a barcode");
  const shift = await currentShift(s.workspaceId, s.register);
  const contact = await counterContact(s.workspaceId, s.customer);

  // Price the basket first (without touching stock) so we can check the payments before creating anything.
  const products = await prisma.product.findMany({
    where: { workspaceId: s.workspaceId, active: true, OR: s.items.map((i) => (i.productId ? { id: i.productId } : { OR: [{ barcode: i.barcode }, { sku: i.barcode }, { variants: { some: { OR: [{ barcode: i.barcode }, { sku: i.barcode }] } } }] })) },
    include: { variants: true },
  });
  let subtotal = 0;
  for (const it of s.items) {
    const p = products.find((x) => x.id === it.productId || x.barcode === it.barcode || x.sku === it.barcode || x.variants.some((v) => v.barcode === it.barcode || v.sku === it.barcode));
    if (!p) throw badRequest(`Product ${it.productId ?? it.barcode} not found`);
    const v = it.variantId ? p.variants.find((x) => x.id === it.variantId) : p.variants.find((x) => it.barcode && (x.barcode === it.barcode || x.sku === it.barcode));
    subtotal += (it.unitPricePaisa ?? v?.pricePaisa ?? p.pricePaisa) * it.quantity;
  }
  const discount = Math.max(0, s.discountPaisa ?? 0);
  if (discount > subtotal) throw badRequest("The discount is more than the items cost");
  const tax = Math.round(((subtotal - discount) * Math.max(0, s.taxPercent ?? 0)) / 100);
  const total = subtotal - discount + tax;

  const tendered = s.payments.reduce((n, p) => n + Math.max(0, p.amountPaisa), 0);
  const cashIn = s.payments.filter((p) => p.method === "cash").reduce((n, p) => n + p.amountPaisa, 0);
  const nonCash = tendered - cashIn;
  if (nonCash > total) throw badRequest("Card and mobile payments are more than the total. Only cash can give change.");
  const change = Math.max(0, tendered - total);
  if (change > cashIn) throw badRequest("Change can only come from cash");
  const paid = Math.min(tendered, total);
  const due = total - paid;
  if (due > 0 && !s.allowDue) throw badRequest(`Still to pay: ${due / 100}. Take more money or allow the rest as due.`);
  if (due > 0 && !s.customer?.phone) throw badRequest("Add the customer's phone number to sell on due (baki)");

  const methods = [...new Set(s.payments.filter((p) => p.amountPaisa > 0).map((p) => p.method))];
  const order = await createOrder({
    workspaceId: s.workspaceId,
    contactId: contact.id,
    items: s.items,
    customerName: contact.name ?? "Walk-in customer",
    phone: s.customer?.phone ?? null,
    address: "Sold at the shop",
    paymentMode: methods.length === 1 ? (MODE_OF[methods[0]] ?? "MIXED") : methods.length === 0 ? "CASH" : "MIXED",
    deliveryChargePaisa: 0,
    discountPaisa: discount,
    taxPaisa: tax,
    note: s.note,
    actorType: "HUMAN",
    actorId: s.userId,
    source: "POS",
    status: "DELIVERED",
    paymentStatus: due > 0 ? (paid > 0 ? "PARTIAL" : "UNPAID") : "PAID",
    paidPaisa: paid,
    shiftId: shift?.id ?? null,
    locationId: s.locationId ?? null,
    strictLocation: s.locationId ? "record" : false,
    eventNote: due > 0 ? `Sold at the counter, ${due / 100} due` : "Sold at the counter",
  });

  // Record each payment; the cash line keeps only what stays in the drawer after change.
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: s.workspaceId }, select: { currency: true } });
  let changeLeft = change;
  for (const p of s.payments) {
    if (p.amountPaisa <= 0) continue;
    let amount = p.amountPaisa;
    if (p.method === "cash" && changeLeft > 0) {
      const take = Math.min(changeLeft, amount);
      amount -= take;
      changeLeft -= take;
    }
    if (amount <= 0) continue;
    await prisma.payment.create({ data: { workspaceId: s.workspaceId, orderId: order.id, method: p.method, status: "PAID", amountPaisa: amount, currency: ws.currency, transactionId: p.reference ?? null, createdById: s.userId, paidAt: new Date(), raw: p.method === "cash" ? { tendered: p.amountPaisa } : undefined } });
  }
  return { orderId: order.id, number: order.number, totalPaisa: total, paidPaisa: paid, changePaisa: change, duePaisa: due };
}

/** Cash, card and mobile totals for a shift, and the cash that should be in the drawer. */
export async function shiftSummary(shiftId: string) {
  const shift = await prisma.registerShift.findUnique({ where: { id: shiftId } });
  if (!shift) throw notFound("Shift");
  const payments = await prisma.payment.findMany({ where: { workspaceId: shift.workspaceId, status: "PAID", order: { shiftId } } });
  const byMethod: Record<string, number> = {};
  for (const p of payments) byMethod[p.method] = (byMethod[p.method] ?? 0) + p.amountPaisa;
  const sales = await prisma.order.aggregate({ where: { shiftId, status: { notIn: ["CANCELLED", "RETURNED"] } }, _sum: { totalPaisa: true }, _count: true });
  const expectedCash = shift.openingCashPaisa + (byMethod.cash ?? 0);
  return { shift, salesCount: sales._count, salesPaisa: sales._sum.totalPaisa ?? 0, byMethod, expectedCashPaisa: expectedCash };
}

export async function openShift(workspaceId: string, userId: string, openingCashPaisa: number, register = "Main counter") {
  if (await currentShift(workspaceId, register)) throw conflict(`${register} is already open. Close it first.`);
  return prisma.registerShift.create({ data: { workspaceId, register, openedById: userId, openingCashPaisa } });
}

export async function closeShift(workspaceId: string, shiftId: string, userId: string, countedCashPaisa: number, note?: string) {
  const shift = await prisma.registerShift.findFirst({ where: { id: shiftId, workspaceId } });
  if (!shift) throw notFound("Shift");
  if (shift.closedAt) throw conflict("This shift is already closed");
  const sum = await shiftSummary(shiftId);
  await prisma.registerShift.update({ where: { id: shiftId }, data: { closedAt: new Date(), closedById: userId, countedCashPaisa, expectedCashPaisa: sum.expectedCashPaisa, note } });
  return { ...(await shiftSummary(shiftId)), differencePaisa: countedCashPaisa - sum.expectedCashPaisa };
}
