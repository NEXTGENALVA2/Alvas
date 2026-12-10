import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { notFound } from "../lib/errors.ts";
import { runInsight } from "../ai/pipeline.ts";
import { IdParam, PageQuery } from "./_shared.ts";

export default async function contactRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/contacts", { onRequest: [app.member()], schema: { tags: ["contacts"], querystring: PageQuery.extend({ q: z.string().optional() }) } }, async (req) => {
    const { q, cursor, limit } = req.query;
    const rows = await prisma.contact.findMany({
      where: {
        workspaceId: req.ctx.workspaceId,
        deletedAt: null,
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { email: { contains: q, mode: "insensitive" } }] } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    return { items: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1].id : null };
  });

  /** Contact 360: profile, channels, counts, orders, leads, notes. */
  r.get("/contacts/:id", { onRequest: [app.member()], schema: { tags: ["contacts"], params: IdParam } }, async (req) => {
    const c = await prisma.contact.findFirst({
      where: { id: req.params.id, workspaceId: req.ctx.workspaceId, deletedAt: null },
      include: {
        identities: true,
        conversations: { include: { channel: true } },
        orders: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 20 },
        leads: true,
        notes: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!c) throw notFound("Contact");
    const messages = await prisma.message.count({ where: { conversation: { contactId: c.id }, deletedAt: null, senderType: { not: "SYSTEM" } } });
    return { ...c, stats: { messages, orders: c.orders.length, lifetimePaisa: c.lifetimePaisa, firstContactAt: c.firstContactAt } };
  });

  r.patch(
    "/contacts/:id",
    {
      onRequest: [app.member("AGENT")],
      schema: {
        tags: ["contacts"],
        params: IdParam,
        body: z.object({ name: z.string().min(1).optional(), phone: z.string().nullable().optional(), email: z.string().email().nullable().optional(), address: z.string().nullable().optional(), city: z.string().nullable().optional(), tags: z.array(z.string()).optional() }),
      },
    },
    async (req) => {
      const res = await prisma.contact.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId, deletedAt: null }, data: req.body });
      if (!res.count) throw notFound("Contact");
      return prisma.contact.findUniqueOrThrow({ where: { id: req.params.id } });
    },
  );

  r.post("/contacts/:id/notes", { onRequest: [app.member("AGENT")], schema: { tags: ["contacts"], params: IdParam, body: z.object({ text: z.string().min(1).max(2000) }) } }, async (req, reply) => {
    const c = await prisma.contact.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!c) throw notFound("Contact");
    const note = await prisma.note.create({ data: { workspaceId: req.ctx.workspaceId, contactId: c.id, authorId: req.ctx.userId, text: req.body.text } });
    return reply.code(201).send(note);
  });

  /** The Generate button under AI insights. */
  r.post("/contacts/:id/insight", { onRequest: [app.member("AGENT")], schema: { tags: ["contacts"], params: IdParam } }, async (req) => {
    const c = await prisma.contact.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!c) throw notFound("Contact");
    const updated = await runInsight({ contactId: c.id });
    return { insight: updated?.insight, insightAt: updated?.insightAt };
  });

  /** Soft delete; personal data is cleared for privacy requests. */
  r.delete("/contacts/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["contacts"], params: IdParam } }, async (req) => {
    const res = await prisma.contact.updateMany({
      where: { id: req.params.id, workspaceId: req.ctx.workspaceId },
      data: { deletedAt: new Date(), phone: null, email: null, address: null, name: "Deleted contact" },
    });
    if (!res.count) throw notFound("Contact");
    return { ok: true };
  });
}
