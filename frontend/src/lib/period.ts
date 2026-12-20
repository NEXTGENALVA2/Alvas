import { isoDay } from "./format";

/** Months as "2026-12" and date ranges for reports. */

export const thisMonth = () => isoDay(Date.now()).slice(0, 7);
export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}
export const monthName = (month: string, style: "long" | "short" = "long") => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: style, year: "numeric", timeZone: "UTC" });
export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

const DAY = 86_400_000;
export const RANGES = [
  ["month", "This month"],
  ["last-month", "Last month"],
  ["7d", "Last 7 days"],
  ["30d", "Last 30 days"],
  ["90d", "Last 90 days"],
  ["custom", "Pick dates"],
] as const;
export type RangeKey = (typeof RANGES)[number][0];

/** First and last day of a named range, both included. */
export function rangeDays(key: RangeKey): { from: string; to: string } {
  const now = Date.now();
  const to = isoDay(now);
  if (key === "last-month") {
    const month = shiftMonth(thisMonth(), -1);
    const [y, m] = month.split("-").map(Number);
    return { from: `${month}-01`, to: isoDay(new Date(y, m, 0)) };
  }
  if (key === "month" || key === "custom") return { from: `${to.slice(0, 7)}-01`, to };
  return { from: isoDay(now - (parseInt(key, 10) - 1) * DAY), to };
}

/** "2026-12-14" -> a local date at midday, so no time zone moves it to another day. */
export const dayDate = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`);
export const longDay = (iso: string) => dayDate(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
