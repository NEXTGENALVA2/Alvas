import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { prisma } from "../lib/prisma.ts";
import { env } from "../config/env.ts";
import { formatMoney } from "../lib/money.ts";
import { amountDue, checkPaySignature, confirmPayment, customerCountry, gatewaysForCustomer, paySignature, startCheckout } from "../services/payments.ts";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const COUNTRIES: [string, string][] = [
  ["BD", "Bangladesh"], ["IN", "India"], ["PK", "Pakistan"], ["AE", "United Arab Emirates"], ["SA", "Saudi Arabia"], ["QA", "Qatar"], ["KW", "Kuwait"], ["OM", "Oman"],
  ["MY", "Malaysia"], ["SG", "Singapore"], ["GB", "United Kingdom"], ["US", "United States"], ["CA", "Canada"], ["AU", "Australia"], ["DE", "Germany"], ["FR", "France"], ["IT", "Italy"], ["JP", "Japan"],
];

function page(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
:root{--ink:#2b2420;--muted:#76695f;--line:#e6ddd3;--paper:#fbf8f4;--accent:#c4512b}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:460px;margin:40px auto;padding:0 16px}.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:24px}
h1{font-size:1.3rem;margin:0 0 4px}p{margin:.4rem 0}.muted{color:var(--muted);font-size:.92rem}
table{width:100%;border-collapse:collapse;margin:14px 0}td{padding:6px 0;border-bottom:1px solid var(--line)}td:last-child{text-align:right}
.total td{font-weight:600;border-bottom:0}.btn{display:block;width:100%;text-align:center;padding:12px;border-radius:10px;border:1px solid var(--ink);background:var(--ink);color:#fff;font:inherit;font-weight:600;cursor:pointer;margin-top:10px;text-decoration:none}
.btn--quiet{background:#fff;color:var(--ink)}select{font:inherit;padding:8px;border-radius:8px;border:1px solid var(--line);width:100%}
.big{font-size:2rem;font-weight:600;margin:8px 0}.ok{color:#2f7a3d}.bad{color:#b3261e}small{color:var(--muted)}
</style></head><body><main>${body}</main></body></html>`;
}

const html = (reply: FastifyReply, code: number, body: string) => reply.code(code).type("text/html; charset=utf-8").send(body);
const geo = (req: FastifyRequest) => String(req.headers["cf-ipcountry"] ?? req.headers["x-vercel-ip-country"] ?? req.headers["x-country-code"] ?? "");
const params = (req: FastifyRequest) => ({ query: Object.fromEntries(Object.entries((req.query ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v)])), body: (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, any> });

/**
 * Public payment pages: no sign-in. The order page lists the gateways for the customer's country,
 * the gateway sends them back to /pay/p/<id>/return, and we confirm with the gateway before marking paid.
 */
export default async function payRoutes(app: FastifyInstance) {
  const limited = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

  app.get<{ Params: { orderId: string }; Querystring: { t?: string; country?: string; error?: string } }>("/pay/order/:orderId", { ...limited, schema: { tags: ["pay"], hide: true } }, async (req, reply) => {
    if (!checkPaySignature(req.params.orderId, req.query.t ?? "")) return html(reply, 404, page("Not found", `<div class="card"><h1>This payment link is not valid</h1><p class="muted">Ask the shop to send it again.</p></div>`));
    const order = await prisma.order.findFirst({ where: { id: req.params.orderId, deletedAt: null }, include: { items: true, workspace: true } });
    if (!order) return html(reply, 404, page("Not found", `<div class="card"><h1>Order not found</h1></div>`));
    const ws = order.workspace;
    const due = amountDue(order);
    const money = (p: number) => formatMoney(p, ws.currency);
    const head = `<h1>${esc(ws.name)}</h1><p class="muted">Order ${order.number} for ${esc(order.customerName)}</p>
      <table>${order.items.map((i) => `<tr><td>${esc(i.name)}${i.quantity > 1 ? ` x${i.quantity}` : ""}</td><td>${money(i.unitPricePaisa * i.quantity)}</td></tr>`).join("")}
      ${order.deliveryChargePaisa ? `<tr><td>Delivery</td><td>${money(order.deliveryChargePaisa)}</td></tr>` : ""}
      ${order.discountPaisa ? `<tr><td>Discount</td><td>-${money(order.discountPaisa)}</td></tr>` : ""}
      ${order.paidPaisa ? `<tr><td>Already paid</td><td>-${money(order.paidPaisa)}</td></tr>` : ""}
      <tr class="total"><td>To pay</td><td>${money(due)}</td></tr></table>`;
    if (due <= 0) return html(reply, 200, page(`Order ${order.number}`, `<div class="card">${head}<p class="ok"><strong>Paid. Thank you!</strong></p></div>`));
    if (["CANCELLED", "RETURNED"].includes(order.status)) return html(reply, 200, page(`Order ${order.number}`, `<div class="card">${head}<p class="bad">This order was cancelled.</p></div>`));
    const country = customerCountry({ chosen: req.query.country, order, geoHeader: geo(req), shopCountry: ws.country });
    const options = await gatewaysForCustomer(ws.id, country, due);
    const list = options.length
      ? options
          .map(
            (o) => `<form method="post" action="/api/v1/pay/order/${order.id}/start"><input type="hidden" name="t" value="${esc(req.query.t)}"><input type="hidden" name="country" value="${country}"><input type="hidden" name="integrationId" value="${o.integration.id}">
          <button class="btn ${o === options[0] ? "" : "btn--quiet"}" type="submit">Pay with ${esc(o.integration.label || o.gateway.name)}${o.currency !== ws.currency ? ` <small>(${esc(formatMoney(o.amountMinor, o.currency))})</small>` : ""}</button></form>`,
          )
          .join("")
      : `<p class="bad">No online payment is set up for customers in ${esc(COUNTRIES.find((c) => c[0] === country)?.[1] ?? country)} yet. Please contact the shop${order.paymentMode === "COD" ? ", or pay cash on delivery" : ""}.</p>`;
    const picker = `<form method="get" style="margin-top:18px"><input type="hidden" name="t" value="${esc(req.query.t)}"><label class="muted" for="c">Paying from</label>
      <select id="c" name="country" onchange="this.form.submit()">${COUNTRIES.some((c) => c[0] === country) ? "" : `<option value="${country}" selected>${country}</option>`}${COUNTRIES.map(([k, n]) => `<option value="${k}" ${k === country ? "selected" : ""}>${n}</option>`).join("")}</select></form>`;
    const err = req.query.error ? `<p class="bad">${esc(req.query.error)}</p>` : "";
    return html(reply, 200, page(`Pay for order ${order.number}`, `<div class="card">${head}${err}${list}${picker}</div><p class="muted" style="text-align:center">Payments are handled by the gateway you pick. We never see your card number.</p>`));
  });

  app.post<{ Params: { orderId: string }; Body: { t?: string; integrationId?: string; country?: string } }>("/pay/order/:orderId/start", { ...limited, schema: { tags: ["pay"], hide: true } }, async (req, reply) => {
    const { t = "", integrationId = "", country = "" } = req.body ?? {};
    if (!checkPaySignature(req.params.orderId, t)) return html(reply, 404, page("Not found", `<div class="card"><h1>This payment link is not valid</h1></div>`));
    try {
      const url = await startCheckout(req.params.orderId, integrationId, country.toUpperCase());
      return reply.redirect(url, 303);
    } catch (err: any) {
      return reply.redirect(`/api/v1/pay/order/${req.params.orderId}?t=${encodeURIComponent(t)}&country=${encodeURIComponent(country)}&error=${encodeURIComponent(err?.message ?? "Could not start the payment")}`, 303);
    }
  });

  // Gateways come back with GET (PayPal, Stripe, bKash) or POST a form (SSLCommerz, aamarPay).
  const onReturn = async (req: FastifyRequest<{ Params: { paymentId: string } }>, reply: FastifyReply) => {
    const { query, body } = params(req);
    try {
      await confirmPayment(req.params.paymentId, query, body);
    } catch (err: any) {
      req.log.warn({ err: err?.message, paymentId: req.params.paymentId }, "payment confirmation failed");
    }
    return reply.redirect(`/api/v1/pay/p/${req.params.paymentId}/done`, 303);
  };
  app.get("/pay/p/:paymentId/return", { ...limited, schema: { tags: ["pay"], hide: true } }, onReturn);
  app.post("/pay/p/:paymentId/return", { ...limited, schema: { tags: ["pay"], hide: true } }, onReturn);

  const onNotify = async (req: FastifyRequest<{ Params: { paymentId: string } }>, reply: FastifyReply) => {
    const { query, body } = params(req);
    await confirmPayment(req.params.paymentId, query, body);
    return reply.send("OK");
  };
  app.get("/pay/p/:paymentId/notify", { schema: { tags: ["pay"], hide: true }, config: { rateLimit: false } }, onNotify);
  app.post("/pay/p/:paymentId/notify", { schema: { tags: ["pay"], hide: true }, config: { rateLimit: false } }, onNotify);

  app.get<{ Params: { paymentId: string } }>("/pay/p/:paymentId/done", { ...limited, schema: { tags: ["pay"], hide: true } }, async (req, reply) => {
    const p = await prisma.payment.findUnique({ where: { id: req.params.paymentId }, include: { order: { include: { workspace: true } } } });
    if (!p || !p.order) return html(reply, 404, page("Not found", `<div class="card"><h1>Payment not found</h1></div>`));
    const o = p.order;
    const back = `/api/v1/pay/order/${o.id}?t=${paySignature(o.id)}`;
    const body =
      p.status === "PAID"
        ? `<p class="big ok">Payment received</p><p>${esc(formatMoney(p.amountPaisa, p.currency))} for order ${o.number} at ${esc(o.workspace.name)}.</p>${p.transactionId ? `<p class="muted">Transaction ${esc(p.transactionId)}</p>` : ""}<p class="muted">You can close this page. The shop has been told.</p>`
        : p.status === "PENDING"
          ? `<p class="big">Checking your payment</p><p class="muted">The gateway has not confirmed it yet. This page will update.</p><script>setTimeout(()=>location.reload(),4000)</script>`
          : `<p class="big bad">${p.status === "CANCELLED" ? "Payment cancelled" : "Payment failed"}</p><p class="muted">No money was taken.</p><a class="btn" href="${back}">Try again</a>`;
    return html(reply, 200, page(`Order ${o.number}`, `<div class="card"><h1>${esc(o.workspace.name)}</h1>${body}</div>`));
  });

  /** The built-in test checkout used when PAYMENT_MODE=mock. */
  app.get<{ Querystring: Record<string, string> }>("/pay/test-gateway", { ...limited, schema: { tags: ["pay"], hide: true } }, async (req, reply) => {
    const q = req.query;
    const ours = (u?: string) => !!u && u.startsWith(env.PUBLIC_URL.replace(/\/$/, "") + "/api/v1/pay/");
    if (!ours(q.ok) || !ours(q.fail) || !ours(q.cancel)) return html(reply, 400, page("Bad request", `<div class="card"><h1>Bad test link</h1></div>`));
    const join = (u: string, m: string) => `${u}${u.includes("?") ? "&" : "?"}mock=${m}`;
    return html(
      reply,
      200,
      page(
        "Test gateway",
        `<div class="card"><p class="muted">TEST GATEWAY. No real money moves.</p><h1>Order ${esc(q.ref)}</h1><p class="big">${esc(formatMoney(Number(q.amount) || 0, q.currency || "BDT"))}</p>
      <a class="btn" href="${esc(join(q.ok, "paid"))}">Pay</a><a class="btn btn--quiet" href="${esc(join(q.fail, "failed"))}">Make it fail</a><a class="btn btn--quiet" href="${esc(join(q.cancel, "cancel"))}">Cancel</a>
      <p class="muted">Set PAYMENT_MODE=live and connect a real gateway to take payments.</p></div>`,
      ),
    );
  });
}
