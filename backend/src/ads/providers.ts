import { env } from "../config/env.ts";
import { fromMajor, readJson } from "../integrations/common.ts";
import type { AdPlatform, AdRow } from "./types.ts";

const num = (v: unknown) => (v == null || v === "" ? 0 : Number(v) || 0);

/**
 * Meta (Facebook and Instagram ads): Marketing API insights, level=campaign, one row per day.
 * Needs a token with ads_read for the ad account (a system user token from Business Settings works).
 */
export const metaAds: AdPlatform = {
  key: "meta",
  name: "Meta ads (Facebook, Instagram)",
  countries: ["*"],
  docsUrl: "https://developers.facebook.com/docs/marketing-api/insights",
  credentials: [
    { key: "adAccountId", label: "Ad account ID", secret: false, required: true, help: "The number after act_ in Ads Manager, e.g. 1234567890" },
    { key: "accessToken", label: "Access token (ads_read)", secret: true, required: true },
  ],

  async fetchDaily(c, range) {
    const act = c.adAccountId.replace(/^act_/, "");
    const base = `https://graph.facebook.com/${env.META_GRAPH_VERSION}`;
    const acct = await readJson(await fetch(`${base}/act_${act}?fields=currency&access_token=${encodeURIComponent(c.accessToken)}`, { signal: AbortSignal.timeout(20000) }));
    if (acct.error) throw new Error(`Meta: ${acct.error.message}`);
    const currency = String(acct.currency || "USD");
    const q = new URLSearchParams({
      level: "campaign",
      time_increment: "1",
      time_range: JSON.stringify({ since: range.from, until: range.to }),
      fields: "campaign_id,campaign_name,spend,impressions,clicks,actions,action_values",
      limit: "500",
      access_token: c.accessToken,
    });
    const rows: AdRow[] = [];
    let url: string | null = `${base}/act_${act}/insights?${q}`;
    while (url) {
      const data = await readJson(await fetch(url, { signal: AbortSignal.timeout(30000) }));
      if (data.error) throw new Error(`Meta: ${data.error.message}`);
      for (const r of data.data ?? []) {
        const purchase = (list: any[] | undefined) => num((list ?? []).find((a) => a.action_type === "purchase" || a.action_type === "omni_purchase")?.value);
        rows.push({
          accountId: act,
          campaignId: String(r.campaign_id),
          campaignName: String(r.campaign_name ?? r.campaign_id),
          date: String(r.date_start),
          spendMinor: fromMajor(num(r.spend), currency),
          currency,
          impressions: num(r.impressions),
          clicks: num(r.clicks),
          conversions: purchase(r.actions),
          conversionValueMinor: fromMajor(purchase(r.action_values), currency),
        });
      }
      url = data.paging?.next ?? null;
    }
    return rows;
  },
};

/** TikTok for Business: integrated report, campaign level, by day. */
export const tiktokAds: AdPlatform = {
  key: "tiktok",
  name: "TikTok ads",
  countries: ["*"],
  docsUrl: "https://business-api.tiktok.com/portal/docs",
  credentials: [
    { key: "advertiserId", label: "Advertiser ID", secret: false, required: true },
    { key: "accessToken", label: "Access token", secret: true, required: true },
  ],

  async fetchDaily(c, range) {
    const headers = { "Access-Token": c.accessToken };
    const info = await readJson(await fetch(`${env.TIKTOK_API_BASE}/advertiser/info/?advertiser_ids=${encodeURIComponent(JSON.stringify([c.advertiserId]))}&fields=${encodeURIComponent('["currency"]')}`, { headers, signal: AbortSignal.timeout(20000) }));
    if (info.code && info.code !== 0) throw new Error(`TikTok: ${info.message}`);
    const currency = String(info.data?.list?.[0]?.currency || "USD");
    const rows: AdRow[] = [];
    for (let page = 1; page < 50; page++) {
      const q = new URLSearchParams({
        advertiser_id: c.advertiserId,
        report_type: "BASIC",
        data_level: "AUCTION_CAMPAIGN",
        dimensions: JSON.stringify(["campaign_id", "stat_time_day"]),
        metrics: JSON.stringify(["campaign_name", "spend", "impressions", "clicks", "complete_payment", "total_complete_payment_rate", "complete_payment_roas"]),
        start_date: range.from,
        end_date: range.to,
        page: String(page),
        page_size: "1000",
      });
      const data = await readJson(await fetch(`${env.TIKTOK_API_BASE}/report/integrated/get/?${q}`, { headers, signal: AbortSignal.timeout(30000) }));
      if (data.code !== 0) throw new Error(`TikTok: ${data.message}`);
      for (const r of data.data?.list ?? []) {
        const m = r.metrics ?? {};
        const spend = num(m.spend);
        rows.push({
          accountId: c.advertiserId,
          campaignId: String(r.dimensions.campaign_id),
          campaignName: String(m.campaign_name ?? r.dimensions.campaign_id),
          date: String(r.dimensions.stat_time_day).slice(0, 10),
          spendMinor: fromMajor(spend, currency),
          currency,
          impressions: num(m.impressions),
          clicks: num(m.clicks),
          conversions: num(m.complete_payment),
          conversionValueMinor: fromMajor(spend * num(m.complete_payment_roas), currency),
        });
      }
      const pages = data.data?.page_info?.total_page ?? 1;
      if (page >= pages) break;
    }
    return rows;
  },
};

