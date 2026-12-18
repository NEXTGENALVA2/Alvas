import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { formatTaka } from "../lib/money.ts";
import { bookCourier, createOrder, getOrder, orderInclude, serializeOrder, setOrderStatus } from "../services/orders.ts";
import { amountDue, applyToOrder, customerCountry, gatewaysForCustomer, payPageUrl } from "../services/payments.ts";
import { formatMoney } from "../lib/money.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { IdParam } from "./_shared.ts";
import { LINK_REASONS, REASON_KEYS, VIA, assertReason, chatsForOrder, linkOrder, unlinkOrder } from "../services/orderLinks.ts";
import { EXCHANGE_STATUSES, cancelRefund, createRefund, listRefunds, openExchange, payRefund, updateExchange } from "../services/aftersale.ts";
import { PRINT_SIZES, getSettings } from "../services/settings.ts";
import { SIZE_LABELS, printHtml } from "../services/print.ts";

export const ORDER_STATUSES = ["UNPROCESSED", "PENDING", "ON_HOLD", "CONFIRMED", "PACKING", "PICKUP_BOOKED", "IN_TRANSIT", "DELIVERED", "RETURNED", "CANCELLED"] as const;
const OPEN = ["UNPROCESSED", "PENDING", "ON_HOLD", "CONFIRMED", "PACKING", "PICKUP_BOOKED", "IN_TRANSIT"] as const;
const endOfToday = () => {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d;
};
/** The tabs on the Orders page, in order. The last four are working lists rather than statuses. */
const TABS: [string, string, () => Prisma.OrderWhereInput][] = [
  ["all", "All", () => ({})],
  ["unprocessed", "Unprocessed", () => ({ status: "UNPROCESSED" })],
  ["pending", "Pending", () => ({ status: "PENDING" })],
  ["on_hold", "On hold", () => ({ status: "ON_HOLD" })],
  ["confirmed", "Confirmed", () => ({ status: "CONFIRMED" })],
  ["packing", "Packing", () => ({ status: "PACKING" })],
  ["in_courier", "In courier", () => ({ status: "PICKUP_BOOKED" })],
  ["shipped", "Shipped", () => ({ status: "IN_TRANSIT" })],
  ["delivered", "Delivered", () => ({ status: "DELIVERED" })],
  ["returned", "Returned", () => ({ status: "RETURNED" })],
  ["cancelled", "Cancelled", () => ({ status: "CANCELLED" })],
  ["follow_up", "Follow up", () => ({ followUpAt: { lte: endOfToday() }, status: { in: [...OPEN] } })],
  ["duplicates", "Duplicates", () => ({ duplicateOfId: { not: null }, status: { notIn: ["CANCELLED"] } })],
  ["exchanges", "Open exchanges", () => ({ exchanges: { some: { status: { in: ["OPEN", "SENT", "RECEIVED"] } } } })],
  ["refund_due", "Refund due", () => ({ refunds: { some: { status: "DUE" } } })],
];
const FILTERS: Record<string, () => Prisma.OrderWhereInput> = {
  ...Object.fromEntries(TABS.map(([k, , w]) => [k, w])),
  // Older names, still used by the dashboard and API clients.
  open: () => ({ status: { in: [...OPEN] } }),
};
const FILTER_KEYS = Object.keys(FILTERS) as [string, ...string[]];


