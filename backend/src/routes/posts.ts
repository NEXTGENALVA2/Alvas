import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { addUsage, creditsLeft } from "../lib/usage.ts";
import { env } from "../config/env.ts";
import { IdParam } from "./_shared.ts";
import { ai } from "../ai/provider.ts";
import { ingestComment } from "../services/comments.ts";
import { PLACE, bestTimes, canPost, publishScheduledPost, serializeScheduled } from "../services/posts.ts";
import { POST_RULES, postProblem } from "../channels/index.ts";
import { PLATFORM } from "../channels/platforms.ts";
import { measure, textFor } from "../channels/postText.ts";
import { STYLE, fitCaption, limitFor, wantsOwnVersion } from "../services/captionFit.ts";
import { speechToText, transcribeProvider } from "../services/transcribe.ts";

type Media = { format: "post" | "reel" | "story"; mediaUrls: string[]; videoUrl?: string | null; caption?: string; link?: string | null; mentions?: string[]; collaborators?: string[]; perChannel?: Record<string, { caption?: string }> };

const Url = z.string().trim().url().max(1000).refine((u) => /^https:\/\//i.test(u), "Use an https:// link");
const PostBody = z.object({
  caption: z.string().trim().min(1, "Write something to post").max(5000),
  mediaUrls: z.array(Url).max(10).default([]),
  link: Url.nullish(),
  channelIds: z.array(z.string()).max(20).default([]),
  productId: z.string().nullish(),
  format: z.enum(["post", "reel", "story"]).default("post"),
  videoUrl: Url.nullish(),
  /** A different caption on some pages: { channelId: { caption } }. */
  perChannel: z.record(z.string(), z.object({ caption: z.string().trim().max(5000).optional() })).default({}),
  /** Instagram collab accounts (max 3). Mentioned on other platforms. */
  collaborators: z.array(z.string().trim().min(1).max(60)).max(3).default([]),
  /** Pages and people to tag. */
  mentions: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  firstComment: z.string().trim().max(2000).nullish(),
  /** "draft" keeps it, "schedule" needs scheduledAt, "now" publishes straight away. */
  action: z.enum(["draft", "schedule", "now"]).default("draft"),
  scheduledAt: z.coerce.date().nullish(),
});

export default async function postRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** Every page picked can take this post, or a clear reason which one cannot. Drafts are only checked for pages that exist. */
  async function checkChannels(workspaceId: string, ids: string[], media: Media, need: boolean) {
    if (need && !ids.length) throw badRequest("Pick at least one page to post to");
    const rows = await prisma.channel.findMany({ where: { id: { in: ids }, workspaceId } });
    if (rows.length !== ids.length) throw badRequest("One of the pages is not connected to this workspace");
    for (const c of rows) {
      if (!canPost(c)) throw badRequest(`${c.name} (${PLACE[c.type] ?? c.type}) cannot publish posts`);
      const caption = media.caption === undefined ? undefined : (media.perChannel?.[c.id]?.caption ?? "").trim() || media.caption;
      const problem = need ? postProblem(c.type, { ...media, caption }, (c.settings as Record<string, unknown>) ?? {}) : null;
      if (problem) throw badRequest(`${c.name}: ${problem}`);
    }
  }
  type Cur = { format: string; mediaUrls: string[]; videoUrl: string | null; caption: string; link: string | null; mentions: string[]; collaborators: string[]; perChannel: unknown };
  type In = { format?: string; mediaUrls?: string[]; videoUrl?: string | null; caption?: string; link?: string | null; mentions?: string[]; collaborators?: string[]; perChannel?: Record<string, { caption?: string }> };
  const mediaOf = (b: In, cur?: Cur): Media => ({
    format: (b.format ?? cur?.format ?? "post") as Media["format"],
    mediaUrls: b.mediaUrls ?? cur?.mediaUrls ?? [],
    videoUrl: b.videoUrl === undefined ? (cur?.videoUrl ?? null) : b.videoUrl,
    caption: b.caption ?? cur?.caption,
    link: b.link === undefined ? (cur?.link ?? null) : b.link,
    mentions: b.mentions ?? cur?.mentions ?? [],
    collaborators: b.collaborators ?? cur?.collaborators ?? [],
    perChannel: b.perChannel ?? ((cur?.perChannel as Media["perChannel"]) || {}),
  });
  function when(action: string, at: Date | null | undefined) {
    if (action !== "schedule") return null;
    if (!at) throw badRequest("Pick a date and time");
    if (at.getTime() < Date.now() - 60_000) throw badRequest("That time has already passed");
    if (at.getTime() > Date.now() + 180 * 86400_000) throw badRequest("Schedule within the next six months");
    return at;
  }

  r.get("/posts/channels", { onRequest: [app.member()], schema: { tags: ["posts"] } }, async (req) => {
    const rows = await prisma.channel.findMany({ where: { workspaceId: req.ctx.workspaceId }, orderBy: { createdAt: "asc" } });
    return rows.map((c) => {
      const rule = POST_RULES[c.type];
      const p = PLATFORM[c.type];
      const missing = (rule?.requires ?? []).find((q) => !(c.settings as any)?.[q.setting]);
      return {
        id: c.id, type: c.type, name: c.name, place: PLACE[c.type] ?? c.type, platform: p?.label ?? c.type, short: p?.short ?? "·", color: p?.color ?? "gray", group: p?.plural ?? c.type,
        canPost: canPost(c) && !missing, status: c.status,
        needsPicture: rule?.needs === "media" || rule?.needs === "image", needsVideo: rule?.needs === "video",
        formats: rule?.formats ?? [], collab: rule?.collab ?? false, firstComment: rule?.firstComment ?? false,
        maxChars: rule?.maxChars ?? null, maxCharsWithMedia: rule?.maxCharsWithMedia ?? null, maxImages: rule?.maxImages ?? 0, video: rule?.video ?? false, needs: rule?.needs ?? null, title: !!rule?.title,
        note: missing ? missing.message : c.status === "NEEDS_RECONNECT" ? "The login expired: reconnect it in Channels" : null,
      };
    });
  });

  r.get(
    "/posts/planner",
    { onRequest: [app.member()], schema: { tags: ["posts"], querystring: z.object({ from: z.coerce.date(), to: z.coerce.date() }) } },
    async (req) => {
      const { from, to } = req.query;
      const ws = req.ctx.workspaceId;
      const [planned, drafts, external] = await Promise.all([
        prisma.scheduledPost.findMany({ where: { workspaceId: ws, OR: [{ scheduledAt: { gte: from, lt: to } }, { publishedAt: { gte: from, lt: to } }] }, orderBy: [{ scheduledAt: "asc" }, { publishedAt: "asc" }] }),
        prisma.scheduledPost.findMany({ where: { workspaceId: ws, status: "DRAFT" }, orderBy: { updatedAt: "desc" }, take: 30 }),
        // Posts made directly on Facebook / Instagram (they arrive with their comments) show on the calendar too.
        prisma.post.findMany({ where: { workspaceId: ws, scheduledPostId: null, postedAt: { gte: from, lt: to } }, include: { channel: { select: { name: true, type: true } } }, orderBy: { postedAt: "asc" } }),
      ]);
      return {
        planned: planned.map(serializeScheduled),
        drafts: drafts.map(serializeScheduled),
        external: external.map((p) => ({ id: p.id, title: p.title, caption: p.caption, mediaUrl: p.mediaUrl, postedAt: p.postedAt, channel: p.channel })),
      };
    },
  );

  r.get("/posts/scheduled/:id", { onRequest: [app.member()], schema: { tags: ["posts"], params: IdParam } }, async (req) => {
    const p = await prisma.scheduledPost.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!p) throw notFound("Post");
    return serializeScheduled(p);
  });

  r.post("/posts/scheduled", { onRequest: [app.member("AGENT")], schema: { tags: ["posts"], body: PostBody } }, async (req, reply) => {
    const b = req.body;
    await checkChannels(req.ctx.workspaceId, b.channelIds, mediaOf(b), b.action !== "draft");
    const scheduledAt = when(b.action, b.scheduledAt);
    const row = await prisma.scheduledPost.create({
      data: {
        workspaceId: req.ctx.workspaceId, caption: b.caption, mediaUrls: b.mediaUrls, link: b.link ?? null, channelIds: b.channelIds, productId: b.productId ?? null,
        format: b.format, videoUrl: b.videoUrl ?? null, perChannel: b.perChannel, collaborators: b.collaborators, mentions: b.mentions, firstComment: b.firstComment ?? null,
        status: b.action === "schedule" ? "SCHEDULED" : "DRAFT", scheduledAt, createdById: req.ctx.userId,
      },
    });
    const out = b.action === "now" ? await publishScheduledPost(row.id) : row;
    return reply.code(201).send(serializeScheduled(out!));
  });

  r.patch("/posts/scheduled/:id", { onRequest: [app.member("AGENT")], schema: { tags: ["posts"], params: IdParam, body: PostBody.partial() } }, async (req) => {
    const cur = await prisma.scheduledPost.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!cur) throw notFound("Post");
    if (["PUBLISHED", "PUBLISHING"].includes(cur.status)) throw badRequest("This post is already out. Duplicate it to post again.");
    const b = req.body;
    const action = b.action ?? (cur.status === "SCHEDULED" ? "schedule" : "draft");
    const channelIds = b.channelIds ?? cur.channelIds;
    const media = mediaOf(b, cur);
    await checkChannels(req.ctx.workspaceId, channelIds, media, action !== "draft");
    const scheduledAt = when(action, b.scheduledAt === undefined ? cur.scheduledAt : b.scheduledAt);
    const row = await prisma.scheduledPost.update({
      where: { id: cur.id },
      data: {
        caption: b.caption ?? cur.caption, mediaUrls: media.mediaUrls, link: b.link === undefined ? cur.link : b.link, channelIds, productId: b.productId === undefined ? cur.productId : b.productId,
        format: media.format, videoUrl: media.videoUrl, perChannel: b.perChannel ?? undefined, collaborators: b.collaborators ?? undefined, mentions: b.mentions ?? undefined, firstComment: b.firstComment === undefined ? undefined : b.firstComment,
        status: action === "schedule" ? "SCHEDULED" : cur.status === "SCHEDULED" ? "DRAFT" : cur.status, scheduledAt,
      },
    });
    const out = action === "now" ? await publishScheduledPost(row.id) : row;
    return serializeScheduled(out!);
  });

  r.post("/posts/scheduled/:id/publish", { onRequest: [app.member("AGENT")], schema: { tags: ["posts"], params: IdParam } }, async (req) => {
    const cur = await prisma.scheduledPost.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!cur) throw notFound("Post");
    await checkChannels(req.ctx.workspaceId, cur.channelIds, mediaOf({}, cur), true);
    return serializeScheduled((await publishScheduledPost(cur.id))!);
  });

  r.post("/posts/scheduled/:id/duplicate", { onRequest: [app.member("AGENT")], schema: { tags: ["posts"], params: IdParam } }, async (req, reply) => {
    const cur = await prisma.scheduledPost.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!cur) throw notFound("Post");
    const row = await prisma.scheduledPost.create({ data: { workspaceId: cur.workspaceId, caption: cur.caption, mediaUrls: cur.mediaUrls, link: cur.link, channelIds: cur.channelIds, productId: cur.productId, format: cur.format, videoUrl: cur.videoUrl, perChannel: cur.perChannel ?? {}, collaborators: cur.collaborators, mentions: cur.mentions, firstComment: cur.firstComment, status: "DRAFT", createdById: req.ctx.userId } });
    return reply.code(201).send(serializeScheduled(row));
  });

  r.delete("/posts/scheduled/:id", { onRequest: [app.member("AGENT")], schema: { tags: ["posts"], params: IdParam } }, async (req) => {
    const cur = await prisma.scheduledPost.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!cur) throw notFound("Post");
    if (cur.status === "PUBLISHING") throw badRequest("This post is being published right now");
    await prisma.scheduledPost.delete({ where: { id: cur.id } });
    return { ok: true, note: cur.publishedAt ? "Removed from the planner. The post stays on your pages." : undefined };
  });

  /** Published posts with how they did: reach, likes, comments by state. */
  r.get("/posts/published", { onRequest: [app.member()], schema: { tags: ["posts"], querystring: z.object({ limit: z.coerce.number().min(1).max(100).default(30) }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const rows = await prisma.post.findMany({ where: { workspaceId: ws }, include: { channel: { select: { id: true, name: true, type: true } } }, orderBy: { postedAt: "desc" }, take: req.query.limit });
    const counts = await prisma.comment.groupBy({ by: ["postId", "state"], where: { postId: { in: rows.map((p) => p.id) } }, _count: true });
    return rows.map((p) => {
      const c = counts.filter((x) => x.postId === p.id);
      const n = (s: string) => c.find((x) => x.state === s)?._count ?? 0;
      return { id: p.id, title: p.title, caption: p.caption, mediaUrl: p.mediaUrl, url: p.url, postedAt: p.postedAt, channel: p.channel, scheduledPostId: p.scheduledPostId, reach: p.reach, likes: p.likes, shares: p.shares, comments: c.reduce((s, x) => s + x._count, 0), replied: n("REPLIED"), waiting: n("REVIEW") + n("NEW"), hidden: n("HIDDEN") };
    });
  });

  r.get("/posts/best-times", { onRequest: [app.member()], schema: { tags: ["posts"] } }, async (req) => bestTimes(req.ctx.workspaceId));

  r.post(
    "/posts/caption",
    {
      onRequest: [app.member("AGENT")],
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: { tags: ["posts"], body: z.object({ productId: z.string().nullish(), brief: z.string().max(500).nullish(), language: z.enum(["bn", "en", "bn-Latn"]).default("bn"), tone: z.enum(["friendly", "offer", "premium", "short"]).default("friendly") }) },
    },
    async (req) => {
      const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { name: true, place: true, currency: true } });
      const product = req.body.productId ? await prisma.product.findFirst({ where: { id: req.body.productId, workspaceId: req.ctx.workspaceId } }) : null;
      if (!product && !req.body.brief?.trim()) throw badRequest("Pick a product or write what the post is about");
      if ((await creditsLeft(req.ctx.workspaceId)).left <= 0) throw badRequest("AI credits are used up for this month");
      const { options } = await ai.caption({ business: ws, product: product && { name: product.name, pricePaisa: product.pricePaisa, description: product.description, stock: product.stock }, brief: req.body.brief, language: req.body.language, tone: req.body.tone, currency: ws.currency });
      await addUsage(req.ctx.workspaceId, { aiCredits: 1 });
      return { options, image: product?.images[0] ?? null };
    },
  );

  /** The caption rewritten for each chosen page, in its style and short enough for it (X 280, Pinterest 500, ...). */
  r.post(
    "/posts/caption/fit",
    {
      onRequest: [app.member("AGENT")],
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: { tags: ["posts"], body: z.object({ caption: z.string().min(1).max(10000), channelIds: z.array(z.string()).min(1).max(40), link: z.string().max(2000).nullish(), hasMedia: z.boolean().default(false), language: z.enum(["bn", "en", "bn-Latn"]).default("bn"), useAi: z.boolean().default(true) }) },
    },
    async (req) => {
      const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { name: true } });
      const channels = await prisma.channel.findMany({ where: { id: { in: req.body.channelIds }, workspaceId: req.ctx.workspaceId } });
      const post = (caption: string) => ({ caption, mediaUrls: req.body.hasMedia ? ["x"] : [], link: req.body.link ?? null, format: "post" as const });
      const over = (c: (typeof channels)[number]) => fitCaption(c.type, post(req.body.caption)) !== req.body.caption.trim();
      const targets = channels.filter((c) => POST_RULES[c.type] && (wantsOwnVersion(c.type) || over(c)));
      let versions: Record<string, string> = {};
      let ai_used = false;
      if (targets.length && req.body.useAi && (await creditsLeft(req.ctx.workspaceId)).left > 0) {
        const places = targets.map((c) => {
          const limit = limitFor(c.type, req.body.hasMedia) ?? 2000;
          // Room left after the link, tags and title the platform adds.
          const overhead = measure(c.type, textFor(c.type, post(""), POST_RULES[c.type]!.video));
          return { id: c.id, platform: PLATFORM[c.type]?.label ?? c.type, room: Math.max(40, Math.floor((limit - overhead) * 0.9)), style: STYLE[c.type] ?? "Keep the caption as it is." };
        });
        try {
          versions = (await ai.adapt({ business: ws, caption: req.body.caption, language: req.body.language, places })).versions;
          ai_used = true;
          await addUsage(req.ctx.workspaceId, { aiCredits: 1 });
        } catch (e) {
          req.log.warn({ err: e }, "caption adapt failed; shortening instead");
        }
      }
      // Whatever the AI wrote, it is checked and shortened to really fit.
      const perChannel = Object.fromEntries(targets.map((c) => [c.id, fitCaption(c.type, post(versions[c.id]?.trim() || req.body.caption))]));
      return { perChannel, ai: ai_used };
    },
  );

  /** A spoken description of the post, as text, to write a caption from. */
  r.post("/posts/caption/voice", { onRequest: [app.member("AGENT")], config: { rateLimit: { max: 20, timeWindow: "1 minute" } }, schema: { tags: ["posts"], consumes: ["multipart/form-data"] } }, async (req) => {
    const file = await req.file({ limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
    if (!file) throw badRequest("Record something first");
    const bytes = await file.toBuffer().catch(() => {
      throw badRequest("The recording is too long (up to about 5 minutes)");
    });
    if (bytes.length < 500) throw badRequest("The recording is empty. Allow the microphone and speak for a moment.");
    if (transcribeProvider() === "demo") return { text: "ঈদ উপলক্ষে সব চার্জারে ১০% ছাড়, শুক্রবার পর্যন্ত। সারা দেশে ক্যাশ অন ডেলিভারি।", demo: true };
    const out = await speechToText(bytes, file.mimetype || "audio/webm", "auto");
    if (!out.text) throw badRequest("Nothing was heard. Try again a little closer to the microphone.");
    return { text: out.text.slice(0, 500), demo: false };
  });

  /** Local testing only: a comment on one of your posts, as if a customer wrote it (runs comment rules and the AI). */
  r.post(
    "/posts/:id/simulate-comment",
    { onRequest: [app.member("AGENT")], schema: { tags: ["posts"], params: IdParam, body: z.object({ text: z.string().min(1).max(500), author: z.string().min(1).max(60).default("Test customer") }) } },
    async (req) => {
      if (env.CHANNELS_LIVE) throw badRequest("Simulated comments are only for test mode");
      const p = await prisma.post.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, include: { channel: true } });
      if (!p) throw notFound("Post");
      const c = await ingestComment({ kind: "comment", channelType: p.channel.type, channelExternalId: p.channel.externalId, post: { externalId: p.externalId, title: p.title }, comment: { externalId: `sim_${Date.now().toString(36)}`, authorId: `sim_${req.body.author}`, authorName: req.body.author, text: req.body.text }, timestamp: Date.now() });
      return prisma.comment.findUnique({ where: { id: c!.id } });
    },
  );
}
