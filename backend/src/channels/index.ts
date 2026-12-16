import type { Channel } from "../generated/prisma/client.ts";
import type { ChannelType } from "../generated/prisma/enums.ts";
import type { ChannelAdapter, OutboundPost, SendResult } from "./types.ts";
import { telegram } from "./telegram.ts";
import { messenger, instagram, whatsapp } from "./meta.ts";
import { tiktok, youtube } from "./social.ts";
import { x, threads, linkedin, pinterest, reddit, bluesky, mastodon, tumblr, googleBusiness, discord } from "./publishers.ts";
import { PLATFORM, PLATFORMS, type PostRule } from "./platforms.ts";
import { measure, textFor } from "./postText.ts";
import { env } from "../config/env.ts";
import { randomToken } from "../lib/crypto.ts";

/** Website chat has no external API: replies reach the visitor through the widget socket and polling. */
const web: ChannelAdapter = {
  async sendMessage() {
    return { externalId: `web_${randomToken(8)}` };
  },
};

const adapters: Record<ChannelType, ChannelAdapter> = {
  MESSENGER: messenger,
  INSTAGRAM: instagram,
  WHATSAPP: whatsapp,
  TELEGRAM: telegram,
  WEB: web,
  TIKTOK: tiktok,
  YOUTUBE: youtube,
  X: x,
  THREADS: threads,
  LINKEDIN: linkedin,
  PINTEREST: pinterest,
  REDDIT: reddit,
  BLUESKY: bluesky,
  MASTODON: mastodon,
  TUMBLR: tumblr,
  GOOGLE_BUSINESS: googleBusiness,
  DISCORD: discord,
};

/** Platforms that can post, what each needs, and what each can do (from the platform registry). */
export const POST_RULES = Object.fromEntries(PLATFORMS.filter((p) => p.post).map((p) => [p.type, p.post!])) as Partial<Record<ChannelType, PostRule>>;

type Checked = Pick<OutboundPost, "format" | "mediaUrls" | "videoUrl"> & Partial<Pick<OutboundPost, "caption" | "link" | "mentions" | "collaborators">>;
/**
 * Why this post cannot go to this platform, or null if it can. With a caption it also checks the length the way the
 * platform counts it; with the channel's settings it checks what the channel still needs (a board, a subreddit).
 */
export function postProblem(type: ChannelType, post: Checked, settings?: Record<string, unknown> | null): string | null {
  const rule = POST_RULES[type];
  const label = PLATFORM[type]?.label ?? type;
  if (!rule) return "This channel cannot publish posts";
  const format = post.format ?? "post";
  const pics = post.mediaUrls.length, video = !!post.videoUrl;
  if (!rule.formats.includes(format)) return `${label} cannot post a ${format} from here`;
  if (format === "reel" && !video) return "A reel needs a video link";
  if (format === "story" && !pics && !(type === "INSTAGRAM" && video)) return `A ${label} story needs a picture`;
  if (rule.needs === "video" && !video) return `${label} needs a video link`;
  if (rule.needs === "image" && !pics) return `${label} needs a picture`;
  if (rule.needs === "media" && !pics && !(video && rule.video)) return `${label} needs ${rule.video ? "a picture or a video" : "a picture"}`;
  if (post.caption !== undefined) {
    const full = { caption: post.caption, mediaUrls: post.mediaUrls, videoUrl: post.videoUrl, link: post.link, mentions: post.mentions, collaborators: post.collaborators, format };
    const limit = pics && rule.maxCharsWithMedia ? rule.maxCharsWithMedia : rule.maxChars;
    const n = measure(type, textFor(type, full, rule.video));
    if (n > limit) return `${label} allows ${limit.toLocaleString("en-US")} characters and this is ${n.toLocaleString("en-US")}: write a shorter caption for it with “Change the caption for each page”`;
  }
  if (settings !== undefined) for (const req of rule.requires ?? []) if (!settings?.[req.setting]) return req.message;
  return null;
}

/** When CHANNELS_LIVE=false, outbound calls are logged instead of sent, so local work never messages real people. */
function dryRun(type: ChannelType): ChannelAdapter {
  const fake = async (): Promise<SendResult> => ({ externalId: `dry_${randomToken(8)}` });
  return {
    sendMessage: async (_c, threadId, text) => {
      console.log(`[dry-run ${type}] to ${threadId}: ${text}`);
      return fake();
    },
    replyToComment: async (_c, id, text) => {
      console.log(`[dry-run ${type}] comment ${id} reply: ${text}`);
      return fake();
    },
    privateReply: async (_c, id, text) => {
      console.log(`[dry-run ${type}] private reply to comment ${id}: ${text}`);
      return fake();
    },
    hideComment: async (_c, id, hidden) => console.log(`[dry-run ${type}] comment ${id} hidden=${hidden}`),
    deleteComment: async (_c, id) => console.log(`[dry-run ${type}] comment ${id} deleted`),
    publishPost: async (c, post) => {
      const problem = postProblem(type, post, (c.settings as Record<string, unknown>) ?? {});
      if (problem) throw new Error(problem);
      const extra = [post.format && post.format !== "post" ? post.format : "", post.videoUrl ? "video" : `${post.mediaUrls.length} pictures`, post.collaborators?.length ? `collab ${post.collaborators.join(", ")}` : "", post.mentions?.length ? `tags ${post.mentions.join(", ")}` : ""].filter(Boolean).join(", ");
      console.log(`[dry-run ${type}] post on ${c.name}: ${post.caption.slice(0, 80)} (${extra})`);
      return { externalId: `dry_post_${randomToken(8)}` };
    },
    commentOnPost: async (_c, id, text) => {
      console.log(`[dry-run ${type}] first comment on ${id}: ${text}`);
      return fake();
    },
  };
}

export function adapterFor(channel: Pick<Channel, "type">): ChannelAdapter {
  if (channel.type === "WEB") return web;
  return env.CHANNELS_LIVE ? adapters[channel.type] : dryRun(channel.type);
}
