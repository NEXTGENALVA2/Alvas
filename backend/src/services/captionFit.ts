/**
 * Captions that fit every platform.
 * Facebook takes 63,206 characters, Instagram 2,200, Threads and Pinterest 500, Bluesky 300 and X 280 (free accounts).
 * The AI writes a version for each short platform in its own style; whatever still does not fit is shortened here,
 * at a sentence or a line, never in the middle of a word, so a post never fails for being too long.
 */
import type { ChannelType } from "../generated/prisma/enums.ts";
import { POST_RULES } from "../channels/index.ts";
import { measure, textFor } from "../channels/postText.ts";
import type { OutboundPost } from "../channels/types.ts";

/** How people write on each platform; the AI follows this for its version. */
export const STYLE: Partial<Record<ChannelType, string>> = {
  X: "One or two punchy lines, the price if given, one call to action, at most 2 hashtags. No long lists.",
  BLUESKY: "One or two friendly lines and the call to action. Hashtags are rare here: at most 1.",
  THREADS: "Conversational, a hook and 2 to 3 short lines. At most 1 hashtag.",
  MASTODON: "Plain and friendly, 2 to 3 lines, hashtags in CamelCase at the end (2 to 3).",
  PINTEREST: "First line is the Pin title (under 100 characters, with the product name and the main search words). Then 1 to 2 sentences describing the product with words people search for (material, colour, use, occasion). 2 to 3 hashtags at the end. No 'comment below' calls: Pinterest is search, not chat.",
  GOOGLE_BUSINESS: "Plain, informative update for people searching on Google Maps: what it is, the price, how to order or visit. No hashtags.",
  LINKEDIN: "Professional and clear, short paragraphs, 2 to 3 hashtags.",
  TELEGRAM: "Clear lines with the price and how to order. At most 2 hashtags.",
  DISCORD: "Short and friendly, no hashtags.",
  INSTAGRAM: "A hook first, short lines, emoji welcome, call to action ('DM us'), 5 to 10 relevant hashtags at the end.",
  TIKTOK: "A very short hook and call to action, 3 to 5 trending-style hashtags.",
  YOUTUBE: "First line is the video title (under 100 characters). Then a short description, the price and how to order, 3 hashtags.",
};

export const limitFor = (type: ChannelType, hasMedia: boolean) => {
  const rule = POST_RULES[type];
  if (!rule) return null;
  return hasMedia && rule.maxCharsWithMedia ? rule.maxCharsWithMedia : rule.maxChars;
};

/** Platforms short enough to deserve their own version, even when the main caption fits. */
export const wantsOwnVersion = (type: ChannelType) => (limitFor(type, false) ?? Infinity) <= 1500 || type === "PINTEREST" || type === "YOUTUBE";

const tidy = (s: string) => s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/**
 * The caption shortened until the whole post (with its link, tags and so on) fits on this platform.
 * Order: drop extra hashtags, then whole lines from the end, then sentences, and only then words, with "…".
 */
export function fitCaption(type: ChannelType, post: OutboundPost): string {
  const rule = POST_RULES[type];
  const limit = limitFor(type, post.mediaUrls.length > 0);
  if (!rule || !limit) return post.caption;
  const fits = (caption: string) => measure(type, textFor(type, { ...post, caption }, rule.video)) <= limit;
  let text = tidy(post.caption);
  if (fits(text)) return text;

  // 1. Hashtags, last first.
  while (!fits(text)) {
    const next = text.replace(/\s*#[\p{L}\p{N}_]+(?![\s\S]*#[\p{L}\p{N}_])/u, "");
    if (next === text) break;
    text = tidy(next);
  }
  // 2. Whole lines from the end, keeping at least the first one.
  let lines = text.split("\n");
  while (!fits(text) && lines.length > 1) {
    lines = lines.slice(0, -1);
    text = tidy(lines.join("\n"));
  }
  // 3. Sentences, then words.
  if (!fits(text)) {
    const sentences = text.match(/[^.!?।\n]+[.!?।]*\s*/gu) ?? [text];
    while (sentences.length > 1 && !fits(sentences.join("").trim())) sentences.pop();
    text = sentences.join("").trim();
  }
  if (!fits(text)) {
    const words = text.split(/(\s+)/);
    while (words.length > 1 && !fits(words.join("").trim() + "…")) words.pop();
    text = words.join("").trim() + "…";
  }
  // Too little room even for one word (long link on X): the first characters that fit.
  if (!fits(text)) {
    const chars = [...text];
    while (chars.length && !fits(chars.join("") + "…")) chars.pop();
    text = chars.join("") + "…";
  }
  return text;
}
