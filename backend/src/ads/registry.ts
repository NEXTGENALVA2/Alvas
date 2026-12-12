import { env } from "../config/env.ts";
import { makeRegistry } from "../integrations/common.ts";
import type { AdPlatform } from "./types.ts";
import { googleAds, metaAds, mockAdRows, tiktokAds } from "./providers.ts";

/** All ad platforms. Add one by implementing AdPlatform and listing it here. */
export const adPlatforms = makeRegistry<AdPlatform>("ad platform", [metaAds, tiktokAds, googleAds]);

/** With ADS_MODE=mock every platform returns sample numbers in the shop's currency. */
export function adRunner(key: string, shopCurrency: string): AdPlatform {
  const p = adPlatforms.get(key);
  return env.ADS_MODE === "mock" ? { ...p, fetchDaily: async (_c, range) => mockAdRows(p.key, shopCurrency, range) } : p;
}
