import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { adPlatforms, adRunner } from "../ads/registry.ts";
import { credsOf } from "../services/integrations.ts";
import { badRequest } from "../lib/errors.ts";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Pull daily campaign numbers from every connected ad account into AdInsight. Re-running a range overwrites it. */
export async function syncAds(workspaceId: string, from: string, to: string) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { currency: true } });
  const accounts = await prisma.integration.findMany({ where: { workspaceId, kind: "ADS", active: true } });
  const results: { provider: string; rows: number; error?: string }[] = [];
  for (const acct of accounts) {
    if (!adPlatforms.has(acct.provider)) continue;
    try {
      const rows = await adRunner(acct.provider, ws.currency).fetchDaily(credsOf(acct), { from, to });
      for (const r of rows) {
        const date = new Date(`${r.date}T00:00:00Z`);
        const data = { accountId: r.accountId, campaignName: r.campaignName, spendMinor: r.spendMinor, currency: r.currency, impressions: r.impressions, clicks: r.clicks, conversions: r.conversions, conversionValueMinor: r.conversionValueMinor };
        await prisma.adInsight.upsert({
          where: { workspaceId_provider_campaignId_date: { workspaceId, provider: acct.provider, campaignId: r.campaignId, date } },
          create: { workspaceId, provider: acct.provider, campaignId: r.campaignId, date, ...data },
          update: data,
        });
      }
      await prisma.integration.update({ where: { id: acct.id }, data: { lastSyncAt: new Date(), lastError: null } });
      results.push({ provider: acct.provider, rows: rows.length });
    } catch (err: any) {
      const msg = String(err?.message ?? err).slice(0, 300);
      await prisma.integration.update({ where: { id: acct.id }, data: { lastError: msg } });
      results.push({ provider: acct.provider, rows: 0, error: msg });
    }
  }
  return results;
}

/** Daily job: refresh the last 3 days (platforms keep adjusting recent numbers) for every shop with ad accounts. */
export async function syncAllAds() {
  const to = isoDay(new Date());
  const from = isoDay(new Date(Date.now() - 2 * 86400_000));
  const shops = await prisma.integration.findMany({ where: { kind: "ADS", active: true }, distinct: ["workspaceId"], select: { workspaceId: true } });
  for (const s of shops) await syncAds(s.workspaceId, from, to).catch((e) => console.warn(`[ads] sync failed for ${s.workspaceId}: ${e?.message}`));
}

const totals = (rows: { spendMinor: number; impressions: number; clicks: number; conversions: number; conversionValueMinor: number }[]) => {
  const t = rows.reduce((a, r) => ({ spendMinor: a.spendMinor + r.spendMinor, impressions: a.impressions + r.impressions, clicks: a.clicks + r.clicks, conversions: a.conversions + r.conversions, conversionValueMinor: a.conversionValueMinor + r.conversionValueMinor }), { spendMinor: 0, impressions: 0, clicks: 0, conversions: 0, conversionValueMinor: 0 });
  return {
    ...t,
    ctrPct: t.impressions ? Math.round((t.clicks / t.impressions) * 10000) / 100 : 0,
    cpcMinor: t.clicks ? Math.round(t.spendMinor / t.clicks) : 0,
    costPerResultMinor: t.conversions ? Math.round(t.spendMinor / t.conversions) : 0,
    roas: t.spendMinor ? Math.round((t.conversionValueMinor / t.spendMinor) * 100) / 100 : 0,
  };
};

