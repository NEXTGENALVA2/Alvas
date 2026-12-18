/**
 * Ads against sales: what each campaign cost, set against the orders it really brought in.
 *
 * An order belongs to an ad when the customer came from it: the chat started from a Click-to-Messenger or
 * WhatsApp ad (the ad referral on the first message), the website visit carried utm tags or a click id,
 * or someone on the team picked the campaign on the order. Orders are matched to synced campaigns by
 * campaign id, then by name. Platform "conversions" are shown next to real orders so the gap is visible.
 */
import { prisma } from "../lib/prisma.ts";
import { zonedStart } from "../routes/accounts.ts";

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const addDays = (day: string, k: number) => new Date(new Date(`${day}T00:00:00Z`).getTime() + k * 86400_000).toISOString().slice(0, 10);
const LOST = new Set(["CANCELLED", "RETURNED"]);

interface Row {
  key: string;
  provider: string;
  campaignId: string | null;
  campaignName: string;
  currency: string;
  matched: boolean;
  spendMinor: number;
  impressions: number;
  clicks: number;
  platformConversions: number;
  platformValueMinor: number;
  orders: number;
  delivered: number;
  returned: number;
  cancelled: number;
  revenuePaisa: number;
  cogsPaisa: number;
  courierFeesPaisa: number;
  orderIds: string[];
}

