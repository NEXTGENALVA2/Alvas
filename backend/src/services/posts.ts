import { prisma } from "../lib/prisma.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { notify } from "../lib/notify.ts";
import { env } from "../config/env.ts";
import { POST_RULES, adapterFor, postProblem } from "../channels/index.ts";
import { PLATFORMS } from "../channels/platforms.ts";
import type { Channel, ScheduledPost } from "../generated/prisma/client.ts";
import { shapeFor, shapedUrl } from "./media.ts";
import { fitCaption } from "./captionFit.ts";

/** Channel types that can publish a post on their page / account / channel. */
export const POSTABLE = Object.keys(POST_RULES);
export const canPost = (c: Pick<Channel, "type" | "status">) => POSTABLE.includes(c.type) && c.status !== "DISCONNECTED";
export const PLACE: Record<string, string> = Object.fromEntries(PLATFORMS.map((p) => [p.type, p.type === "TELEGRAM" ? "Telegram channel" : p.account]));
export type PerChannel = Record<string, { caption?: string }>;

export interface PostResult {
  channelId: string;
  ok: boolean;
  /** The first comment went up under the post. */
  firstComment?: boolean;
  postId?: string;
  externalId?: string;
  url?: string;
  error?: string;
}

export const serializeScheduled = (p: ScheduledPost) => ({
  id: p.id,
  caption: p.caption,
  mediaUrls: p.mediaUrls,
  link: p.link,
  channelIds: p.channelIds,
  productId: p.productId,
  format: p.format,
  videoUrl: p.videoUrl,
  perChannel: (p.perChannel as PerChannel) ?? {},
  collaborators: p.collaborators,
  mentions: p.mentions,
  firstComment: p.firstComment,
  status: p.status,
  scheduledAt: p.scheduledAt,
  publishedAt: p.publishedAt,
  results: (p.results as unknown as PostResult[]) ?? [],
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

/** Rough engagement for posts published in dry-run, so the planner shows something believable locally. */
function demoEngagement(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const reach = 800 + (h % 4200);
  return { reach, likes: Math.round(reach * (0.03 + (h % 7) / 100)), shares: Math.round(reach * 0.004) + (h % 5) };
}

/**
 * Publish a planner post to each of its pages. Safe to call twice: only one call claims the post,
 * and a retry only sends to the pages that failed last time.
 */
export async function publishScheduledPost(id: string) {
  const claim = await prisma.scheduledPost.updateMany({ where: { id, status: { in: ["DRAFT", "SCHEDULED", "FAILED", "PARTIAL"] } }, data: { status: "PUBLISHING" } });
  if (!claim.count) return prisma.scheduledPost.findUnique({ where: { id } });
  const post = await prisma.scheduledPost.findUniqueOrThrow({ where: { id } });
  const before = ((post.results as unknown as PostResult[]) ?? []).filter((r) => r.ok);
  const channels = await prisma.channel.findMany({ where: { id: { in: post.channelIds }, workspaceId: post.workspaceId } });
  const results: PostResult[] = [...before];
  const title = post.caption.split(/\r?\n/).find((l) => l.trim())?.trim().slice(0, 80) || "Post";

  for (const channel of channels) {
    if (before.some((r) => r.channelId === channel.id)) continue;
    try {
      if (!canPost(channel)) throw new Error(`${PLACE[channel.type] ?? channel.type} cannot publish posts`);
      const adapter = adapterFor(channel);
      if (!adapter.publishPost) throw new Error(`${PLACE[channel.type] ?? channel.type} cannot publish posts`);
      const format = (["post", "reel", "story"].includes(post.format) ? post.format : "post") as "post" | "reel" | "story";
      const caption = ((post.perChannel as PerChannel)?.[channel.id]?.caption ?? "").trim() || post.caption;
      // Each platform gets the pictures in the shape it shows best (blurred fill, nothing cropped).
      const shape = shapeFor(channel.type, format);
      const mediaUrls = await Promise.all(post.mediaUrls.map((u) => shapedUrl(post.workspaceId, u, shape).catch(() => u)));
      const out = { caption, mediaUrls, link: post.link, format, videoUrl: post.videoUrl, collaborators: post.collaborators, mentions: post.mentions };
      // Last safety net: a caption too long for this platform is shortened at a sentence instead of failing.
      out.caption = fitCaption(channel.type, out);
      const problem = postProblem(channel.type, out, (channel.settings as Record<string, unknown>) ?? {});
      if (problem) throw new Error(problem);
      const res = await adapter.publishPost(channel, out);
      const engagement = env.CHANNELS_LIVE ? {} : demoEngagement(res.externalId);
      const row = await prisma.post.upsert({
        where: { channelId_externalId: { channelId: channel.id, externalId: res.externalId } },
        create: { workspaceId: post.workspaceId, channelId: channel.id, externalId: res.externalId, title, caption, mediaUrl: post.mediaUrls[0] ?? null, url: res.url ?? null, scheduledPostId: post.id, ...engagement },
        update: { scheduledPostId: post.id },
      });
      // The first comment (price, link, hashtags) goes up right after; a failure here does not undo the post.
      let firstComment: boolean | undefined;
      if (post.firstComment?.trim() && format !== "story" && POST_RULES[channel.type]?.firstComment && adapter.commentOnPost) {
        firstComment = await adapter.commentOnPost(channel, res.externalId, post.firstComment.trim()).then(() => true, (e) => (console.warn("[posts] first comment failed", e?.message ?? e), false));
      }
      results.push({ channelId: channel.id, ok: true, postId: row.id, externalId: res.externalId, url: res.url, firstComment });
    } catch (err: any) {
      results.push({ channelId: channel.id, ok: false, error: String(err?.message ?? err).slice(0, 300) });
    }
  }
  for (const missing of post.channelIds.filter((cid) => !channels.some((c) => c.id === cid))) results.push({ channelId: missing, ok: false, error: "This channel was removed" });

  const okCount = results.filter((r) => r.ok).length;
  const status = okCount === results.length && okCount > 0 ? "PUBLISHED" : okCount ? "PARTIAL" : "FAILED";
  const updated = await prisma.scheduledPost.update({ where: { id }, data: { status, results: results as any, publishedAt: okCount ? (post.publishedAt ?? new Date()) : null } });
  emitToWorkspace(post.workspaceId, "post.updated", serializeScheduled(updated));
  if (status !== "PUBLISHED") {
    const failed = results.filter((r) => !r.ok).map((r) => `${channels.find((c) => c.id === r.channelId)?.name ?? "a page"}: ${r.error}`);
    await notify(post.workspaceId, { type: "post", title: status === "FAILED" ? `A post could not be published` : `A post went out to only some pages`, body: failed.join("; ").slice(0, 300), link: `/posts?id=${post.id}` });
  }
  return updated;
}

/** Every minute: publish the posts whose time has come. */
export async function runDuePosts() {
  const due = await prisma.scheduledPost.findMany({ where: { status: "SCHEDULED", scheduledAt: { lte: new Date() } }, orderBy: { scheduledAt: "asc" }, take: 20, select: { id: true } });
  for (const p of due) {
    try {
      await publishScheduledPost(p.id);
    } catch (err: any) {
      console.warn(`[posts] publishing ${p.id} failed`, err?.message ?? err);
    }
  }
  return due.length;
}

/**
 * When your customers are around: messages and comments of the last 60 days by weekday and hour, in the shop's timezone.
 * The best slots are where most people wrote.
 */
export async function bestTimes(workspaceId: string) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } });
  const since = new Date(Date.now() - 60 * 86400_000);
  const [msgs, comments] = await Promise.all([
    prisma.message.findMany({ where: { workspaceId, direction: "IN", createdAt: { gte: since } }, select: { createdAt: true }, take: 8000, orderBy: { createdAt: "desc" } }),
    prisma.comment.findMany({ where: { workspaceId, createdAt: { gte: since } }, select: { createdAt: true }, take: 4000, orderBy: { createdAt: "desc" } }),
  ]);
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: ws.timezone, weekday: "short", hour: "2-digit", hourCycle: "h23" });
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]);
  for (const { createdAt } of [...msgs, ...comments]) {
    const parts = fmt.formatToParts(createdAt);
    const d = DAYS.indexOf(parts.find((p) => p.type === "weekday")!.value);
    const h = Number(parts.find((p) => p.type === "hour")!.value) % 24;
    if (d >= 0) grid[d][h]++;
  }
  const total = msgs.length + comments.length;
  // Without enough history, fall back to what usually works for shops in Bangladesh.
  const usual = [
    { day: 5, hour: 21 },
    { day: 6, hour: 20 },
    { day: 0, hour: 13 },
  ];
  const slots = total < 40
    ? usual
    : grid
        .flatMap((row, day) => row.map((n, hour) => ({ day, hour, n: n + (row[(hour + 23) % 24] + row[(hour + 1) % 24]) / 2 })))
        .sort((a, b) => b.n - a.n)
        .reduce<{ day: number; hour: number }[]>((acc, s) => (acc.length < 3 && !acc.some((x) => x.day === s.day && Math.abs(x.hour - s.hour) < 3) ? [...acc, s] : acc), []);
  return { timezone: ws.timezone, sample: total, grid, best: slots.map((s) => ({ day: s.day, hour: s.hour, label: `${DAYS[s.day]} ${String(s.hour).padStart(2, "0")}:00` })), fromHistory: total >= 40 };
}
