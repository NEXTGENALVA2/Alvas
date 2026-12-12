import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { formatTaka } from "../lib/money.ts";
import { bookCourier, createOrder, getOrder, orderInclude, serializeOrder, setOrderStatus } from "../services/orders.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { IdParam } from "./_shared.ts";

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
      schema: { tags: ["orders"], querystring: z.object({ f: z.enum(["all", "open", "delivered", "returned"]).default("all"), q: z.string().optional(), cursor: z.string().optional(), limit: z.coerce.number().min(1).max(100).default(30) }) },
    },
    async (req) => {
      const ws = req.ctx.workspaceId;
      const { f, q, cursor, limit } = req.query;
      const num = q && /^\d+$/.test(q) ? Number(q) : null;
      const where: Prisma.OrderWhereInput = {
        workspaceId: ws,
        deletedAt: null,
        ...FILTERS[f],
        ...(q ? { OR: [...(num ? [{ number: num }] : []), { customerName: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { trackingCode: { contains: q } }] } : {}),
      };
      const rows = await prisma.order.findMany({ where, include: orderInclude, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
      const counts = Object.fromEntries(
        await Promise.all(Object.entries(FILTERS).map(async ([k, w]) => [k, await prisma.order.count({ where: { workspaceId: ws, deletedAt: null, ...w } })] as const)),
      );
      return { items: rows.slice(0, limit).map(serializeOrder), nextCursor: rows.length > limit ? rows[limit - 1].id : null, counts };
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
          paymentMode: z.enum(["COD", "BKASH", "NAGAD", "CARD"]).default("COD"),
          deliveryChargeTaka: z.number().min(0).optional(),
          note: z.string().optional(),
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
        actorType: "HUMAN",
        actorId: req.ctx.userId,
      });
      return reply.code(201).send(serializeOrder(order));
    },
  );

  r.patch(
    "/orders/:id/status",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ status: z.enum(["PENDING", "CONFIRMED", "PICKUP_BOOKED", "IN_TRANSIT", "DELIVERED", "RETURNED", "CANCELLED"]), note: z.string().optional() }) } },
    async (req) => serializeOrder(await setOrderStatus(req.ctx.workspaceId, req.params.id, req.body.status, { type: "HUMAN", id: req.ctx.userId }, req.body.note)),
  );

  r.post(
    "/orders/:id/book-courier",
    { onRequest: [app.member("AGENT")], schema: { tags: ["orders"], params: IdParam, body: z.object({ provider: z.string().min(1).optional().describe("Courier key such as steadfast. Leave out to use the default courier.") }).nullish() } },
    async (req) => serializeOrder(await bookCourier(req.ctx.workspaceId, req.params.id, req.body?.provider, { type: "HUMAN", id: req.ctx.userId })),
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
