import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { commentAction } from "../services/comments.ts";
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

  r.post(
    "/comments/:id/:action",
    {
      onRequest: [app.member("AGENT")],
      schema: { tags: ["comments"], params: IdParam.extend({ action: z.enum(["reply", "hide", "unhide", "delete", "ai", "lead"]) }), body: z.object({ text: z.string().optional() }).nullish() },
    },
    async (req) => commentAction(req.ctx.workspaceId, req.params.id, req.params.action, req.body?.text),
  );
}
