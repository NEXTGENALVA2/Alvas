import type { ReplyContext } from "./types.ts";
import { fromBanglaDigits } from "../lib/money.ts";

/** Every taka amount in a reply must come from the catalog, delivery zones, or simple totals of them. */
export function findUnknownAmounts(reply: string, ctx: Pick<ReplyContext, "catalog" | "zones" | "recentOrders">): number[] {
  const text = fromBanglaDigits(reply);
  const amounts = new Set<number>();
  for (const m of text.matchAll(/৳\s*([\d,]+(?:\.\d+)?)|([\d,]+(?:\.\d+)?)\s*(?:taka|tk|টাকা)/gi)) {
    const n = Number((m[1] ?? m[2]).replace(/,/g, ""));
    if (!Number.isNaN(n)) amounts.add(Math.round(n * 100));
  }
  if (!amounts.size) return [];

  const prices = ctx.catalog.flatMap((p) => [p.pricePaisa, ...p.variants.map((v) => v.pricePaisa ?? p.pricePaisa)]);
  const charges = [0, ...ctx.zones.map((z) => z.chargePaisa)];
  const allowed = new Set<number>([...charges, ...ctx.recentOrders.map((o) => o.totalPaisa)]);
  for (const p of prices) for (let q = 1; q <= 20; q++) for (const c of charges) allowed.add(p * q + c);
  // Two different products in one order, plus delivery.
  for (const a of prices) for (const b of prices) for (const c of charges) allowed.add(a + b + c);

  return [...amounts].filter((a) => !allowed.has(a)).map((a) => a / 100);
}

export function containsAvoidedWord(reply: string, words: string[]): string | null {
  const r = reply.toLowerCase();
  return words.find((w) => w && r.includes(w.toLowerCase())) ?? null;
}
