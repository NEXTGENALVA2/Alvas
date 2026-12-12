/** Money is stored in paisa. 1 taka = 100 paisa. */
export const toPaisa = (taka: number) => Math.round(taka * 100);
export const toTaka = (paisa: number) => paisa / 100;

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
export const toBanglaDigits = (s: string) => s.replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
export const fromBanglaDigits = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));

/** ৳2,450 or ৳২,৪৫০ */
export function formatTaka(paisa: number, lang: string = "en"): string {
  const taka = toTaka(paisa);
  const s = taka.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return "৳" + (lang === "bn" ? toBanglaDigits(s) : s);
}

const SYMBOLS: Record<string, string> = { BDT: "৳", USD: "$", EUR: "€", GBP: "£", INR: "₹", PKR: "Rs ", JPY: "¥", AED: "AED ", SAR: "SAR ", MYR: "RM ", SGD: "S$", AUD: "A$", CAD: "C$" };
const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XAF", "XOF"]);

/** Any currency, from its minor unit: formatMoney(245000, "BDT") = ৳2,450, formatMoney(1999, "USD") = $19.99 */
export function formatMoney(minor: number, currency: string): string {
  const c = currency.toUpperCase();
  if (c === "BDT") return formatTaka(minor);
  const d = ZERO_DECIMAL.has(c) ? 0 : 2;
  const s = (minor / 10 ** d).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  return (SYMBOLS[c] ?? `${c} `) + s;
}