export default async function adsRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post("/ads/sync", { onRequest: [app.member("ADMIN")], schema: { tags: ["ads"], body: z.object({ from: Day.optional(), to: Day.optional() }).nullish() } }, async (req) => {
    const to = req.body?.to ?? isoDay(new Date());
    const from = req.body?.from ?? isoDay(new Date(Date.now() - 29 * 86400_000));
    if (from > to) throw badRequest("from must be before to");
    if ((new Date(to).getTime() - new Date(from).getTime()) / 86400_000 > 400) throw badRequest("Sync at most about a year at a time");
    return { from, to, results: await syncAds(req.ctx.workspaceId, from, to) };
  });

  /** One month: totals per platform and per campaign, plus a monthly trend for the last 12 months. */
  r.get("/ads/summary", { onRequest: [app.member()], schema: { tags: ["ads"], querystring: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const shop = await prisma.workspace.findUniqueOrThrow({ where: { id: ws }, select: { currency: true } });
    const month = req.query.month ?? isoDay(new Date()).slice(0, 7);
    const [y, m] = month.split("-").map(Number);
    const start = new Date(Date.UTC(y, m - 1, 1));
    const end = new Date(Date.UTC(y, m, 0));
    const rows = await prisma.adInsight.findMany({ where: { workspaceId: ws, date: { gte: start, lte: end } }, orderBy: { date: "asc" } });

    const platforms = [...new Set(rows.map((r) => r.provider))].map((p) => {
      const list = rows.filter((r) => r.provider === p);
      return { provider: p, name: adPlatforms.has(p) ? adPlatforms.get(p).name : p, currency: list[0]?.currency ?? shop.currency, ...totals(list) };
    });
    const campaigns = [...new Set(rows.map((r) => `${r.provider}|${r.campaignId}`))].map((k) => {
      const list = rows.filter((r) => `${r.provider}|${r.campaignId}` === k);
      return { provider: list[0].provider, campaignId: list[0].campaignId, name: list[list.length - 1].campaignName, currency: list[0].currency, ...totals(list) };
    }).sort((a, b) => b.spendMinor - a.spendMinor);
    const days = [...new Set(rows.map((r) => isoDay(r.date)))].map((d) => ({ day: d, ...Object.fromEntries(platforms.map((p) => [p.provider, rows.filter((r) => r.provider === p.provider && isoDay(r.date) === d).reduce((t, r) => t + r.spendMinor, 0)])) }));

    // Last 12 months, spend and results per platform.
    const trendStart = new Date(Date.UTC(y, m - 12, 1));
    const trend = await prisma.$queryRaw<{ month: string; provider: string; currency: string; spend: bigint; conversions: bigint; value: bigint }[]>`
      SELECT to_char(date, 'YYYY-MM') AS month, provider, currency, sum("spendMinor") AS spend, sum(conversions) AS conversions, sum("conversionValueMinor") AS value
      FROM "AdInsight" WHERE "workspaceId" = ${ws} AND date >= ${trendStart} AND date <= ${end} GROUP BY 1, 2, 3 ORDER BY 1`;

    // What the shop actually sold that month, to compare with what the platforms claim.
    const [sold] = await prisma.$queryRaw<{ revenue: bigint; orders: bigint }[]>`
      SELECT coalesce(sum("totalPaisa"), 0) AS revenue, count(*) AS orders FROM "Order"
      WHERE "workspaceId" = ${ws} AND "deletedAt" IS NULL AND status NOT IN ('CANCELLED', 'RETURNED') AND "createdAt" >= ${start} AND "createdAt" < ${new Date(Date.UTC(y, m, 1))}`;
    const accounts = await prisma.integration.findMany({ where: { workspaceId: ws, kind: "ADS" }, select: { provider: true, lastSyncAt: true, lastError: true, active: true } });
    const spendInShop = platforms.filter((p) => p.currency === shop.currency).reduce((t, p) => t + p.spendMinor, 0);
    return {
      month,
      currency: shop.currency,
      total: totals(rows.filter((r) => r.currency === shop.currency)),
      platforms,
      campaigns,
      days,
      trend: trend.map((t) => ({ month: t.month, provider: t.provider, currency: t.currency, spendMinor: Number(t.spend), conversions: Number(t.conversions), conversionValueMinor: Number(t.value) })),
      shopSales: { revenuePaisa: Number(sold?.revenue ?? 0), orders: Number(sold?.orders ?? 0), blendedRoas: spendInShop ? Math.round((Number(sold?.revenue ?? 0) / spendInShop) * 100) / 100 : 0 },
      accounts,
    };
  });
}