export async function adsVsSales(workspaceId: string, from: string, to: string) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
  const start = zonedStart(from, ws.timezone);
  const end = zonedStart(addDays(to, 1), ws.timezone);
  const [insights, orders] = await Promise.all([
    prisma.adInsight.findMany({ where: { workspaceId, date: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } } }),
    prisma.order.findMany({
      where: { workspaceId, deletedAt: null, createdAt: { gte: start, lt: end } },
      select: { id: true, number: true, status: true, source: true, createdAt: true, subtotalPaisa: true, discountPaisa: true, courierFeePaisa: true, adProvider: true, adCampaignId: true, adCampaignName: true, items: { select: { quantity: true, unitCostPaisa: true } } },
    }),
  ]);

  const rows = new Map<string, Row>();
  const blank = (key: string, provider: string, campaignId: string | null, campaignName: string, currency: string, matched: boolean): Row => ({ key, provider, campaignId, campaignName, currency, matched, spendMinor: 0, impressions: 0, clicks: 0, platformConversions: 0, platformValueMinor: 0, orders: 0, delivered: 0, returned: 0, cancelled: 0, revenuePaisa: 0, cogsPaisa: 0, courierFeesPaisa: 0, orderIds: [] });
  for (const i of insights) {
    const key = `${i.provider}|${i.campaignId}`;
    const r = rows.get(key) ?? blank(key, i.provider, i.campaignId, i.campaignName, i.currency, true);
    r.spendMinor += i.spendMinor;
    r.impressions += i.impressions;
    r.clicks += i.clicks;
    r.platformConversions += i.conversions;
    r.platformValueMinor += i.conversionValueMinor;
    rows.set(key, r);
  }
  const campaigns = [...rows.values()];

  /** Find the synced campaign an order's ad belongs to. */
  const matchCampaign = (o: (typeof orders)[number]) => {
    const same = campaigns.filter((c) => c.provider === o.adProvider);
    if (o.adCampaignId) {
      const byId = same.find((c) => c.campaignId === o.adCampaignId);
      if (byId) return byId;
    }
    const n = norm(o.adCampaignName);
    if (!n) return null;
    return same.find((c) => norm(c.campaignName) === n) ?? same.find((c) => norm(c.campaignName).includes(n) || n.includes(norm(c.campaignName))) ?? null;
  };

  const organic = blank("organic", "", null, "Not from an ad", ws.currency, false);
  const daily = new Map<string, { spendMinor: number; adRevenuePaisa: number; allRevenuePaisa: number; adOrders: number; orders: number }>();
  const dayOf = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: ws.timezone });
  for (let d = from; d <= to; d = addDays(d, 1)) daily.set(d, { spendMinor: 0, adRevenuePaisa: 0, allRevenuePaisa: 0, adOrders: 0, orders: 0 });
  for (const i of insights) {
    const dd = daily.get(i.date.toISOString().slice(0, 10));
    if (dd && i.currency === ws.currency) dd.spendMinor += i.spendMinor;
  }

  for (const o of orders) {
    let row: Row;
    if (!o.adProvider) row = organic;
    else {
      const hit = matchCampaign(o);
      if (hit) row = hit;
      else {
        // From an ad we have no numbers for: still counted, grouped by what we know about it.
        const key = `unmatched|${o.adProvider}|${norm(o.adCampaignName) || o.adCampaignId || "?"}`;
        row = rows.get(key) ?? blank(key, o.adProvider, o.adCampaignId, o.adCampaignName || o.adCampaignId || "Unknown ad", ws.currency, false);
        rows.set(key, row);
      }
    }
    row.orders++;
    row.orderIds.push(o.id);
    if (o.status === "DELIVERED") row.delivered++;
    if (o.status === "RETURNED") row.returned++;
    if (o.status === "CANCELLED") row.cancelled++;
    const dd = daily.get(dayOf(o.createdAt));
    if (LOST.has(o.status)) {
      if (o.status === "RETURNED") row.courierFeesPaisa += o.courierFeePaisa;
      continue;
    }
    const revenue = o.subtotalPaisa - o.discountPaisa;
    row.revenuePaisa += revenue;
    row.cogsPaisa += o.items.reduce((t, i) => t + i.quantity * i.unitCostPaisa, 0);
    row.courierFeesPaisa += o.courierFeePaisa;
    if (dd) {
      dd.allRevenuePaisa += revenue;
      dd.orders++;
      if (row !== organic) {
        dd.adRevenuePaisa += revenue;
        dd.adOrders++;
      }
    }
  }

  const finish = (r: Row) => {
    const comparable = r.currency === ws.currency;
    const gross = r.revenuePaisa - r.cogsPaisa;
    const live = r.orders - r.cancelled;
    return {
      key: r.key, provider: r.provider, campaignId: r.campaignId, campaignName: r.campaignName, currency: r.currency, matched: r.matched, comparable,
      spendMinor: r.spendMinor, impressions: r.impressions, clicks: r.clicks, platformConversions: r.platformConversions, platformValueMinor: r.platformValueMinor,
      orders: r.orders, delivered: r.delivered, returned: r.returned, cancelled: r.cancelled,
      revenuePaisa: r.revenuePaisa, cogsPaisa: r.cogsPaisa, grossProfitPaisa: gross, courierFeesPaisa: r.courierFeesPaisa,
      /** Profit left after product cost, courier fees and the ad spend. */
      profitAfterAdsPaisa: comparable ? gross - r.courierFeesPaisa - r.spendMinor : null,
      /** Real return on ad spend: sales from real orders per 1 spent. */
      roas: comparable && r.spendMinor ? Math.round((r.revenuePaisa / r.spendMinor) * 100) / 100 : null,
      platformRoas: r.spendMinor ? Math.round((r.platformValueMinor / r.spendMinor) * 100) / 100 : null,
      costPerOrderMinor: live > 0 && r.spendMinor ? Math.round(r.spendMinor / live) : null,
      costPerDeliveredMinor: r.delivered && r.spendMinor ? Math.round(r.spendMinor / r.delivered) : null,
      deliveryRatePct: r.delivered + r.returned ? Math.round((r.delivered / (r.delivered + r.returned)) * 100) : null,
      orderIds: r.orderIds.slice(0, 200),
    };
  };

  const list = [...rows.values()].map(finish).sort((a, b) => b.spendMinor - a.spendMinor || b.revenuePaisa - a.revenuePaisa);
  const counted = list.filter((r) => r.comparable);
  const spend = counted.reduce((t, r) => t + r.spendMinor, 0);
  const adRevenue = list.reduce((t, r) => t + r.revenuePaisa, 0);
  const adOrders = list.reduce((t, r) => t + r.orders, 0);
  const org = finish(organic);
  const allRevenue = adRevenue + org.revenuePaisa;
  const adGross = list.reduce((t, r) => t + r.grossProfitPaisa - r.courierFeesPaisa, 0);
  return {
    from,
    to,
    currency: ws.currency,
    totals: {
      spendMinor: spend,
      otherCurrencySpend: list.filter((r) => !r.comparable && r.spendMinor).map((r) => ({ provider: r.provider, currency: r.currency, spendMinor: r.spendMinor })),
      adOrders,
      adRevenuePaisa: adRevenue,
      organicOrders: org.orders,
      organicRevenuePaisa: org.revenuePaisa,
      /** Share of sales that came from ads. */
      adSharePct: allRevenue ? Math.round((adRevenue / allRevenue) * 100) : 0,
      roas: spend ? Math.round((adRevenue / spend) * 100) / 100 : null,
      /** All sales against all ad spend: useful when many buyers don't come through a tracked ad. */
      blendedRoas: spend ? Math.round((allRevenue / spend) * 100) / 100 : null,
      costPerOrderMinor: adOrders && spend ? Math.round(spend / adOrders) : null,
      profitAfterAdsPaisa: adGross - spend,
      platformConversions: list.reduce((t, r) => t + r.platformConversions, 0),
      unmatchedOrders: list.filter((r) => !r.matched).reduce((t, r) => t + r.orders, 0),
    },
    campaigns: list,
    organic: org,
    daily: [...daily.entries()].map(([day, d]) => ({ day, ...d })),
    /** Campaign choices for tagging an order by hand. */
    choices: campaigns.map((c) => ({ provider: c.provider, campaignId: c.campaignId, campaignName: c.campaignName })),
  };
}
