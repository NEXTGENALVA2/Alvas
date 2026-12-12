import { prisma } from "../lib/prisma.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";
import { hmacSha256Hex, safeEqual } from "../lib/crypto.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { env } from "../config/env.ts";
import { countryFromPhone, fromMajor, minorDigits } from "../integrations/common.ts";
import { gatewayRunner, gateways } from "../payments/registry.ts";
import type { PaymentGateway } from "../payments/types.ts";
import { credsOf } from "./integrations.ts";
import { orderInclude, serializeOrder } from "./orders.ts";
import type { Integration, Order } from "../generated/prisma/client.ts";

/**
 * Settings kept on a connected gateway (Integration.config):
 *  countries      customers from these countries see this gateway; "*" = everyone. Default: the gateway's own region.
 *  chargeCurrency when the gateway can't take the shop's currency (PayPal and BDT), charge in this one...
 *  rate           ...at this rate: 1 unit of shop currency = rate units of chargeCurrency (BDT->USD about 0.0082).
 */
export interface GatewayConfig {
  countries?: string[];
  chargeCurrency?: string;
  rate?: number;
}

const base = () => env.PUBLIC_URL.replace(/\/$/, "");

/** Pick the customer's country: what they chose, else the order's, else their phone's calling code, else the visitor's IP country, else the shop's. */
export function customerCountry(opts: { chosen?: string | null; order?: Pick<Order, "customerCountry" | "phone"> | null; geoHeader?: string | null; shopCountry: string }) {
  const valid = (c?: string | null) => (c && /^[A-Za-z]{2}$/.test(c) && c.toUpperCase() !== "XX" ? c.toUpperCase() : null);
  return valid(opts.chosen) ?? valid(opts.order?.customerCountry) ?? countryFromPhone(opts.order?.phone) ?? valid(opts.geoHeader) ?? opts.shopCountry;
}

/** What one connected gateway would charge for an amount in the shop's currency, or null if it can't. */
function chargeFor(g: PaymentGateway, cfg: GatewayConfig, amountPaisa: number, shopCurrency: string) {
  if (g.currencies.includes("*") || g.currencies.includes(shopCurrency)) return { amountMinor: amountPaisa, currency: shopCurrency };
  if (cfg.chargeCurrency && cfg.rate && cfg.rate > 0 && (g.currencies.includes("*") || g.currencies.includes(cfg.chargeCurrency))) {
    const major = (amountPaisa / 10 ** minorDigits(shopCurrency)) * cfg.rate;
    return { amountMinor: Math.max(1, fromMajor(major, cfg.chargeCurrency)), currency: cfg.chargeCurrency };
  }
  return null;
}

/** Gateways to show a customer from this country, in the shop's order of preference. */
export async function gatewaysForCustomer(workspaceId: string, country: string, amountPaisa: number) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { currency: true } });
  const rows = await prisma.integration.findMany({ where: { workspaceId, kind: "PAYMENT", active: true }, orderBy: [{ isDefault: "desc" }, { priority: "asc" }, { createdAt: "asc" }] });
  const out: { integration: Integration; gateway: PaymentGateway; amountMinor: number; currency: string }[] = [];
  for (const i of rows) {
    if (!gateways.has(i.provider)) continue;
    const g = gateways.get(i.provider);
    const cfg = (i.config ?? {}) as GatewayConfig;
    const allowed = cfg.countries?.length ? cfg.countries : g.countries;
    if (!allowed.includes("*") && !allowed.includes(country)) continue;
    const charge = chargeFor(g, cfg, amountPaisa, ws.currency);
    if (charge) out.push({ integration: i, gateway: g, ...charge });
  }
  return out;
}

/** The order's public payment page. The signature stops people guessing other orders' links. */
export const paySignature = (orderId: string) => hmacSha256Hex(env.JWT_SECRET, `pay:${orderId}`).slice(0, 24);
export const checkPaySignature = (orderId: string, sig: string) => safeEqual(paySignature(orderId), sig ?? "");
export const payPageUrl = (orderId: string) => `${base()}/api/v1/pay/order/${orderId}?t=${paySignature(orderId)}`;

export const amountDue = (o: Pick<Order, "totalPaisa" | "paidPaisa">) => Math.max(0, o.totalPaisa - o.paidPaisa);

