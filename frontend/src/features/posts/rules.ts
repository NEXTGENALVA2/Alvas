import { localDateTime, num } from "@/lib/format";
import type { PostFormat } from "@/lib/types";

/** A page or account, with what it can take in a post. */
export interface PostChannel {
  id: string;
  type: string;
  name: string;
  place: string;
  platform: string;
  group: string;
  canPost: boolean;
  status: string;
  formats: PostFormat[];
  collab: boolean;
  firstComment: boolean;
  maxChars: number | null;
  maxCharsWithMedia: number | null;
  maxImages: number;
  video: boolean;
  needs: "media" | "image" | "video" | null;
  note: string | null;
}
export type PostStatus = "DRAFT" | "SCHEDULED" | "PUBLISHING" | "PUBLISHED" | "PARTIAL" | "FAILED";
export interface PlannedPost {
  id: string;
  caption: string;
  mediaUrls: string[];
  link: string | null;
  channelIds: string[];
  productId: string | null;
  format: PostFormat;
  videoUrl: string | null;
  perChannel: Record<string, { caption?: string }>;
  collaborators: string[];
  mentions: string[];
  firstComment: string | null;
  status: PostStatus;
  scheduledAt: string | null;
  publishedAt: string | null;
  results: { channelId: string; ok: boolean; url?: string; error?: string }[];
  updatedAt: string;
}
export interface BestTimes {
  sample: number;
  /** Messages and comments by weekday (Sunday first) and hour. */
  grid: number[][];
  best: { day: number; hour: number; label: string }[];
  fromHistory: boolean;
}

export const POST_STATUS: Record<PostStatus, readonly [label: string, tone: "line" | "quiet" | "ok" | "warn"]> = {
  DRAFT: ["Draft", "quiet"],
  SCHEDULED: ["Scheduled", "line"],
  PUBLISHING: ["Publishing", "line"],
  PUBLISHED: ["Published", "ok"],
  PARTIAL: ["Partly published", "warn"],
  FAILED: ["Failed", "warn"],
};
export const firstLine = (text: string | null | undefined) => (text ?? "").split("\n").find((l) => l.trim())?.slice(0, 70) ?? "Post";
export const isOut = (s: PostStatus) => s === "PUBLISHED" || s === "PUBLISHING";

/** What the composer holds while someone writes. */
export interface Draft {
  caption: string;
  mediaUrls: string[];
  link: string;
  channelIds: string[];
  productId: string;
  format: PostFormat;
  videoUrl: string;
  /** Each page has its own caption. */
  custom: boolean;
  perChannel: Record<string, string>;
  collaborators: string;
  mentions: string;
  firstComment: string;
  action: "now" | "schedule" | "draft";
  scheduledAt: string;
}

const HOUR = 3_600_000;
/** The next full hour, for the date box. */
const soon = () => localDateTime(Math.ceil((Date.now() + HOUR / 2) / HOUR) * HOUR);

export function emptyDraft(channels: PostChannel[], best: BestTimes | undefined, day: string): Draft {
  const at = day && new Date(`${day}T${String(best?.best[0]?.hour ?? 20).padStart(2, "0")}:00`);
  return {
    caption: "",
    mediaUrls: [],
    link: "",
    channelIds: channels.filter((c) => c.canPost && (c.type === "MESSENGER" || c.type === "INSTAGRAM")).slice(0, 4).map((c) => c.id),
    productId: "",
    format: "post",
    videoUrl: "",
    custom: false,
    perChannel: {},
    collaborators: "",
    mentions: "",
    firstComment: "",
    action: day ? "schedule" : "now",
    scheduledAt: at && at.getTime() > Date.now() ? localDateTime(at) : soon(),
  };
}

export function draftOf(p: PlannedPost): Draft {
  const own = Object.fromEntries(Object.entries(p.perChannel).map(([id, v]) => [id, v.caption ?? ""]));
  return {
    caption: p.caption,
    mediaUrls: p.mediaUrls,
    link: p.link ?? "",
    channelIds: p.channelIds,
    productId: p.productId ?? "",
    format: p.format,
    videoUrl: p.videoUrl ?? "",
    custom: Object.values(own).some(Boolean),
    perChannel: own,
    collaborators: p.collaborators.join(", "),
    mentions: p.mentions.join(", "),
    firstComment: p.firstComment ?? "",
    action: p.status === "SCHEDULED" ? "schedule" : "draft",
    scheduledAt: p.scheduledAt ? localDateTime(p.scheduledAt) : soon(),
  };
}

const list = (text: string, max: number) =>
  text
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, max);
export const collaboratorsOf = (d: Draft) => list(d.collaborators, 3);
export const mentionsOf = (d: Draft) => list(d.mentions, 20);

