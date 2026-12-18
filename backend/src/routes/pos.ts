import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { notFound } from "../lib/errors.ts";
import { formatMoney } from "../lib/money.ts";
import { getOrder, orderInclude, serializeOrder } from "../services/orders.ts";
import { closeShift, COUNTER_METHODS, currentShift, openShift, ringUp, shiftSummary } from "../services/pos.ts";
import { IdParam } from "./_shared.ts";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const minor = (major: number) => Math.round(major * 100);

/** Point of sale for the shop counter. Amounts in the body are in major units (taka, dollars). */
export default async function posRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** Scan or type a code: barcode or SKU, of a product or a variant. */
  r.get("/pos/lookup", { onRequest: [app.member("AGENT")], schema: { tags: ["pos"], querystring: z.object({ code: z.string().min(1) }) } }, async (req) => {
    const code = req.query.code.trim();
    const p = await prisma.product.findFirst({
      where: { workspaceId: req.ctx.workspaceId, active: true, OR: [{ barcode: code }, { sku: { equals: code, mode: "insensitive" } }, { variants: { some: { OR: [{ barcode: code }, { sku: { equals: code, mode: "insensitive" } }] } } }] },
      include: { variants: true },
    });
    if (!p) throw notFound(`Nothing with code ${code}`);
    const v = p.variants.find((x) => x.barcode === code || x.sku?.toLowerCase() === code.toLowerCase()) ?? null;
    return { product: p, variant: v };
  });

  r.post(
    "/pos/sales",
    {
      onRequest: [app.member("AGENT")],
      schema: {
        tags: ["pos"],
        body: z.object({
          items: z.array(z.object({ productId: z.string().optional(), barcode: z.string().optional(), variantId: z.string().optional(), quantity: z.number().int().min(1), unitPrice: z.number().min(0).optional().describe("Override the price for this line") })).min(1),
          discount: z.number().min(0).default(0),
          taxPercent: z.number().min(0).max(100).default(0),
          payments: z.array(z.object({ method: z.enum(COUNTER_METHODS), amount: z.number().min(0), reference: z.string().max(80).optional() })).default([]),
          customer: z.object({ name: z.string().max(80).optional(), phone: z.string().max(20).optional() }).nullish(),
          allowDue: z.boolean().default(false),
          note: z.string().max(500).optional(),
          register: z.string().max(40).optional(),
          locationId: z.string().optional().describe("Outlet making the sale"),
        }),
      },
    },
    async (req, reply) => {
      const b = req.body;
      const res = await ringUp({
        workspaceId: req.ctx.workspaceId,
        userId: req.ctx.userId,
        register: b.register,
        locationId: b.locationId,
        items: b.items.map((i) => ({ productId: i.productId, barcode: i.barcode, variantId: i.variantId, quantity: i.quantity, unitPricePaisa: i.unitPrice === undefined ? undefined : minor(i.unitPrice) })),
        discountPaisa: minor(b.discount),
        taxPercent: b.taxPercent,
        payments: b.payments.map((p) => ({ method: p.method, amountPaisa: minor(p.amount), reference: p.reference })),
        customer: b.customer,
        allowDue: b.allowDue,
        note: b.note,
      });
      return reply.code(201).send({ ...res, order: serializeOrder(await getOrder(req.ctx.workspaceId, res.orderId)) });
    },
  );

  r.get("/pos/sales", { onRequest: [app.member("AGENT")], schema: { tags: ["pos"], querystring: z.object({ shiftId: z.string().optional(), limit: z.coerce.number().min(1).max(200).default(50) }) } }, async (req) => {
    const rows = await prisma.order.findMany({
      where: { workspaceId: req.ctx.workspaceId, source: "POS", deletedAt: null, ...(req.query.shiftId ? { shiftId: req.query.shiftId } : {}) },
      include: orderInclude,
      orderBy: { createdAt: "desc" },
      take: req.query.limit,
    });
    return rows.map(serializeOrder);
  });

  /** 80 mm thermal receipt. Opens the print dialog. */
  r.get("/pos/sales/:id/receipt", { onRequest: [app.member()], schema: { tags: ["pos"], params: IdParam } }, async (req, reply) => {
    const o = await getOrder(req.ctx.workspaceId, req.params.id);
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId } });
    const m = (p: number) => esc(formatMoney(p, ws.currency));
    const tendered = o.payments.reduce((n, p) => n + ((p.raw as any)?.tendered ?? p.amountPaisa), 0);
    const change = Math.max(0, tendered - o.paidPaisa);
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${o.number}</title>
<style>@page{size:80mm auto;margin:0}body{width:72mm;margin:4mm;font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;color:#000}
h1{font-size:15px;text-align:center;margin:0}p{margin:2px 0}.c{text-align:center}hr{border:0;border-top:1px dashed #000;margin:6px 0}
table{width:100%;border-collapse:collapse}td{vertical-align:top;padding:1px 0}td:last-child{text-align:right;white-space:nowrap}.b td{font-weight:700;font-size:13px}</style></head>
<body><h1>${esc(ws.name)}</h1><p class="c">${esc(ws.place)}</p><hr>
<p>Receipt #${o.number}<br>${o.createdAt.toLocaleString("en-GB", { timeZone: ws.timezone })}${o.customerName && o.customerName !== "Walk-in customer" ? `<br>${esc(o.customerName)} ${esc(o.phone)}` : ""}</p><hr>
<table>${o.items.map((i) => `<tr><td>${esc(i.name)}<br>${i.quantity} x ${m(i.unitPricePaisa)}</td><td>${m(i.quantity * i.unitPricePaisa)}</td></tr>`).join("")}</table><hr>
<table><tr><td>Subtotal</td><td>${m(o.subtotalPaisa)}</td></tr>${o.discountPaisa ? `<tr><td>Discount</td><td>-${m(o.discountPaisa)}</td></tr>` : ""}${o.taxPaisa ? `<tr><td>VAT</td><td>${m(o.taxPaisa)}</td></tr>` : ""}
<tr class="b"><td>TOTAL</td><td>${m(o.totalPaisa)}</td></tr>
${o.payments.map((p) => `<tr><td>${esc(p.method.toUpperCase())}${p.transactionId ? ` ${esc(p.transactionId)}` : ""}</td><td>${m((p.raw as any)?.tendered ?? p.amountPaisa)}</td></tr>`).join("")}
${change ? `<tr><td>Change</td><td>${m(change)}</td></tr>` : ""}${o.totalPaisa > o.paidPaisa ? `<tr class="b"><td>DUE</td><td>${m(o.totalPaisa - o.paidPaisa)}</td></tr>` : ""}</table><hr>
<p class="c">Thank you! Please come again.</p><script>window.print()</script></body></html>`;
    return reply.type("text/html; charset=utf-8").send(html);
  });

  // ---- register shifts ----
  r.get("/pos/shifts/current", { onRequest: [app.member("AGENT")], schema: { tags: ["pos"], querystring: z.object({ register: z.string().optional() }) } }, async (req) => {
    const s = await currentShift(req.ctx.workspaceId, req.query.register);
    return s ? shiftSummary(s.id) : null;
  });

  r.post("/pos/shifts", { onRequest: [app.member("AGENT")], schema: { tags: ["pos"], body: z.object({ openingCash: z.number().min(0).default(0), register: z.string().max(40).optional() }) } }, async (req, reply) => {
    const s = await openShift(req.ctx.workspaceId, req.ctx.userId, minor(req.body.openingCash), req.body.register);
    return reply.code(201).send(await shiftSummary(s.id));
  });

  r.post("/pos/shifts/:id/close", { onRequest: [app.member("AGENT")], schema: { tags: ["pos"], params: IdParam, body: z.object({ countedCash: z.number().min(0), note: z.string().max(500).optional() }) } }, async (req) =>
    closeShift(req.ctx.workspaceId, req.params.id, req.ctx.userId, minor(req.body.countedCash), req.body.note),
  );

  r.get("/pos/shifts", { onRequest: [app.member("ADMIN")], schema: { tags: ["pos"] } }, async (req) =>
    prisma.registerShift.findMany({ where: { workspaceId: req.ctx.workspaceId }, orderBy: { openedAt: "desc" }, take: 60 }),
  );
}
