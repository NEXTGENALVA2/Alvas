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