/** Create a pending payment with one gateway and return the URL to send the customer to. */
export async function startCheckout(orderId: string, integrationId: string, country: string) {
  const order = await prisma.order.findFirst({ where: { id: orderId, deletedAt: null }, include: { workspace: true } });
  if (!order) throw notFound("Order");
  if (["CANCELLED", "RETURNED"].includes(order.status)) throw badRequest("This order was cancelled");
  const due = amountDue(order);
  if (due <= 0) throw conflict("This order is already paid");
  const options = await gatewaysForCustomer(order.workspaceId, country, due);
  const pick = options.find((o) => o.integration.id === integrationId);
  if (!pick) throw badRequest("That payment method is not available for your country");
  const payment = await prisma.payment.create({
    data: { workspaceId: order.workspaceId, orderId: order.id, integrationId: pick.integration.id, method: pick.gateway.key, amountPaisa: due, currency: order.workspace.currency, customerCountry: country, raw: { charge: { amountMinor: pick.amountMinor, currency: pick.currency } } },
  });
  const ret = (result: string) => `${base()}/api/v1/pay/p/${payment.id}/return?result=${result}`;
  try {
    const res = await gatewayRunner(pick.gateway.key).createCheckout(credsOf(pick.integration), {
      paymentId: payment.id,
      reference: String(order.number),
      amountMinor: pick.amountMinor,
      currency: pick.currency,
      description: `${order.workspace.name}, order ${order.number}`,
      customer: { name: order.customerName, phone: order.phone, address: order.address, country },
      urls: { success: ret("success"), fail: ret("fail"), cancel: ret("cancel"), notify: `${base()}/api/v1/pay/p/${payment.id}/notify` },
    });
    await prisma.payment.update({ where: { id: payment.id }, data: { externalId: res.externalId ?? null } });
    return res.redirectUrl;
  } catch (err: any) {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: "FAILED", raw: { charge: { amountMinor: pick.amountMinor, currency: pick.currency }, error: String(err?.message ?? err).slice(0, 500) } } });
    throw badRequest(`Could not start the payment: ${err?.message ?? err}`);
  }
}

/** Confirm a payment with its gateway (on return or server notification) and apply it to the order. Safe to call twice. */
export async function confirmPayment(paymentId: string, query: Record<string, string>, body: Record<string, any>) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, include: { integration: true } });
  if (!payment) throw notFound("Payment");
  if (payment.status === "PAID") return payment;
  if (!payment.integration) throw badRequest("The gateway for this payment was disconnected");
  const charge = ((payment.raw as any)?.charge ?? { amountMinor: payment.amountPaisa, currency: payment.currency }) as { amountMinor: number; currency: string };
  const v = await gatewayRunner(payment.method).verify(credsOf(payment.integration), { paymentId, externalId: payment.externalId, amountMinor: charge.amountMinor, currency: charge.currency, query, body });
  // A gateway that reports less than we asked for is not a full payment: keep it for a person to check.
  const short = v.status === "PAID" && v.amountMinor !== undefined && v.amountMinor + 1 < charge.amountMinor;
  const status = short ? "PENDING" : v.status;
  const raw = { charge, result: (v.raw ?? null) as any, ...(short ? { warning: `Gateway reported ${v.amountMinor} ${v.currency ?? ""}, expected ${charge.amountMinor} ${charge.currency}` } : {}) };
  if (status !== "PAID") {
    return prisma.payment.update({ where: { id: paymentId }, data: { status: status === "PENDING" ? "PENDING" : status, transactionId: v.transactionId ?? payment.transactionId, raw } });
  }
  // Only the first confirmation applies the money, even if return and notify race.
  const claimed = await prisma.payment.updateMany({ where: { id: paymentId, status: { not: "PAID" } }, data: { status: "PAID", paidAt: new Date(), transactionId: v.transactionId ?? null, raw } });
  if (claimed.count && payment.orderId) await applyToOrder(payment.orderId, payment.amountPaisa, `Paid online via ${gateways.has(payment.method) ? gateways.get(payment.method).name : payment.method}${v.transactionId ? `, transaction ${v.transactionId}` : ""}`);
  return prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
}

/** Add money received to an order and update its payment status. */
export async function applyToOrder(orderId: string, amountPaisa: number, note: string) {
  const updated = await prisma.$transaction(async (tx) => {
    const o = await tx.order.update({ where: { id: orderId }, data: { paidPaisa: { increment: amountPaisa } } });
    const paid = o.paidPaisa >= o.totalPaisa;
    return tx.order.update({
      where: { id: orderId },
      data: {
        paymentStatus: paid ? "PAID" : "PARTIAL",
        // A paid order needs no cash collected at the door.
        ...(paid && o.paymentMode === "COD" ? { paymentMode: "ONLINE" } : {}),
        events: { create: { status: o.status, note, actorType: "SYSTEM" } },
      },
      include: orderInclude,
    });
  });
  emitToWorkspace(updated.workspaceId, "order.updated", serializeOrder(updated));
  return updated;
}
