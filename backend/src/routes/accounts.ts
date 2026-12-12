import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { notFound } from "../lib/errors.ts";
import { IdParam } from "./_shared.ts";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const n = (v: unknown) => Number(v ?? 0);

/** Midnight of a calendar day in the shop's time zone, as a UTC instant. */
export function zonedStart(day: string, tz: string) {
  const guess = new Date(`${day}T00:00:00Z`);
  const local = new Date(guess.toLocaleString("en-US", { timeZone: tz }));
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() - (local.getTime() - utc.getTime()));
}
const todayIn = (tz: string) => new Date().toLocaleDateString("en-CA", { timeZone: tz });
const addDays = (day: string, k: number) => new Date(new Date(`${day}T00:00:00Z`).getTime() + k * 86400_000).toISOString().slice(0, 10);

/** Profit and loss for one period. Every amount is in the shop currency's minor unit. */
async function profitAndLoss(workspaceId: string, from: string, to: string) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
  const start = zonedStart(from, ws.timezone);
  const end = zonedStart(addDays(to, 1), ws.timezone);
  const tz = ws.timezone;

  const bySource = await prisma.$queryRaw<{ source: string; orders: bigint; revenue: bigint; delivery: bigint; tax: bigint; courier: bigint; discount: bigint }[]>`
    SELECT source::text AS source, count(*) AS orders, coalesce(sum("subtotalPaisa" - "discountPaisa"), 0) AS revenue, coalesce(sum("deliveryChargePaisa"), 0) AS delivery,
           coalesce(sum("taxPaisa"), 0) AS tax, coalesce(sum("courierFeePaisa"), 0) AS courier, coalesce(sum("discountPaisa"), 0) AS discount
    FROM "Order" WHERE "workspaceId" = ${workspaceId} AND "deletedAt" IS NULL AND "createdAt" >= ${start} AND "createdAt" < ${end} AND status NOT IN ('CANCELLED', 'RETURNED')
    GROUP BY source`;
  const cogsBySource = await prisma.$queryRaw<{ source: string; cogs: bigint; nocost: bigint }[]>`
    SELECT o.source::text AS source, coalesce(sum(i.quantity * i."unitCostPaisa"), 0) AS cogs, count(*) FILTER (WHERE i."unitCostPaisa" = 0) AS nocost
    FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
    WHERE o."workspaceId" = ${workspaceId} AND o."deletedAt" IS NULL AND o."createdAt" >= ${start} AND o."createdAt" < ${end} AND o.status NOT IN ('CANCELLED', 'RETURNED')
    GROUP BY o.source`;
  const [returns] = await prisma.$queryRaw<{ orders: bigint; fees: bigint }[]>`
    SELECT count(*) AS orders, coalesce(sum("courierFeePaisa"), 0) AS fees FROM "Order"
    WHERE "workspaceId" = ${workspaceId} AND "deletedAt" IS NULL AND "createdAt" >= ${start} AND "createdAt" < ${end} AND status = 'RETURNED'`;
  const daily = await prisma.$queryRaw<{ day: string; revenue: bigint; cogs: bigint }[]>`
    SELECT to_char(date_trunc('day', o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${tz}), 'YYYY-MM-DD') AS day,
           coalesce(sum(i.quantity * i."unitPricePaisa"), 0) AS revenue, coalesce(sum(i.quantity * i."unitCostPaisa"), 0) AS cogs
    FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
    WHERE o."workspaceId" = ${workspaceId} AND o."deletedAt" IS NULL AND o."createdAt" >= ${start} AND o."createdAt" < ${end} AND o.status NOT IN ('CANCELLED', 'RETURNED')
    GROUP BY 1 ORDER BY 1`;
  const top = await prisma.$queryRaw<{ name: string; qty: bigint; revenue: bigint; cogs: bigint }[]>`
    SELECT coalesce(p.name, i.name) AS name, sum(i.quantity) AS qty, sum(i.quantity * i."unitPricePaisa") AS revenue, sum(i.quantity * i."unitCostPaisa") AS cogs
    FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId" LEFT JOIN "Product" p ON p.id = i."productId"
    WHERE o."workspaceId" = ${workspaceId} AND o."deletedAt" IS NULL AND o."createdAt" >= ${start} AND o."createdAt" < ${end} AND o.status NOT IN ('CANCELLED', 'RETURNED')
    GROUP BY 1 ORDER BY sum(i.quantity * (i."unitPricePaisa" - i."unitCostPaisa")) DESC LIMIT 10`;
  const ads = await prisma.adInsight.groupBy({ by: ["provider", "currency"], where: { workspaceId, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } }, _sum: { spendMinor: true } });
  const expenses = await prisma.expense.groupBy({ by: ["category"], where: { workspaceId, spentAt: { gte: start, lt: end } }, _sum: { amountPaisa: true } });

  const sources = bySource.map((s) => {
    const c = cogsBySource.find((x) => x.source === s.source);
    return { source: s.source, orders: n(s.orders), revenuePaisa: n(s.revenue), cogsPaisa: n(c?.cogs), grossProfitPaisa: n(s.revenue) - n(c?.cogs), deliveryIncomePaisa: n(s.delivery), taxPaisa: n(s.tax), courierFeesPaisa: n(s.courier), discountPaisa: n(s.discount) };
  });
  const sum = (k: keyof (typeof sources)[number]) => sources.reduce((t, s) => t + (s[k] as number), 0);
  const revenue = sum("revenuePaisa");
  const cogs = sum("cogsPaisa");
  const adInShop = ads.filter((a) => a.currency === ws.currency).reduce((t, a) => t + (a._sum.spendMinor ?? 0), 0);
  const expenseTotal = expenses.reduce((t, e) => t + (e._sum.amountPaisa ?? 0), 0);
  const gross = revenue - cogs;
  const net = gross + sum("deliveryIncomePaisa") - sum("courierFeesPaisa") - n(returns?.fees) - adInShop - expenseTotal;

  return {
    from,
    to,
    currency: ws.currency,
    revenuePaisa: revenue,
    cogsPaisa: cogs,
    grossProfitPaisa: gross,
    grossMarginPct: revenue ? Math.round((gross / revenue) * 1000) / 10 : 0,
    deliveryIncomePaisa: sum("deliveryIncomePaisa"),
    courierFeesPaisa: sum("courierFeesPaisa"),
    returns: { orders: n(returns?.orders), courierFeesPaisa: n(returns?.fees) },
    adSpend: { totalPaisa: adInShop, byPlatform: ads.map((a) => ({ provider: a.provider, currency: a.currency, spendMinor: a._sum.spendMinor ?? 0, counted: a.currency === ws.currency })) },
    expenses: { totalPaisa: expenseTotal, byCategory: expenses.map((e) => ({ category: e.category, amountPaisa: e._sum.amountPaisa ?? 0 })).sort((a, b) => b.amountPaisa - a.amountPaisa) },
    taxCollectedPaisa: sum("taxPaisa"),
    discountsPaisa: sum("discountPaisa"),
    netProfitPaisa: net,
    orders: sum("orders"),
    bySource: sources,
    itemsWithoutCost: cogsBySource.reduce((t, c) => t + n(c.nocost), 0),
    daily: daily.map((d) => ({ day: d.day, revenuePaisa: n(d.revenue), cogsPaisa: n(d.cogs), grossProfitPaisa: n(d.revenue) - n(d.cogs) })),
    topProducts: top.map((t) => ({ name: t.name, quantity: n(t.qty), revenuePaisa: n(t.revenue), cogsPaisa: n(t.cogs), profitPaisa: n(t.revenue) - n(t.cogs) })),
  };
}

