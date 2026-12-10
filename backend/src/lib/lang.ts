/** Rough language detection for Bangla, English and Banglish (Bangla written in Latin letters). */
const BANGLISH = /\b(assalamu|salam|alaikum|ache|achhe|koto|dam|dām|kobe|pabo|bhai|apu|nibo|niben|dile|diben|hobe|ki|kemon|koren|korben|thikana|taka|tk|delivery charge koto|jodi|ekta|duita|kintu|na|ji|hae|haan|accha|thik|pathan|pathiye)\b/i;

export function detectLang(text: string): "bn" | "en" | "bn-Latn" {
  if (/[ঀ-৿]/.test(text)) return "bn";
  if (BANGLISH.test(text)) return "bn-Latn";
  return "en";
}

export const isEmojiOnly = (text: string) => text.replace(/[\p{Extended_Pictographic}\p{Emoji_Component}\s]/gu, "").length === 0;

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