/**
 * Google Ads API: GAQL over campaign with segments.date. Needs a developer token and an OAuth
 * refresh token for a user with access to the customer (client ID and secret from Google Cloud).
 */
export const googleAds: AdPlatform = {
  key: "google",
  name: "Google ads",
  countries: ["*"],
  docsUrl: "https://developers.google.com/google-ads/api/docs/start",
  credentials: [
    { key: "customerId", label: "Customer ID", secret: false, required: true, help: "10 digits, without dashes" },
    { key: "loginCustomerId", label: "Manager (MCC) ID", secret: false, required: false, help: "Only if you sign in through a manager account" },
    { key: "developerToken", label: "Developer token", secret: true, required: true },
    { key: "clientId", label: "OAuth client ID", secret: false, required: true },
    { key: "clientSecret", label: "OAuth client secret", secret: true, required: true },
    { key: "refreshToken", label: "OAuth refresh token", secret: true, required: true },
  ],

  async fetchDaily(c, range) {
    const tok = await readJson(
      await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken, grant_type: "refresh_token" }),
        signal: AbortSignal.timeout(20000),
      }),
    );
    if (!tok.access_token) throw new Error(`Google sign-in failed: ${tok.error_description || tok.error || "no token"}`);
    const cid = c.customerId.replace(/\D/g, "");
    const headers: Record<string, string> = { authorization: `Bearer ${tok.access_token}`, "developer-token": c.developerToken, "content-type": "application/json" };
    if (c.loginCustomerId) headers["login-customer-id"] = c.loginCustomerId.replace(/\D/g, "");
    const query = `SELECT customer.currency_code, campaign.id, campaign.name, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value
      FROM campaign WHERE segments.date BETWEEN '${range.from}' AND '${range.to}'`;
    const res = await fetch(`https://googleads.googleapis.com/${env.GOOGLE_ADS_API_VERSION}/customers/${cid}/googleAds:searchStream`, { method: "POST", headers, body: JSON.stringify({ query }), signal: AbortSignal.timeout(60000) });
    const data = await readJson(res);
    if (!res.ok) throw new Error(`Google Ads: ${(Array.isArray(data) ? data[0] : data)?.error?.message || res.status}`);
    const rows: AdRow[] = [];
    for (const batch of Array.isArray(data) ? data : [data]) {
      for (const r of batch.results ?? []) {
        const currency = String(r.customer?.currencyCode || "USD");
        rows.push({
          accountId: cid,
          campaignId: String(r.campaign.id),
          campaignName: String(r.campaign.name),
          date: String(r.segments.date),
          // cost_micros is millionths of the currency unit.
          spendMinor: fromMajor(num(r.metrics.costMicros) / 1_000_000, currency),
          currency,
          impressions: num(r.metrics.impressions),
          clicks: num(r.metrics.clicks),
          conversions: Math.round(num(r.metrics.conversions)),
          conversionValueMinor: fromMajor(num(r.metrics.conversionsValue), currency),
        });
      }
    }
    return rows;
  },
};

/** Sample numbers for ADS_MODE=mock: steady, believable, the same every time for the same day. */
export function mockAdRows(platform: string, currency: string, range: { from: string; to: string }): AdRow[] {
  const campaigns: Record<string, [string, number][]> = {
    meta: [["Power bank, retargeting", 1.0], ["Earbuds Pro launch", 1.6], ["Page likes, Dhaka", 0.5]],
    tiktok: [["Unboxing videos", 1.1], ["Smart watch teaser", 0.7]],
    google: [["Search: power bank price", 0.9], ["Shopping, all products", 1.2]],
  };
  const list = campaigns[platform] ?? [["Campaign", 1]];
  // The sample amounts are in taka; shrink them for dollars, euros and other "large" currencies.
  const scale = ["BDT", "INR", "PKR", "JPY", "LKR", "NPR"].includes(currency) ? 1 : 0.012;
  const rows: AdRow[] = [];
  const seed = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  for (let d = new Date(`${range.from}T00:00:00Z`); d <= new Date(`${range.to}T00:00:00Z`); d = new Date(d.getTime() + 86400_000)) {
    const date = d.toISOString().slice(0, 10);
    list.forEach(([name, weight], i) => {
      const r = (seed(`${platform}${i}${date}`) % 1000) / 1000;
      // Roughly Bangladeshi Facebook numbers: CPM about ৳100, CTR 1 to 2%, 1 to 2% of clicks buy.
      const spendMajor = (90 + r * 160) * weight * scale;
      const impressions = Math.round((spendMajor / scale) * (8 + r * 6));
      const clicks = Math.round(impressions * (0.012 + r * 0.01));
      const conversions = Math.floor(clicks * (0.01 + r * 0.012) + r);
      rows.push({
        accountId: `demo-${platform}`,
        campaignId: `${platform}-${i + 1}`,
        campaignName: name,
        date,
        spendMinor: fromMajor(spendMajor, currency),
        currency,
        impressions,
        clicks,
        conversions,
        conversionValueMinor: fromMajor(conversions * (1700 + r * 900) * scale, currency),
      });
    });
  }
  return rows;
}
