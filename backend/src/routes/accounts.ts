import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { IdParam } from "./_shared.ts";
import { daysIn, postRecurringCosts, prevMonth, thisMonth } from "../services/payroll.ts";

export const COST_CATEGORIES = ["Rent", "Salary", "Electricity", "Internet", "Software and subscriptions", "Packaging", "Marketing", "Transport", "Office", "Bank and payment fees", "Other"];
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
export async function profitAndLoss(workspaceId: string, from: string, to: string) {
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
    await postRecurringCosts(req.ctx.workspaceId);
    return profitAndLoss(req.ctx.workspaceId, req.query.from ?? `${today.slice(0, 7)}-01`, req.query.to ?? today);
  });

  /** One line per month: the shape for a 12-month trend. */
  /** Ad spend per campaign against the orders it really brought in. */
  r.get("/reports/ads-sales", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], querystring: z.object({ from: Day.optional(), to: Day.optional() }) } }, async (req) => {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { timezone: true } });
    const today = todayIn(ws.timezone);
    const { adsVsSales } = await import("../services/adsales.ts");
    return adsVsSales(req.ctx.workspaceId, req.query.from ?? `${today.slice(0, 8)}01`, req.query.to ?? today);
  });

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
    await postRecurringCosts(req.ctx.workspaceId);
    const rows = await prisma.expense.findMany({ where: { workspaceId: req.ctx.workspaceId, spentAt: { gte: zonedStart(from, ws.timezone), lt: zonedStart(addDays(to, 1), ws.timezone) } }, orderBy: { spentAt: "desc" } });
    const categories = await prisma.expense.findMany({ where: { workspaceId: req.ctx.workspaceId }, distinct: ["category"], select: { category: true } });
    return {
      items: rows.map((e) => ({ ...e, from: e.payslipId ? "payroll" : e.recurringId ? "monthly" : "manual" })),
      categories: [...new Set([...COST_CATEGORIES, ...categories.map((c) => c.category)])],
    };
  });

  r.post("/expenses", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], body: ExpenseBody } }, async (req, reply) => {
    const b = req.body;
    const e = await prisma.expense.create({ data: { workspaceId: req.ctx.workspaceId, category: b.category.trim(), amountPaisa: Math.round(b.amount * 100), note: b.note, spentAt: b.spentAt ?? new Date(), createdById: req.ctx.userId } });
    return reply.code(201).send(e);
  });

  r.delete("/expenses/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], params: IdParam } }, async (req) => {
    const e = await prisma.expense.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!e) throw notFound("Expense");
    if (e.payslipId) throw badRequest("This salary came from payroll. Change it in Team and payroll.");
    // A monthly cost's expense is skipped for that month, not posted again.
    if (e.recurringId) await prisma.expense.update({ where: { id: e.id }, data: { amountPaisa: 0, note: `${e.note ?? ""} (skipped this month)`.trim() } });
    else await prisma.expense.delete({ where: { id: e.id } });
    return { ok: true };
  });

  // ---- monthly costs (rent, internet, software subscriptions) ----
  const CostBody = z.object({
    name: z.string().trim().min(1).max(80),
    category: z.string().trim().min(1).max(60),
    amount: z.number().positive().max(100_000_000),
    dayOfMonth: z.number().int().min(1).max(31).default(1),
    startMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
    endMonth: z.string().regex(/^\d{4}-\d{2}$/).nullish(),
    vendor: z.string().trim().max(80).nullish(),
    note: z.string().trim().max(300).nullish(),
    active: z.boolean().default(true),
  });

  r.get("/costs/recurring", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"] } }, async (req) => {
    const rows = await prisma.recurringCost.findMany({ where: { workspaceId: req.ctx.workspaceId }, include: { expenses: { orderBy: { spentAt: "desc" }, take: 1, select: { month: true, spentAt: true } } }, orderBy: [{ active: "desc" }, { category: "asc" }, { name: "asc" }] });
    const monthly = rows.filter((c) => c.active).reduce((n, c) => n + c.amountPaisa, 0);
    return { monthlyTotalPaisa: monthly, categories: COST_CATEGORIES, items: rows.map(({ expenses, ...c }) => ({ ...c, lastPosted: expenses[0]?.month ?? null })) };
  });

  r.post("/costs/recurring", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], body: CostBody } }, async (req, reply) => {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { timezone: true } });
    const b = req.body;
    const c = await prisma.recurringCost.create({ data: { workspaceId: req.ctx.workspaceId, name: b.name, category: b.category, amountPaisa: Math.round(b.amount * 100), dayOfMonth: b.dayOfMonth, startMonth: b.startMonth ?? thisMonth(ws.timezone), endMonth: b.endMonth ?? null, vendor: b.vendor ?? null, note: b.note ?? null, active: b.active } });
    await postRecurringCosts(req.ctx.workspaceId);
    return reply.code(201).send(c);
  });

  r.patch("/costs/recurring/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], params: IdParam, body: CostBody.partial().omit({ dayOfMonth: true, active: true }).extend({ dayOfMonth: z.number().int().min(1).max(31).optional(), active: z.boolean().optional() }) } }, async (req) => {
    const c = await prisma.recurringCost.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!c) throw notFound("Monthly cost");
    const b = req.body;
    // A new amount applies from now on; months already posted keep what was paid.
    const updated = await prisma.recurringCost.update({ where: { id: c.id }, data: { name: b.name, category: b.category, amountPaisa: b.amount === undefined ? undefined : Math.round(b.amount * 100), dayOfMonth: b.dayOfMonth, startMonth: b.startMonth, endMonth: b.endMonth, vendor: b.vendor, note: b.note, active: b.active } });
    await postRecurringCosts(req.ctx.workspaceId);
    return updated;
  });

  r.delete("/costs/recurring/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], params: IdParam } }, async (req) => {
    const c = await prisma.recurringCost.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!c) throw notFound("Monthly cost");
    // Past months stay in the books; only future posting stops.
    await prisma.recurringCost.delete({ where: { id: c.id } });
    return { ok: true };
  });

  /**
   * The month's books on one page: profit and loss, the month before for comparison, costs split into salaries,
   * monthly bills and one-off spending, payroll status, and where money was lost (returns, items sold below cost, discounts).
   */
  r.get("/accounts/month", { onRequest: [app.member("ADMIN")], schema: { tags: ["accounts"], querystring: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }) } }, async (req) => {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { timezone: true, currency: true } });
    const today = todayIn(ws.timezone);
    const month = req.query.month ?? today.slice(0, 7);
    if (month > today.slice(0, 7)) throw badRequest("That month has not started yet");
    await postRecurringCosts(req.ctx.workspaceId);
    const last = month === today.slice(0, 7) ? today : `${month}-${String(daysIn(month)).padStart(2, "0")}`;
    const pm = prevMonth(month);
    const [pl, prev] = await Promise.all([profitAndLoss(req.ctx.workspaceId, `${month}-01`, last), profitAndLoss(req.ctx.workspaceId, `${pm}-01`, `${pm}-${String(daysIn(pm)).padStart(2, "0")}`)]);
    const start = zonedStart(`${month}-01`, ws.timezone), end = zonedStart(addDays(last, 1), ws.timezone);
    const expenses = await prisma.expense.findMany({ where: { workspaceId: req.ctx.workspaceId, spentAt: { gte: start, lt: end } } });
    const split = { salaryPaisa: 0, monthlyPaisa: 0, oneOffPaisa: 0 };
    for (const e of expenses) {
      if (e.payslipId) split.salaryPaisa += e.amountPaisa;
      else if (e.recurringId) split.monthlyPaisa += e.amountPaisa;
      else split.oneOffPaisa += e.amountPaisa;
    }
    const belowCost = await prisma.$queryRaw<{ name: string; qty: bigint; loss: bigint }[]>`
      SELECT i.name, sum(i.quantity) AS qty, sum(i.quantity * (i."unitCostPaisa" - i."unitPricePaisa")) AS loss
      FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
      WHERE o."workspaceId" = ${req.ctx.workspaceId} AND o."deletedAt" IS NULL AND o."createdAt" >= ${start} AND o."createdAt" < ${end} AND o.status NOT IN ('CANCELLED', 'RETURNED') AND i."unitPricePaisa" < i."unitCostPaisa"
      GROUP BY i.name ORDER BY 3 DESC LIMIT 10`;
    const [returned] = await prisma.$queryRaw<{ orders: bigint; value: bigint }[]>`
      SELECT count(*) AS orders, coalesce(sum("subtotalPaisa" - "discountPaisa"), 0) AS value FROM "Order"
      WHERE "workspaceId" = ${req.ctx.workspaceId} AND "deletedAt" IS NULL AND "createdAt" >= ${start} AND "createdAt" < ${end} AND status = 'RETURNED'`;
    const cancelled = await prisma.order.count({ where: { workspaceId: req.ctx.workspaceId, deletedAt: null, createdAt: { gte: start, lt: end }, status: "CANCELLED" } });
    const payroll = await prisma.payrollRun.findUnique({ where: { workspaceId_month: { workspaceId: req.ctx.workspaceId, month } }, include: { payslips: { select: { grossPaisa: true, netPaisa: true, paidAt: true } } } });
    const recurring = await prisma.recurringCost.findMany({ where: { workspaceId: req.ctx.workspaceId, active: true }, orderBy: { amountPaisa: "desc" } });
    const n = (v: unknown) => Number(v ?? 0);
    const totalOrders = pl.orders + n(returned?.orders) + cancelled;
    return {
      month,
      partial: month === today.slice(0, 7),
      currency: ws.currency,
      pl,
      prev: { month: pm, revenuePaisa: prev.revenuePaisa, grossProfitPaisa: prev.grossProfitPaisa, netProfitPaisa: prev.netProfitPaisa, expensesPaisa: prev.expenses.totalPaisa, orders: prev.orders },
      costs: { ...split, totalPaisa: split.salaryPaisa + split.monthlyPaisa + split.oneOffPaisa, byCategory: pl.expenses.byCategory },
      losses: {
        returnedOrders: n(returned?.orders),
        returnedValuePaisa: n(returned?.value),
        returnCourierFeesPaisa: pl.returns.courierFeesPaisa,
        returnRatePct: totalOrders ? Math.round((n(returned?.orders) / totalOrders) * 1000) / 10 : 0,
        cancelledOrders: cancelled,
        discountsPaisa: pl.discountsPaisa,
        belowCost: belowCost.map((b) => ({ name: b.name, quantity: n(b.qty), lossPaisa: n(b.loss) })),
        itemsWithoutCost: pl.itemsWithoutCost,
      },
      payroll: payroll ? { status: payroll.status, people: payroll.payslips.length, grossPaisa: payroll.payslips.reduce((t, p) => t + p.grossPaisa, 0), unpaid: payroll.payslips.filter((p) => !p.paidAt).length } : null,
      recurring: { count: recurring.length, monthlyPaisa: recurring.reduce((t, c) => t + c.amountPaisa, 0) },
    };
  });
}