export function bodyOf(d: Draft) {
  const own = d.custom ? d.channelIds.filter((id) => d.perChannel[id]?.trim()).map((id) => [id, { caption: d.perChannel[id].trim() }]) : [];
  return {
    caption: d.caption.trim(),
    mediaUrls: d.mediaUrls,
    link: d.link.trim() || null,
    channelIds: d.channelIds,
    productId: d.productId || null,
    action: d.action,
    scheduledAt: d.action === "schedule" && d.scheduledAt ? new Date(d.scheduledAt).toISOString() : null,
    format: d.format,
    videoUrl: d.videoUrl.trim() || null,
    perChannel: Object.fromEntries(own),
    collaborators: collaboratorsOf(d),
    mentions: mentionsOf(d),
    firstComment: d.firstComment.trim() || null,
  };
}

/** The next time a "Fri 21:00" suggestion comes round. */
export function nextSlot(slot: { day: number; hour: number }) {
  const now = new Date();
  const at = new Date(now);
  at.setHours(slot.hour, 0, 0, 0);
  let days = (slot.day - now.getDay() + 7) % 7;
  if (days === 0 && at <= now) days = 7;
  at.setDate(at.getDate() + days);
  return localDateTime(at);
}

/* The text each platform gets and how it counts it, the same way the server does (backend/src/channels/postText.ts). */
const URLS = /https?:\/\/\S+/g;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const ADDS_LINKS = new Set(["X", "THREADS", "MASTODON", "BLUESKY", "DISCORD"]);

function textFor(c: PostChannel, d: Draft) {
  let text = ((d.custom && d.perChannel[c.id]?.trim()) || d.caption).trim();
  if (c.type === "PINTEREST" || c.type === "REDDIT") {
    // The first line becomes the title.
    const lines = text.split(/\r?\n/);
    const body = lines.slice(lines.findIndex((l) => l.trim()) + 1).join("\n").trim();
    text = c.type === "PINTEREST" ? body || text : body;
  }
  const tags = [...new Set([...mentionsOf(d), ...collaboratorsOf(d)].map((m) => m.replace(/^@/, "")).filter(Boolean))];
  if (tags.length) text += `\n\n${tags.map((m) => `@${m}`).join(" ")}`;
  const link = d.link.trim();
  const video = d.videoUrl.trim();
  if (ADDS_LINKS.has(c.type) && link && !text.includes(link)) text += `\n${link}`;
  if (((ADDS_LINKS.has(c.type) && !c.video) || c.type === "GOOGLE_BUSINESS") && video && !text.includes(video)) text += `\n${video}`;
  return text;
}
function measure(type: string, text: string) {
  if (type === "X" || type === "MASTODON") return [...text.replace(URLS, "x".repeat(23))].length;
  if (type === "BLUESKY") return [...graphemes.segment(text)].length;
  return [...text].length;
}

/** Characters used and allowed on one page. */
export function lengthOn(c: PostChannel, d: Draft) {
  const limit = (d.mediaUrls.length && c.maxCharsWithMedia) || c.maxChars;
  return limit ? { used: measure(c.type, textFor(c, d)), limit } : null;
}

/** Why this page will not take the post, checked before the server does. */
export function postProblem(c: PostChannel, d: Draft): string | null {
  const pictures = d.mediaUrls.length;
  const video = Boolean(d.videoUrl.trim());
  const label = c.platform;
  if (!c.formats.includes(d.format)) return `${label} cannot post a ${d.format} from here`;
  if (d.format === "reel" && !video) return "A reel needs a video link";
  if (d.format === "story" && !pictures && !(c.type === "INSTAGRAM" && video)) return `A ${label} story needs a picture`;
  if (c.needs === "video" && !video) return `${label} needs a video link`;
  if (c.needs === "image" && !pictures) return `${label} needs a picture`;
  if (c.needs === "media" && !pictures && !(video && c.video)) return `${label} needs ${c.video ? "a picture or a video" : "a picture"}`;
  const length = lengthOn(c, d);
  if (length && length.used > length.limit) return `${label} allows ${num(length.limit)} characters and this is ${num(length.used)}: write a shorter caption for it`;
  return null;
}

/** Pictures past the limit are left out, which is worth knowing but not a reason to stop. */
export const droppedPictures = (c: PostChannel, d: Draft) => (c.maxImages && d.mediaUrls.length > c.maxImages ? `${c.platform} takes ${c.maxImages === 1 ? "one picture" : `up to ${c.maxImages} pictures`}; the first ${c.maxImages === 1 ? "one" : c.maxImages} will be used` : null);
