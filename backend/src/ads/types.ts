import type { BaseProvider, Credentials } from "../integrations/common.ts";

/**
 * One ad platform (Meta, TikTok, Google). Reads spend and results per campaign per day.
 * Register new ones in registry.ts.
 */
export interface AdPlatform extends BaseProvider {
  /** One row per campaign per day between from and to (inclusive, YYYY-MM-DD in the ad account's time zone). */
  fetchDaily(creds: Credentials, range: { from: string; to: string }): Promise<AdRow[]>;
}

export interface AdRow {
  accountId: string;
  campaignId: string;
  campaignName: string;
  /** YYYY-MM-DD */
  date: string;
  /** Minor unit of the ad account's currency. */
  spendMinor: number;
  currency: string;
  impressions: number;
  clicks: number;
  /** Purchases / conversions the platform attributes to the campaign. */
  conversions: number;
  conversionValueMinor: number;
}

export type { Credentials };
