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

const OPEN = ["PENDING", "CONFIRMED", "PICKUP_BOOKED", "IN_TRANSIT"] as const;
const FILTERS: Record<string, Prisma.OrderWhereInput> = {
  all: {},
  open: { status: { in: [...OPEN] } },
  delivered: { status: "DELIVERED" },
  returned: { status: { in: ["RETURNED", "CANCELLED"] } },
};

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export default async function orderRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/orders",
    {
      onRequest: [app.member()],
      schema: { tags: ["orders"], querystring: z.object({ f: z.enum(["all", "open", "delivered", "returned"]).default("all"), source: z.enum(["ONLINE", "POS", "STOREFRONT"]).optional(), via: z.enum(["chat", "comment", "phone", "website", "pos", "manual"]).optional(), linked: z.enum(["yes", "no"]).optional().describe("Only orders with (or without) a chat attached"), q: z.string().optional(), cursor: z.string().optional(), limit: z.coerce.number().min(1).max(100).default(30) }) },
    },
    async (req) => {
      const ws = req.ctx.workspaceId;
      const { f, q, cursor, limit } = req.query;
      const num = q && /^\d+$/.test(q) ? Number(q) : null;
      const where: Prisma.OrderWhereInput = {
        workspaceId: ws,
        deletedAt: null,
        ...FILTERS[f],
        ...(req.query.source ? { source: req.query.source } : {}),
        ...(req.query.via ? { origin: req.query.via } : {}),
        ...(req.query.linked === "yes" ? { links: { some: {} } } : req.query.linked === "no" ? { links: { none: {} } } : {}),
        ...(q ? { OR: [...(num ? [{ number: num }] : []), { customerName: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { trackingCode: { contains: q } }] } : {}),
      };
      const rows = await prisma.order.findMany({ where, include: orderInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
      const counts = Object.fromEntries(
        await Promise.all(Object.entries(FILTERS).map(async ([k, w]) => [k, await prisma.order.count({ where: { workspaceId: ws, deletedAt: null, ...w } })] as const)),
      );
      const viaRows = await prisma.order.groupBy({ by: ["origin"], where: { workspaceId: ws, deletedAt: null }, _count: true });
      const via = Object.fromEntries(viaRows.map((v) => [v.origin ?? "manual", v._count]));
      return { items: rows.slice(0, limit).map(serializeOrder), nextCursor: rows.length > limit ? rows[limit - 1].id : null, counts, via };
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
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ status: z.enum(["PENDING", "CONFIRMED", "PICKUP_BOOKED", "IN_TRANSIT", "DELIVERED", "RETURNED", "CANCELLED"]), note: z.string().optional() }) } },
    async (req) => serializeOrder(await setOrderStatus(req.ctx.workspaceId, req.params.id, req.body.status, { type: "HUMAN", id: req.ctx.userId }, req.body.note)),
  );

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

  /** Printable invoice (HTML). The browser's print dialog turns it into a PDF. */
  r.get("/orders/:id/invoice", { onRequest: [app.member()], schema: { tags: ["orders"], params: IdParam } }, async (req, reply) => {
    const o = await getOrder(req.ctx.workspaceId, req.params.id);
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId } });
    const rows = o.items.map((i) => `<tr><td>${esc(i.name)}</td><td>${i.quantity}</td><td>${formatTaka(i.unitPricePaisa)}</td><td>${formatTaka(i.unitPricePaisa * i.quantity)}</td></tr>`).join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${o.number}</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:32px auto;color:#222}table{width:100%;border-collapse:collapse}td,th{padding:6px;border-bottom:1px solid #ddd;text-align:left}td:nth-child(n+2),th:nth-child(n+2){text-align:right}.tot td{font-weight:600}</style></head>
<body><h1>${esc(ws.name)}</h1><p>${esc(ws.place)}</p><h2>Invoice #${o.number}</h2>
<p>${esc(o.customerName)}<br>${esc(o.phone)}<br>${esc(o.address)}</p>
<table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}
<tr><td colspan="3">Delivery</td><td>${formatTaka(o.deliveryChargePaisa)}</td></tr>
${o.discountPaisa ? `<tr><td colspan="3">Discount</td><td>-${formatTaka(o.discountPaisa)}</td></tr>` : ""}${o.taxPaisa ? `<tr><td colspan="3">VAT</td><td>${formatTaka(o.taxPaisa)}</td></tr>` : ""}${o.paidPaisa ? `<tr><td colspan="3">Paid</td><td>-${formatTaka(o.paidPaisa)}</td></tr>` : ""}
<tr class="tot"><td colspan="3">Total (${o.paymentMode === "COD" ? "cash on delivery" : esc(o.paymentMode)})</td><td>${formatTaka(o.totalPaisa)}</td></tr></tbody></table>
${o.trackingCode ? `<p>Courier: ${esc(o.courierProvider)}, tracking ${esc(o.trackingCode)}</p>` : ""}<script>window.print()</script></body></html>`;
    return reply.type("text/html; charset=utf-8").send(html);
  });

  r.delete("/orders/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["orders"], params: IdParam } }, async (req) => {
    const o = await getOrder(req.ctx.workspaceId, req.params.id);
    if (o.consignmentId && !["DELIVERED", "RETURNED", "CANCELLED"].includes(o.status)) throw badRequest("Cancel the courier booking first, then cancel the order");
    if (o.status !== "CANCELLED" && o.status !== "RETURNED") await setOrderStatus(req.ctx.workspaceId, o.id, "CANCELLED", { type: "HUMAN", id: req.ctx.userId }, "Deleted");
    await prisma.order.update({ where: { id: o.id }, data: { deletedAt: new Date() } });
    return { ok: true };
  });
}
