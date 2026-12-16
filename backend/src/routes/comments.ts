import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { commentAction, refilterRecent } from "../services/comments.ts";
import { FilterZ, classifyComment, filterSettings } from "../services/commentFilter.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import { IdParam, initialsOf } from "./_shared.ts";

export default async function commentRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** Comments grouped by post, like the prototype. Tabs: all, review, hidden. */
  r.get("/comments", { onRequest: [app.member()], schema: { tags: ["comments"], querystring: z.object({ f: z.enum(["all", "review", "hidden"]).default("all"), limit: z.coerce.number().min(1).max(50).default(20) }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const stateFilter = req.query.f === "review" ? { state: "REVIEW" as const } : req.query.f === "hidden" ? { state: "HIDDEN" as const } : { state: { not: "DELETED" as const } };
    const posts = await prisma.post.findMany({
      where: { workspaceId: ws, comments: { some: stateFilter } },
      include: { channel: true, comments: { where: stateFilter, orderBy: { createdAt: "desc" } } },
      orderBy: { postedAt: "desc" },
      take: req.query.limit,
    });
    const [review, hidden] = await Promise.all([prisma.comment.count({ where: { workspaceId: ws, state: "REVIEW" } }), prisma.comment.count({ where: { workspaceId: ws, state: "HIDDEN" } })]);
    return {
      counts: { review, hidden },
      posts: posts.map((p) => ({
        id: p.id,
        title: p.title,
        initials: initialsOf(p.title),
        channel: p.channel.type,
        mediaUrl: p.mediaUrl,
        postedAt: p.postedAt,
        comments: p.comments.map((k) => ({
          id: k.id,
          name: k.authorName,
          initials: initialsOf(k.authorName),
          text: k.text,
          lang: k.lang,
          category: k.category,
          state: k.state,
          reply: k.reply,
          repliedBy: k.repliedBy,
          createdAt: k.createdAt,
        })),
      })),
    };
  });

  /** Flat list for the Comments screen, with counts for every filter. */
  r.get(
    "/comments/feed",
    {
      onRequest: [app.member()],
      schema: {
        tags: ["comments"],
        querystring: z.object({
          state: z.enum(["all", "review", "hidden", "replied", "new"]).default("all"),
          category: z.string().optional(),
          channelId: z.string().optional(),
          postId: z.string().optional(),
          q: z.string().optional(),
          cursor: z.string().optional(),
          limit: z.coerce.number().min(1).max(100).default(40),
        }),
      },
    },
    async (req) => {
      const ws = req.ctx.workspaceId;
      const { state, category, channelId, postId, q, cursor, limit } = req.query;
      const STATE: Record<string, Prisma.CommentWhereInput> = { all: { state: { not: "DELETED" } }, review: { state: "REVIEW" }, hidden: { state: "HIDDEN" }, replied: { state: "REPLIED" }, new: { state: "NEW" } };
      const base: Prisma.CommentWhereInput = { workspaceId: ws, ...(channelId ? { post: { channelId } } : {}), ...(postId ? { postId } : {}), ...(q ? { OR: [{ text: { contains: q, mode: "insensitive" } }, { authorName: { contains: q, mode: "insensitive" } }] } : {}) };
      const where: Prisma.CommentWhereInput = { ...base, ...STATE[state], ...(category ? { category } : {}) };
      const rows = await prisma.comment.findMany({ where, include: { post: { include: { channel: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
      const [states, cats, chans] = await Promise.all([
        prisma.comment.groupBy({ by: ["state"], where: base, _count: true }),
        prisma.comment.groupBy({ by: ["category"], where: { ...base, ...STATE[state] }, _count: true }),
        prisma.$queryRaw<{ id: string; name: string; type: string; n: bigint }[]>`SELECT ch.id, ch.name, ch.type::text AS type, count(k.id) AS n FROM "Channel" ch LEFT JOIN "Post" p ON p."channelId" = ch.id LEFT JOIN "Comment" k ON k."postId" = p.id AND k.state <> 'DELETED' WHERE ch."workspaceId" = ${ws} AND ch.type IN ('MESSENGER','INSTAGRAM','TIKTOK','YOUTUBE') GROUP BY ch.id ORDER BY ch.type, ch.name`,
      ]);
      const sc = (s: string) => states.find((x) => x.state === s)?._count ?? 0;
      return {
        items: rows.slice(0, limit).map((k) => ({
          id: k.id, name: k.authorName, initials: initialsOf(k.authorName), text: k.text, lang: k.lang, category: k.category, filterReason: k.filterReason, confidence: k.confidence,
          state: k.state, reply: k.reply, repliedBy: k.repliedBy, repliedAt: k.repliedAt, createdAt: k.createdAt, contactId: k.contactId,
          post: { id: k.post.id, title: k.post.title, mediaUrl: k.post.mediaUrl, url: k.post.url, channel: { id: k.post.channel.id, type: k.post.channel.type, name: k.post.channel.name } },
        })),
        nextCursor: rows.length > limit ? rows[limit - 1].id : null,
        counts: { all: states.filter((x) => x.state !== "DELETED").reduce((n, x) => n + x._count, 0), review: sc("REVIEW"), hidden: sc("HIDDEN"), replied: sc("REPLIED"), new: sc("NEW") },
        categories: cats.map((c) => ({ category: c.category ?? "Other", count: c._count })).sort((a, b) => b.count - a.count),
        channels: chans.map((c) => ({ id: c.id, name: c.name, type: c.type, count: Number(c.n) })),
      };
    },
  );

  r.post(
    "/comments/bulk",
    { onRequest: [app.member("AGENT")], schema: { tags: ["comments"], body: z.object({ ids: z.array(z.string()).min(1).max(100), action: z.enum(["reply", "hide", "unhide", "delete", "ai", "lead"]), text: z.string().optional() }) } },
    async (req) => {
      let ok = 0;
      const errors: string[] = [];
      for (const id of req.body.ids) {
        try {
          await commentAction(req.ctx.workspaceId, id, req.body.action, req.body.text);
          ok++;
        } catch (e: any) {
          errors.push(e?.message ?? String(e));
        }
      }
      return { ok, failed: errors.length, errors: [...new Set(errors)].slice(0, 5) };
    },
  );

  // ---- filter settings ----
  r.get("/comments/filters", { onRequest: [app.member()], schema: { tags: ["comments"] } }, async (req) => filterSettings(req.ctx.workspaceId));

  r.put("/comments/filters", { onRequest: [app.member("ADMIN")], schema: { tags: ["comments"], body: FilterZ.partial() } }, async (req) => {
    const cur = await filterSettings(req.ctx.workspaceId);
    const next = FilterZ.parse({ ...cur, ...req.body });
    await prisma.aiSettings.upsert({ where: { workspaceId: req.ctx.workspaceId }, create: { workspaceId: req.ctx.workspaceId, commentFilters: next, autoHideSpam: next.hideSpam }, update: { commentFilters: next, autoHideSpam: next.hideSpam } });
    return next;
  });

  r.post("/comments/filters/test", { onRequest: [app.member()], schema: { tags: ["comments"], body: z.object({ text: z.string().min(1).max(2000), settings: FilterZ.partial().optional() }) } }, async (req) => {
    const cfg = FilterZ.parse({ ...(await filterSettings(req.ctx.workspaceId)), ...(req.body.settings ?? {}) });
    return classifyComment(req.body.text, cfg);
  });

  r.post("/comments/filters/rerun", { onRequest: [app.member("ADMIN")], schema: { tags: ["comments"] } }, async (req) => refilterRecent(req.ctx.workspaceId));

  r.post(
    "/comments/:id/:action",
    {
      onRequest: [app.member("AGENT")],
      schema: { tags: ["comments"], params: IdParam.extend({ action: z.enum(["reply", "hide", "unhide", "delete", "ai", "lead"]) }), body: z.object({ text: z.string().optional() }).nullish() },
    },
    async (req) => commentAction(req.ctx.workspaceId, req.params.id, req.params.action, req.body?.text),
  );
}
