/** Numbers, money and dates. Money comes from the API as whole paisa (1/100 of the shop's currency). */

const SYMBOLS: Record<string, string> = { BDT: "৳", INR: "₹", USD: "$", EUR: "€", GBP: "£", PKR: "₨", NPR: "रू", LKR: "Rs", AED: "AED ", SAR: "SAR ", MYR: "RM", SGD: "S$", AUD: "A$", CAD: "C$", NGN: "₦", KES: "KSh ", BRL: "R$", IDR: "Rp", PHP: "₱", THB: "฿", VND: "₫", TRY: "₺", ZAR: "R" };
/** Countries that group digits as 12,34,567. */
const LAKH = new Set(["BDT", "INR", "PKR", "NPR", "LKR"]);

let currency = "BDT";
/** Called once when the shop loads, before any amount is drawn. */
export const setCurrency = (code: string | null | undefined) => {
  if (code) currency = code.toUpperCase();
};
export const currencySymbol = () => SYMBOLS[currency] ?? `${currency} `;
const locale = () => (LAKH.has(currency) ? "en-IN" : "en-US");

/** 145000 -> "1,450"; 145050 -> "1,450.50". */
export function amount(paisa: number | null | undefined) {
  const v = Math.round(paisa ?? 0) / 100 || 0; // never "-0"
  const digits = Number.isInteger(v) ? 0 : 2;
  return v.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
/** 145000 -> "৳1,450". */
export function money(paisa: number | null | undefined) {
  const v = paisa ?? 0;
  return v < 0 ? `−${currencySymbol()}${amount(-v)}` : `${currencySymbol()}${amount(v)}`;
}
/** An amount in another currency than the shop's, such as an ad account billed in dollars. */
export function moneyIn(minor: number | null | undefined, code: string) {
  if (code.toUpperCase() === currency) return money(minor);
  return `${SYMBOLS[code.toUpperCase()] ?? `${code} `}${(Math.round(minor ?? 0) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}
/** A short amount for tight spots: ৳1.2 lakh, $12K. */
export function moneyShort(paisa: number): string {
  if (paisa < 0) return `−${moneyShort(-paisa)}`;
  const v = Math.round(paisa) / 100;
  if (LAKH.has(currency) && Math.abs(v) >= 100_000) return `${currencySymbol()}${(v / 100_000).toFixed(1).replace(/\.0$/, "")} lakh`;
  if (Math.abs(v) >= 10_000) return `${currencySymbol()}${(v / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return money(paisa);
}
export const toPaisa = (taka: string | number) => Math.round(Number(taka) * 100);
/** For the value of a form field: 145000 -> "1450". */
export const toTaka = (paisa: number | null | undefined) => (paisa == null ? "" : String(Math.round(paisa) / 100));

export const num = (n: number | string | null | undefined) => Number(n ?? 0).toLocaleString(locale());
export const pct = (n: number | null | undefined, digits = 0) => (n == null ? "–" : `${n.toFixed(digits)}%`);

type When = string | number | Date;
const d = (v: When) => new Date(v);
export const time = (v: When) => d(v).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const day = (v: When | null | undefined) => (v ? d(v).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
export const dayYear = (v: When | null | undefined) => (v ? d(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
export const stamp = (v: When | null | undefined) => (v ? d(v).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

/** Today, Yesterday, Monday, 4 Dec. */
export function dayName(v: When) {
  const x = d(v);
  const diff = Math.round((new Date(new Date().toDateString()).getTime() - new Date(x.toDateString()).getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return x.toLocaleDateString("en-GB", { weekday: "long" });
  return day(x);
}
/** Short time for lists: 14:05, Yesterday, Mon, 4 Dec. */
export function shortTime(v: When) {
  const n = dayName(v);
  if (n === "Today") return time(v);
  return n !== "Yesterday" && n.endsWith("day") ? n.slice(0, 3) : n;
}
export const when = (v: When) => (dayName(v) === "Today" ? `Today, ${time(v)}` : dayName(v));
export function ago(v: When) {
  const s = (Date.now() - d(v).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return day(v);
}
/** 2026-12-19, in the viewer's own time zone. */
export const isoDay = (v: When) => {
  const x = d(v);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
/** The value a datetime-local input wants. */
export const localDateTime = (v: When) => `${isoDay(v)}T${time(v)}`;
/** 75 -> "1:15". */
export const duration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => [...w][0]).slice(0, 2).join("").toUpperCase();
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase().replace(/_/g, " ");
/** Open WhatsApp with a number. Local Bangladeshi numbers get the country code. */
export const waLink = (phone: string, text?: string) => `https://wa.me/${phone.replace(/\D/g, "").replace(/^0/, "880")}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
