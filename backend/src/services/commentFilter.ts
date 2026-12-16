import { z } from "zod";
import { prisma } from "../lib/prisma.ts";

/**
 * Comment filter: fast, rule-based checks that run on every comment before automation rules and the AI.
 * It hides what should never stay public (phone numbers, links, bad words, competitors, spam), sends complaints
 * to a person, and labels what is left (order, price, delivery, stock question) so the reply can match.
 * Bangla, Banglish and English are matched after normalising: Bangla digits, repeated letters, punctuation.
 */
export const FilterZ = z.object({
  hidePhones: z.boolean().default(true),
  phoneToLead: z.boolean().default(true),
  phoneDm: z.string().max(500).default("ধন্যবাদ {name}! আপনার নম্বরটা পেয়েছি, এখনই ইনবক্সে যোগাযোগ করছি। নিরাপত্তার জন্য কমেন্টটা লুকিয়ে রাখা হলো।"),
  hideLinks: z.boolean().default(true),
  hideProfanity: z.boolean().default(true),
  hideSpam: z.boolean().default(true),
  hideCompetitors: z.boolean().default(true),
  competitors: z.array(z.string().trim().min(2).max(60)).max(100).default([]),
  blockWords: z.array(z.string().trim().min(2).max(60)).max(200).default([]),
  allowWords: z.array(z.string().trim().min(2).max(60)).max(200).default([]),
  complaintsToReview: z.boolean().default(true),
  skipTagOnly: z.boolean().default(true),
});
export type FilterSettings = z.infer<typeof FilterZ>;