export default async function accountRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/reports/profit", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], querystring: z.object({ from: Day.optional(), to: Day.optional() }) } }, async (req) => {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { timezone: true } });
    const today = todayIn(ws.timezone);
    return profitAndLoss(req.ctx.workspaceId, req.query.from ?? `${today.slice(0, 7)}-01`, req.query.to ?? today);
  });

  /** One line per month: the shape for a 12-month trend. */
  r.get("/reports/profit/monthly", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], querystring: z.object({ months: z.coerce.number().min(1).max(24).default(6) }) } }, async (req) => {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { timezone: true } });
    const today = todayIn(ws.timezone);
    const [y, m] = today.split("-").map(Number);
    const out = [];
    for (let k = req.query.months - 1; k >= 0; k--) {
      const d = new Date(Date.UTC(y, m - 1 - k, 1));
      const first = d.toISOString().slice(0, 10);
      const last = k === 0 ? today : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
      const p = await profitAndLoss(req.ctx.workspaceId, first, last);
      out.push({ month: first.slice(0, 7), revenuePaisa: p.revenuePaisa, cogsPaisa: p.cogsPaisa, grossProfitPaisa: p.grossProfitPaisa, adSpendPaisa: p.adSpend.totalPaisa, expensesPaisa: p.expenses.totalPaisa, netProfitPaisa: p.netProfitPaisa, orders: p.orders });
    }
    return out;
  });

  // ---- expenses ----
  const ExpenseBody = z.object({ category: z.string().min(1).max(60), amount: z.number().positive(), note: z.string().max(300).optional(), spentAt: z.coerce.date().optional() });

  r.get("/expenses", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], querystring: z.object({ from: Day.optional(), to: Day.optional() }) } }, async (req) => {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { timezone: true } });
    const today = todayIn(ws.timezone);
    const from = req.query.from ?? `${today.slice(0, 7)}-01`;
    const to = req.query.to ?? today;
    const rows = await prisma.expense.findMany({ where: { workspaceId: req.ctx.workspaceId, spentAt: { gte: zonedStart(from, ws.timezone), lt: zonedStart(addDays(to, 1), ws.timezone) } }, orderBy: { spentAt: "desc" } });
    const categories = await prisma.expense.findMany({ where: { workspaceId: req.ctx.workspaceId }, distinct: ["category"], select: { category: true } });
    return { items: rows, categories: [...new Set(["Rent", "Salary", "Packaging", "Utilities", "Marketing", "Transport", ...categories.map((c) => c.category)])] };
  });

  r.post("/expenses", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], body: ExpenseBody } }, async (req, reply) => {
    const b = req.body;
    const e = await prisma.expense.create({ data: { workspaceId: req.ctx.workspaceId, category: b.category.trim(), amountPaisa: Math.round(b.amount * 100), note: b.note, spentAt: b.spentAt ?? new Date(), createdById: req.ctx.userId } });
    return reply.code(201).send(e);
  });

  r.delete("/expenses/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], params: IdParam } }, async (req) => {
    const res = await prisma.expense.deleteMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!res.count) throw notFound("Expense");
    return { ok: true };
  });
}