export default async function orderRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/orders",
    {
      onRequest: [app.member()],
      schema: { tags: ["orders"], querystring: z.object({ f: z.enum(FILTER_KEYS).default("all"), location: z.string().optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(), source: z.enum(["ONLINE", "POS", "STOREFRONT"]).optional(), via: z.enum(["chat", "comment", "phone", "website", "pos", "manual"]).optional(), linked: z.enum(["yes", "no"]).optional().describe("Only orders with (or without) a chat attached"), q: z.string().optional(), cursor: z.string().optional(), limit: z.coerce.number().min(1).max(100).default(30) }) },
    },
    async (req) => {
      const ws = req.ctx.workspaceId;
      const { f, q, cursor, limit } = req.query;
      const num = q && /^\d+$/.test(q) ? Number(q) : null;
      const where: Prisma.OrderWhereInput = {
        workspaceId: ws,
        deletedAt: null,
        ...FILTERS[f](),
        ...(req.query.location ? { locationId: req.query.location } : {}),
        ...(req.query.from || req.query.to ? { createdAt: { ...(req.query.from ? { gte: req.query.from } : {}), ...(req.query.to ? { lte: req.query.to } : {}) } } : {}),
        ...(req.query.source ? { source: req.query.source } : {}),
        ...(req.query.via ? { origin: req.query.via } : {}),
        ...(req.query.linked === "yes" ? { links: { some: {} } } : req.query.linked === "no" ? { links: { none: {} } } : {}),
        ...(q ? { OR: [...(num ? [{ number: num }] : []), { customerName: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { trackingCode: { contains: q } }] } : {}),
      };
      const rows = await prisma.order.findMany({ where, include: orderInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
      const counts = Object.fromEntries(
        await Promise.all(Object.entries(FILTERS).map(async ([k, w]) => [k, await prisma.order.count({ where: { workspaceId: ws, deletedAt: null, ...w() } })] as const)),
      );
      const viaRows = await prisma.order.groupBy({ by: ["origin"], where: { workspaceId: ws, deletedAt: null }, _count: true });
      const via = Object.fromEntries(viaRows.map((v) => [v.origin ?? "manual", v._count]));
      return { items: rows.slice(0, limit).map(serializeOrder), nextCursor: rows.length > limit ? rows[limit - 1].id : null, counts, via, tabs: TABS.map(([key, label]) => ({ key, label })) };
    },
  );

  /** Print several orders at once: invoices or parcel labels, in the chosen size. Ids or order numbers, comma separated. */
  r.get(
    "/orders/print",
    { onRequest: [app.member()], schema: { tags: ["orders"], querystring: z.object({ ids: z.string().min(1), size: z.enum(PRINT_SIZES).optional(), auto: z.enum(["0", "1"]).default("1") }) } },
    async (req, reply) => {
      const keys = req.query.ids.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 200);
      const nums = keys.filter((k) => /^\d+$/.test(k)).map(Number);
      const ids = keys.filter((k) => !/^\d+$/.test(k));
      const rows = await prisma.order.findMany({ where: { workspaceId: req.ctx.workspaceId, deletedAt: null, OR: [{ id: { in: ids } }, { number: { in: nums } }] }, include: orderInclude, orderBy: { number: "asc" } });
      if (!rows.length) throw notFound("Order");
      const [ws, settings] = await Promise.all([prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId } }), getSettings(req.ctx.workspaceId)]);
      const size = req.query.size ?? settings.print.defaultSize;
      return reply.type("text/html; charset=utf-8").send(printHtml(rows, ws, settings.print, size, req.query.auto === "1"));
    },
  );

  r.get("/orders/meta/print-sizes", { onRequest: [app.member()], schema: { tags: ["orders"] } }, async () => PRINT_SIZES.map((k) => ({ key: k, label: SIZE_LABELS[k] })));

  /** Change many orders at once: status, or delete. */
  r.post(
    "/orders/bulk",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], body: z.object({ ids: z.array(z.string()).min(1).max(200), status: z.enum(ORDER_STATUSES).optional(), note: z.string().max(300).optional() }) } },
    async (req) => {
      if (!req.body.status) throw badRequest("Pick what to do with the orders");
      const done: number[] = [];
      const failed: { id: string; error: string }[] = [];
      for (const id of req.body.ids) {
        try {
          const o = await setOrderStatus(req.ctx.workspaceId, id, req.body.status, { type: "HUMAN", id: req.ctx.userId }, req.body.note);
          done.push(o.number);
        } catch (e: any) {
          failed.push({ id, error: e.message });
        }
      }
      return { done, failed };
    },
  );

  r.get("/orders/:id", { onRequest: [app.member()], schema: { tags: ["orders"], params: IdParam } }, async (req) => {
    const id = req.params.id;
    // Accept either the uuid or the order number ("1042").
    const o = /^\d+$/.test(id)
      ? await prisma.order.findFirst({ where: { workspaceId: req.ctx.workspaceId, number: Number(id), deletedAt: null }, include: orderInclude })
      : await getOrder(req.ctx.workspaceId, id);
    if (!o) throw notFound("Order");
    return serializeOrder(o);
  });

  /** "+ Order" from the chat or the Orders page. */
  r.post(
    "/orders",
    {
      onRequest: [app.member("AGENT")],
      schema: {
        tags: ["orders"],
        body: z.object({
          contactId: z.string().optional(),
          conversationId: z.string().optional(),
          items: z.array(z.object({ productId: z.string().optional(), sku: z.string().optional(), variantId: z.string().optional(), quantity: z.number().int().min(1) })).min(1),
          customerName: z.string().min(1),
          phone: z.string().optional(),
          address: z.string().min(3),
          paymentMode: z.enum(["COD", "BKASH", "NAGAD", "CARD", "CASH", "ONLINE"]).default("COD"),
          discountTaka: z.number().min(0).optional(),
          country: z.string().regex(/^[A-Za-z]{2}$/).optional().describe("Customer country, picks the payment gateways they see"),
          deliveryChargeTaka: z.number().min(0).optional(),
          note: z.string().optional(),
          origin: z.enum(["chat", "comment", "phone", "manual"]).optional().describe("How the order came in, when it was not typed in a chat"),
        }),
      },
    },
    async (req, reply) => {
      const b = req.body;
      let contactId = b.contactId;
      if (!contactId && b.conversationId) {
        const conv = await prisma.conversation.findFirst({ where: { id: b.conversationId, workspaceId: req.ctx.workspaceId } });
        if (!conv) throw notFound("Conversation");
        contactId = conv.contactId;
      }
      if (!contactId) {
        const c = await prisma.contact.create({ data: { workspaceId: req.ctx.workspaceId, name: b.customerName, phone: b.phone, address: b.address, source: "Added by hand" } });
        contactId = c.id;
      } else if (!(await prisma.contact.findFirst({ where: { id: contactId, workspaceId: req.ctx.workspaceId } }))) throw notFound("Contact");
      const order = await createOrder({
        workspaceId: req.ctx.workspaceId,
        contactId,
        conversationId: b.conversationId,
        items: b.items,
        customerName: b.customerName,
        phone: b.phone,
        address: b.address,
        paymentMode: b.paymentMode,
        deliveryChargePaisa: b.deliveryChargeTaka === undefined ? undefined : Math.round(b.deliveryChargeTaka * 100),
        note: b.note,
        discountPaisa: b.discountTaka === undefined ? undefined : Math.round(b.discountTaka * 100),
        customerCountry: b.country?.toUpperCase(),
        actorType: "HUMAN",
        actorId: req.ctx.userId,
        origin: b.origin ?? (b.conversationId ? "chat" : "manual"),
      });
      return reply.code(201).send(serializeOrder(order));
    },
  );

  r.patch(
    "/orders/:id/status",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ status: z.enum(ORDER_STATUSES), note: z.string().optional() }) } },
    async (req) => serializeOrder(await setOrderStatus(req.ctx.workspaceId, req.params.id, req.body.status, { type: "HUMAN", id: req.ctx.userId }, req.body.note)),
  );

  /** Put an order on hold with a reason, and optionally a date to look at it again. */
  r.post(
    "/orders/:id/hold",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ reason: z.string().trim().min(2).max(300), followUpAt: z.coerce.date().nullish() }) } },
    async (req) => {
      const o = await getOrder(req.ctx.workspaceId, req.params.id);
      if (["DELIVERED", "RETURNED", "CANCELLED"].includes(o.status)) throw badRequest(`Order ${o.number} is already ${o.status.toLowerCase()}`);
      await prisma.order.update({ where: { id: o.id }, data: { holdReason: req.body.reason, ...(req.body.followUpAt !== undefined ? { followUpAt: req.body.followUpAt } : {}) } });
      return serializeOrder(await setOrderStatus(req.ctx.workspaceId, o.id, "ON_HOLD", { type: "HUMAN", id: req.ctx.userId }, `On hold: ${req.body.reason}`));
    },
  );

  /** Set or clear the follow-up date. Orders due today show in the Follow up tab. */
  r.patch(
    "/orders/:id/follow-up",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ at: z.coerce.date().nullable(), note: z.string().max(300).optional() }) } },
    async (req) => {
      const o = await getOrder(req.ctx.workspaceId, req.params.id);
      const when = req.body.at ? req.body.at.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : null;
      await prisma.order.update({
        where: { id: o.id },
        data: { followUpAt: req.body.at, events: { create: { status: o.status, note: when ? `Follow up on ${when}${req.body.note ? `: ${req.body.note}` : ""}` : "Follow up done", actorType: "HUMAN", actorId: req.ctx.userId } } },
      });
      return serializeOrder(await getOrder(req.ctx.workspaceId, o.id));
    },
  );

  /** The team checked a flagged duplicate and it is a real separate order. */
  r.post("/orders/:id/not-duplicate", { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam } }, async (req) => {
    const o = await getOrder(req.ctx.workspaceId, req.params.id);
    await prisma.order.update({ where: { id: o.id }, data: { duplicateOfId: null, events: { create: { status: o.status, note: "Checked: not a duplicate", actorType: "HUMAN", actorId: req.ctx.userId } } } });
    return serializeOrder(await getOrder(req.ctx.workspaceId, o.id));
  });

  /** Which ad brought this order, for ads against sales. Picked from synced campaigns or typed. */
  r.patch(
    "/orders/:id/ad",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ provider: z.enum(["meta", "tiktok", "google", "other"]), campaignId: z.string().max(100).nullish(), campaignName: z.string().max(200).nullish() }).nullable() } },
    async (req) => {
      const o = await getOrder(req.ctx.workspaceId, req.params.id);
      const b = req.body;
      await prisma.order.update({ where: { id: o.id }, data: { adProvider: b?.provider ?? null, adCampaignId: b?.campaignId ?? null, adCampaignName: b?.campaignName ?? null } });
      return serializeOrder(await getOrder(req.ctx.workspaceId, o.id));
    },
  );

  // ---- exchanges ----
  const LineZ = z.object({ orderItemId: z.string().optional(), productId: z.string().optional(), variantId: z.string().optional(), quantity: z.number().int().min(1) });
  r.post(
    "/orders/:id/exchanges",
    {
      onRequest: [app.member("AGENT")],
      schema: {
        tags: ["orders"],
        params: IdParam,
        body: z.object({
          returnItems: z.array(LineZ).default([]),
          newItems: z.array(z.object({ productId: z.string(), variantId: z.string().optional(), quantity: z.number().int().min(1), unitPriceTaka: z.number().min(0).optional() })).default([]),
          reason: z.string().max(200).optional(),
          deliveryChargeTaka: z.number().min(0).optional(),
          note: z.string().max(500).optional(),
          locationId: z.string().optional(),
        }),
      },
    },
    async (req, reply) => {
      const b = req.body;
      const ex = await openExchange(
        req.ctx.workspaceId,
        req.params.id,
        { returnItems: b.returnItems, newItems: b.newItems.map((n) => ({ productId: n.productId, variantId: n.variantId, quantity: n.quantity, unitPricePaisa: n.unitPriceTaka === undefined ? undefined : Math.round(n.unitPriceTaka * 100) })), reason: b.reason, deliveryChargePaisa: b.deliveryChargeTaka === undefined ? undefined : Math.round(b.deliveryChargeTaka * 100), note: b.note, locationId: b.locationId },
        req.ctx.userId,
      );
      return reply.code(201).send(ex);
    },
  );

  r.get("/exchanges", { onRequest: [app.member()], schema: { tags: ["orders"], querystring: z.object({ status: z.enum(EXCHANGE_STATUSES).optional() }) } }, async (req) => {
    const rows = await prisma.exchange.findMany({ where: { workspaceId: req.ctx.workspaceId, ...(req.query.status ? { status: req.query.status } : {}) }, include: { order: { select: { number: true, customerName: true, phone: true } } }, orderBy: { createdAt: "desc" }, take: 300 });
    return rows.map((x) => ({ ...x, orderNumber: x.order.number, customer: x.order.customerName, phone: x.order.phone, order: undefined }));
  });

  r.patch(
    "/exchanges/:id",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ status: z.enum(EXCHANGE_STATUSES).optional(), trackingCode: z.string().max(60).nullish(), note: z.string().max(500).nullish() }) } },
    async (req) => updateExchange(req.ctx.workspaceId, req.params.id, req.body, req.ctx.userId),
  );

  // ---- refunds ----
  r.get("/refunds", { onRequest: [app.member()], schema: { tags: ["orders"], querystring: z.object({ status: z.enum(["DUE", "PAID", "CANCELLED"]).optional() }) } }, async (req) => listRefunds(req.ctx.workspaceId, req.query.status));

  r.post(
    "/refunds",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], body: z.object({ orderId: z.string().optional(), amount: z.number().positive(), reason: z.string().trim().min(2).max(300), method: z.string().max(30).optional() }) } },
    async (req, reply) => reply.code(201).send(await createRefund(req.ctx.workspaceId, { orderId: req.body.orderId, amountPaisa: Math.round(req.body.amount * 100), reason: req.body.reason, method: req.body.method }, req.ctx.userId)),
  );

  r.post(
    "/refunds/:id/pay",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ method: z.enum(["bkash", "nagad", "rocket", "cash", "bank", "card", "store_credit"]), reference: z.string().max(80).optional() }) } },
    async (req) => payRefund(req.ctx.workspaceId, req.params.id, req.body, req.ctx.userId),
  );

  r.post("/refunds/:id/cancel", { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam } }, async (req) => cancelRefund(req.ctx.workspaceId, req.params.id));

  // ---- chats attached to an order ----
  r.get("/orders/meta/links", { onRequest: [app.member()], schema: { tags: ["orders"] } }, async () => ({ reasons: LINK_REASONS, via: VIA }));

  r.get("/orders/:id/chats", { onRequest: [app.member()], schema: { tags: ["orders"], params: IdParam } }, async (req) => chatsForOrder(req.ctx.workspaceId, req.params.id));

  r.post(
    "/orders/:id/chats",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ conversationId: z.string(), reason: z.enum(REASON_KEYS).default("other"), note: z.string().max(300).optional() }) } },
    async (req) => linkOrder(req.ctx.workspaceId, req.params.id, req.body.conversationId, assertReason(req.body.reason), { type: "HUMAN", id: req.ctx.userId }, req.body.note),
  );

  r.delete("/orders/:id/chats/:conversationId", { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam.extend({ conversationId: z.string() }) } }, async (req) =>
    unlinkOrder(req.ctx.workspaceId, req.params.id, req.params.conversationId, { type: "HUMAN", id: req.ctx.userId }),
  );

  /** Change how an order is marked as coming in (a phone order typed in later, a comment order). */
  r.patch("/orders/:id/origin", { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ origin: z.enum(["chat", "comment", "phone", "website", "pos", "manual"]) }) } }, async (req) => {
    const res = await prisma.order.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId, deletedAt: null }, data: { origin: req.body.origin } });
    if (!res.count) throw notFound("Order");
    return serializeOrder(await getOrder(req.ctx.workspaceId, req.params.id));
  });

  r.post(
    "/orders/:id/book-courier",
    {
      onRequest: [app.member("AGENT")],
      schema: {
        tags: ["orders"],
        params: IdParam,
        body: z
          .object({
            provider: z.string().min(1).optional().describe("Courier key such as steadfast or pathao. Leave out to use the default courier."),
            trackingCode: z.string().max(60).optional().describe("For the manual courier: the tracking number you got from the courier"),
            fee: z.number().min(0).optional().describe("What the courier charges you, for profit and loss"),
          })
          .nullish(),
      },
    },
    async (req) => serializeOrder(await bookCourier(req.ctx.workspaceId, req.params.id, req.body?.provider, { type: "HUMAN", id: req.ctx.userId }, { trackingCode: req.body?.trackingCode, feePaisa: req.body?.fee === undefined ? undefined : Math.round(req.body.fee * 100) })),
  );

  /** A link the customer opens to pay online. Gateways shown depend on the customer's country. */
  r.post(
    "/orders/:id/payment-link",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders", "payments"], params: IdParam, body: z.object({ country: z.string().regex(/^[A-Za-z]{2}$/).optional() }).nullish() } },
    async (req) => {
      const o = await getOrder(req.ctx.workspaceId, req.params.id);
      const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId } });
      if (req.body?.country) await prisma.order.update({ where: { id: o.id }, data: { customerCountry: req.body.country.toUpperCase() } });
      const due = amountDue(o);
      if (due <= 0) throw badRequest("This order is already paid");
      const country = customerCountry({ chosen: req.body?.country, order: o, shopCountry: ws.country });
      const options = await gatewaysForCustomer(ws.id, country, due);
      const url = payPageUrl(o.id);
      return {
        url,
        country,
        amountDuePaisa: due,
        gateways: options.map((g) => ({ provider: g.gateway.key, name: g.integration.label || g.gateway.name, amountMinor: g.amountMinor, currency: g.currency })),
        message: `Order ${o.number}: ${formatMoney(due, ws.currency)}. Pay here: ${url}`,
      };
    },
  );

  /** Money received outside a gateway: cash at the door, a bKash send-money, a bank transfer. */
  r.post(
    "/orders/:id/payments",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders", "payments"], params: IdParam, body: z.object({ method: z.enum(["cash", "card", "bkash", "nagad", "rocket", "bank", "other"]), amount: z.number().positive(), transactionId: z.string().max(80).optional() }) } },
    async (req, reply) => {
      const o = await getOrder(req.ctx.workspaceId, req.params.id);
      const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { currency: true } });
      const amount = Math.round(req.body.amount * 100);
      if (amount > amountDue(o)) throw badRequest(`Only ${formatMoney(amountDue(o), ws.currency)} is still due`);
      await prisma.payment.create({ data: { workspaceId: o.workspaceId, orderId: o.id, method: req.body.method, status: "PAID", amountPaisa: amount, currency: ws.currency, transactionId: req.body.transactionId ?? null, createdById: req.ctx.userId, paidAt: new Date() } });
      const updated = await applyToOrder(o.id, amount, `${formatMoney(amount, ws.currency)} received by ${req.body.method}${req.body.transactionId ? `, ${req.body.transactionId}` : ""}`);
      return reply.code(201).send(serializeOrder(updated));
    },
  );

  /** Printable invoice or label (HTML) for one order. The browser's print dialog turns it into a PDF. */
  r.get("/orders/:id/invoice", { onRequest: [app.member()], schema: { tags: ["orders"], params: IdParam, querystring: z.object({ size: z.enum(PRINT_SIZES).optional() }) } }, async (req, reply) => {
    const o = await getOrder(req.ctx.workspaceId, req.params.id);
    const [ws, settings] = await Promise.all([prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId } }), getSettings(req.ctx.workspaceId)]);
    return reply.type("text/html; charset=utf-8").send(printHtml([o], ws, settings.print, req.query.size ?? settings.print.defaultSize));
  });

  r.delete("/orders/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["orders"], params: IdParam } }, async (req) => {
    const o = await getOrder(req.ctx.workspaceId, req.params.id);
    if (o.consignmentId && !["DELIVERED", "RETURNED", "CANCELLED"].includes(o.status)) throw badRequest("Cancel the courier booking first, then cancel the order");
    if (o.status !== "CANCELLED" && o.status !== "RETURNED") await setOrderStatus(req.ctx.workspaceId, o.id, "CANCELLED", { type: "HUMAN", id: req.ctx.userId }, "Deleted");
    await prisma.order.update({ where: { id: o.id }, data: { deletedAt: new Date() } });
    return { ok: true };
  });
}
