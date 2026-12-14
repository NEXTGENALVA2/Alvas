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

const Url = z.string().trim().url().max(1000).refine((u) => /^https:\/\//i.test(u), "Use an https:// link");
const PostBody = z.object({
  caption: z.string().trim().min(1, "Write something to post").max(5000),
  mediaUrls: z.array(Url).max(10).default([]),
  link: Url.nullish(),
  channelIds: z.array(z.string()).max(20).default([]),
  productId: z.string().nullish(),
  /** "draft" keeps it, "schedule" needs scheduledAt, "now" publishes straight away. */
  action: z.enum(["draft", "schedule", "now"]).default("draft"),
  scheduledAt: z.coerce.date().nullish(),
});

export default async function postRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  async function checkChannels(workspaceId: string, ids: string[], media: string[], need: boolean) {
    if (need && !ids.length) throw badRequest("Pick at least one page to post to");
    const rows = await prisma.channel.findMany({ where: { id: { in: ids }, workspaceId } });
    if (rows.length !== ids.length) throw badRequest("One of the pages is not connected to this workspace");
    for (const c of rows) {
      if (!canPost(c)) throw badRequest(`${c.name} (${PLACE[c.type] ?? c.type}) cannot publish posts`);
      if (c.type === "INSTAGRAM" && need && !media.length) throw badRequest("Instagram needs at least one picture");
    }
  }
  function when(action: string, at: Date | null | undefined) {
    if (action !== "schedule") return null;
    if (!at) throw badRequest("Pick a date and time");
    if (at.getTime() < Date.now() - 60_000) throw badRequest("That time has already passed");
    if (at.getTime() > Date.now() + 180 * 86400_000) throw badRequest("Schedule within the next six months");
    return at;
  }

  r.get("/posts/channels", { onRequest: [app.member()], schema: { tags: ["posts"] } }, async (req) => {
    const rows = await prisma.channel.findMany({ where: { workspaceId: req.ctx.workspaceId }, orderBy: { createdAt: "asc" } });
    return rows.map((c) => ({ id: c.id, type: c.type, name: c.name, place: PLACE[c.type] ?? c.type, canPost: canPost(c), needsPicture: c.type === "INSTAGRAM", note: c.type === "TELEGRAM" && !(c.settings as any)?.postChatId ? "Set the Telegram channel to post to in Settings" : null }));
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
    await checkChannels(req.ctx.workspaceId, b.channelIds, b.mediaUrls, b.action !== "draft");
    const scheduledAt = when(b.action, b.scheduledAt);
    const row = await prisma.scheduledPost.create({
      data: { workspaceId: req.ctx.workspaceId, caption: b.caption, mediaUrls: b.mediaUrls, link: b.link ?? null, channelIds: b.channelIds, productId: b.productId ?? null, status: b.action === "schedule" ? "SCHEDULED" : "DRAFT", scheduledAt, createdById: req.ctx.userId },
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
    const mediaUrls = b.mediaUrls ?? cur.mediaUrls;
    await checkChannels(req.ctx.workspaceId, channelIds, mediaUrls, action !== "draft");
    const scheduledAt = when(action, b.scheduledAt === undefined ? cur.scheduledAt : b.scheduledAt);
    const row = await prisma.scheduledPost.update({
      where: { id: cur.id },
      data: { caption: b.caption ?? cur.caption, mediaUrls, link: b.link === undefined ? cur.link : b.link, channelIds, productId: b.productId === undefined ? cur.productId : b.productId, status: action === "schedule" ? "SCHEDULED" : cur.status === "SCHEDULED" ? "DRAFT" : cur.status, scheduledAt },
    });
    const out = action === "now" ? await publishScheduledPost(row.id) : row;
    return serializeScheduled(out!);
  });

  r.post("/posts/scheduled/:id/publish", { onRequest: [app.member("AGENT")], schema: { tags: ["posts"], params: IdParam } }, async (req) => {
    const cur = await prisma.scheduledPost.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!cur) throw notFound("Post");
    await checkChannels(req.ctx.workspaceId, cur.channelIds, cur.mediaUrls, true);
    return serializeScheduled((await publishScheduledPost(cur.id))!);
  });

  r.post("/posts/scheduled/:id/duplicate", { onRequest: [app.member("AGENT")], schema: { tags: ["posts"], params: IdParam } }, async (req, reply) => {
    const cur = await prisma.scheduledPost.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!cur) throw notFound("Post");
    const row = await prisma.scheduledPost.create({ data: { workspaceId: cur.workspaceId, caption: cur.caption, mediaUrls: cur.mediaUrls, link: cur.link, channelIds: cur.channelIds, productId: cur.productId, status: "DRAFT", createdById: req.ctx.userId } });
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