export type FilterAction = "hide" | "review" | "skip" | "pass";
export interface FilterResult {
  action: FilterAction;
  category: string;
  /** Why it was hidden, sent to review or skipped. Null when the comment goes on to rules and the AI. */
  reason: string | null;
  phone?: string;
  matched?: string;
  /** Every signal found, for the test box. */
  signals: string[];
}

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
/** Lowercase, Bangla digits to 0-9, Latin letters repeated 3+ times squeezed ("daaaam" → "dam"), punctuation to spaces. */
export function normalize(text: string) {
  return ` ${text
    .toLowerCase()
    .replace(/[০-৯]/g, (c) => String(BN_DIGITS.indexOf(c)))
    .replace(/([a-z])\1{2,}/g, "$1")
    .replace(/[^\p{L}\p{N}\p{M}@#]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
}
const has = (norm: string, words: readonly string[]) => words.find((w) => {
  const n = normalize(w).trim();
  if (!n) return false;
  // Short Latin words must match whole; Bangla and longer words can match inside a word.
  return /^[a-z0-9 ]{1,4}$/.test(n) ? norm.includes(` ${n} `) : norm.includes(n);
});

// Bangladesh mobile numbers (01XXXXXXXXX, +8801..., with spaces or dashes), and any other long digit run.
const PHONE_BD = /(?:\+?\s*8\s*8\s*)?0\s*1\s*[3-9](?:[\s-]*\d){8}/;
const LONG_DIGITS = /(?:\d[\s-]?){10,14}\d/;
const LINK = /(https?:\/\/|www\.|\bwa\.me\b|\bbit\.ly\b|\bt\.me\b|\b[a-z0-9-]{2,}\.(com|net|org|xyz|shop|store|online|site|bd|link|ly|me|info|top|io)\b)/i;
const TAG_ONLY = /^\s*(@[\p{L}\p{N}._]+\s*)+$/u;
const EMOJI = /\p{Extended_Pictographic}/gu;

// Kept short and common on purpose; add the shop's own words in the block list.
const PROFANITY = ["fuck", "fucking", "shit", "bitch", "bastard", "asshole", "motherfucker", "magi", "khanki", "chudi", "choda", "chodna", "chudir", "baal", "bal er", "harami", "haramjada", "shuorer", "shuyor", "kuttar bacha", "fokinni", "মাগি", "খানকি", "চুদ", "চোদ", "বাল", "হারামি", "হারামজাদা", "শুয়োর", "কুত্তার বাচ্চা", "ফকিন্নি"];
const SPAM = ["inbox me", "check my page", "visit my page", "follow my page", "follow me", "like my page", "earn money", "earn daily", "online income", "income daily", "work from home", "investment", "crypto", "forex", "bitcoin", "loan", "free followers", "promote your page", "dm for promotion", "ঘরে বসে আয়", "অনলাইন ইনকাম", "আমার পেজে", "পেজটি ফলো", "ফ্রি তে", "ইনকাম করুন", "ghore bose income", "amar page e", "page ta follow"];
const COMPLAINT = ["fake", "fraud", "scam", "cheater", "batpar", "batpaar", "baje product", "baje", "kharap", "khrap", "faltu", "nosto", "broken", "damage", "refund", "taka ferot", "dhoka", "প্রতারক", "প্রতারণা", "বাটপার", "ফেক", "বাজে", "খারাপ", "ফালতু", "নষ্ট", "ভাঙা", "টাকা ফেরত", "ধোকা", "রিফান্ড"];
const ORDER = ["order", "order korbo", "order dibo", "nibo", "nebo", "neb", "kinbo", "lagbe", "confirm", "pathan", "pathiye", "booking", "অর্ডার", "নিব", "নেব", "কিনব", "লাগবে", "কনফার্ম", "পাঠান", "পাঠিয়ে"];
const PRICE = ["price", "dam", "daam", "koto", "rate", "pp", "price koto", "dam koto", "taka koto", "কত", "দাম", "প্রাইস", "রেট", "কত টাকা"];
const DELIVERY = ["delivery", "courier", "kobe pabo", "koy din", "charge", "home delivery", "cod", "ডেলিভারি", "কুরিয়ার", "কবে পাব", "কয় দিন", "চার্জ", "ক্যাশ অন"];
const STOCK = ["ache", "available", "stock", "pawa jabe", "paoa jabe", "size ache", "color ache", "আছে", "পাওয়া যাবে", "স্টক", "সাইজ", "কালার"];
const PRAISE = ["thanks", "thank you", "valo", "bhalo", "nice", "awesome", "great", "love", "best", "sundor", "osadharon", "ধন্যবাদ", "ভালো", "সুন্দর", "অসাধারণ", "দারুণ", "চমৎকার"];

/** Read the workspace's filter settings, filled with defaults. */
export async function filterSettings(workspaceId: string): Promise<FilterSettings> {
  const s = await prisma.aiSettings.findUnique({ where: { workspaceId }, select: { commentFilters: true, autoHideSpam: true } });
  const cfg = FilterZ.parse((s?.commentFilters as object) ?? {});
  return s && !s.autoHideSpam ? { ...cfg, hideSpam: false } : cfg;
}

export function classifyComment(text: string, cfg: FilterSettings): FilterResult {
  const raw = text.trim();
  const norm = normalize(raw);
  const digits = raw.replace(/[০-৯]/g, (c) => String(BN_DIGITS.indexOf(c)));
  const signals: string[] = [];
  const phoneMatch = digits.match(PHONE_BD) ?? digits.match(LONG_DIGITS);
  const phone = phoneMatch ? phoneMatch[0].replace(/\D/g, "").replace(/^880?/, "0") : undefined;
  if (phone) signals.push("phone number");
  const link = raw.match(LINK)?.[0];
  if (link) signals.push("link");
  const bad = has(norm, PROFANITY);
  if (bad) signals.push("bad word");
  const block = has(norm, cfg.blockWords);
  if (block) signals.push("blocked word");
  const rival = has(norm, cfg.competitors);
  if (rival) signals.push("competitor");
  const emojiOnly = !!raw.match(EMOJI) && !/[\p{L}\p{N}]/u.test(raw.replace(EMOJI, ""));
  const spam = has(norm, SPAM) ?? (/([\p{L}\p{N}])\1{9,}/u.test(raw) ? "repeated characters" : undefined);
  if (spam) signals.push("spam");
  const tagOnly = TAG_ONLY.test(raw);
  if (tagOnly) signals.push("only tags friends");
  if (emojiOnly) signals.push("only emoji");
  const complaint = has(norm, COMPLAINT);
  if (complaint) signals.push("complaint");
  const order = has(norm, ORDER), price = has(norm, PRICE), delivery = has(norm, DELIVERY), stock = has(norm, STOCK), praise = has(norm, PRAISE);
  [[order, "order intent"], [price, "price question"], [delivery, "delivery question"], [stock, "stock question"], [praise, "praise"]].forEach(([m, l]) => m && signals.push(l as string));

  // "Delivery charge koto?" is about delivery, so delivery is checked before price.
  const intent = order ? "Order intent" : delivery ? "Delivery question" : price ? "Price question" : stock ? "Stock question" : praise ? "Praise" : "Other";
  const allowed = has(norm, cfg.allowWords);
  const out = (action: FilterAction, category: string, reason: string | null, matched?: string): FilterResult => ({ action, category, reason, phone, matched, signals });

  if (!allowed) {
    if (block) return out("hide", "Blocked word", "Has a word from your block list", block);
    if (bad && cfg.hideProfanity) return out("hide", "Bad language", "Bad language", bad);
    if (phone && cfg.hidePhones) return out("hide", "Phone number", "Shared a phone number in public", phone);
    if (link && cfg.hideLinks) return out("hide", "Link", "Posted a link", link);
    if (spam && cfg.hideSpam) return out("hide", "Spam", "Looks like spam", spam);
    if (rival && cfg.hideCompetitors) return out("hide", "Competitor", "Mentions a competitor", rival);
  }
  if (complaint && cfg.complaintsToReview) return out("review", "Complaint", "Complaint: a person should answer", complaint);
  if (tagOnly && cfg.skipTagOnly) return out("skip", "Tagged friends", "Only tags friends: no reply needed");
  if (emojiOnly && cfg.skipTagOnly) return out("skip", "Reaction", "Only emoji: no reply needed");
  // Phone number allowed to stay public: still a lead, and still answered.
  return out("pass", phone ? "Shared phone number" : intent, null);
}
