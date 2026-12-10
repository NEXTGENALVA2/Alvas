import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { upsertLead } from "../services/leads.ts";
import { IdParam } from "./_shared.ts";

const STAGES = ["NEW", "CONTACTED", "QUALIFIED", "WON", "LOST"] as const;

export default async function leadRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** Kanban board: leads grouped by stage. */
  r.get("/leads", { onRequest: [app.member()], schema: { tags: ["leads"], querystring: z.object({ q: z.string().optional() }) } }, async (req) => {
    const rows = await prisma.lead.findMany({
      where: { workspaceId: req.ctx.workspaceId, ...(req.query.q ? { contact: { name: { contains: req.query.q, mode: "insensitive" } } } : {}) },
      include: { contact: true },
      orderBy: { updatedAt: "desc" },
    });
    const users = await prisma.user.findMany({ where: { id: { in: rows.flatMap((l) => (l.ownerId ? [l.ownerId] : [])) } } });
    const name = new Map(users.map((u) => [u.id, u.name]));
    const card = (l: (typeof rows)[number]) => ({
      id: l.id,
      name: l.contact.name,
      contactId: l.contactId,
      conversationId: l.conversationId,
      channel: l.channelType,
      source: l.source,
      stage: l.stage,
      owner: l.ownerId ? name.get(l.ownerId) ?? "Unknown" : "AI",
      ownerId: l.ownerId,
      note: l.note,
      updatedAt: l.updatedAt,
    });
    return { stages: STAGES.map((s) => ({ stage: s, items: rows.filter((l) => l.stage === s).map(card) })) };
  });

  r.post(
    "/leads",
    {
      onRequest: [app.member("AGENT")],
      schema: { tags: ["leads"], body: z.object({ contactId: z.string().optional(), name: z.string().optional(), phone: z.string().optional(), source: z.string().optional(), note: z.string().optional() }) },
    },
    async (req, reply) => {
      let contactId = req.body.contactId;
      if (contactId) {
        const c = await prisma.contact.findFirst({ where: { id: contactId, workspaceId: req.ctx.workspaceId } });
        if (!c) throw notFound("Contact");
      } else {
        if (!req.body.name) throw badRequest("Give a contactId or a name");
        const c = await prisma.contact.create({ data: { workspaceId: req.ctx.workspaceId, name: req.body.name, phone: req.body.phone, source: req.body.source ?? "Added by hand" } });
        contactId = c.id;
      }
      const { lead } = await upsertLead({ workspaceId: req.ctx.workspaceId, contactId, source: req.body.source, note: req.body.note, ownerId: req.ctx.userId });
      return reply.code(201).send(lead);
    },
  );

  r.patch(
    "/leads/:id",
    { onRequest: [app.member("AGENT")], schema: { tags: ["leads"], params: IdParam, body: z.object({ stage: z.enum(STAGES).optional(), ownerId: z.string().nullable().optional(), note: z.string().optional(), score: z.number().int().min(0).max(100).optional() }) } },
    async (req) => {
      const res = await prisma.lead.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, data: req.body });
      if (!res.count) throw notFound("Lead");
      const lead = await prisma.lead.findUniqueOrThrow({ where: { id: req.params.id } });
      emitToWorkspace(req.ctx.workspaceId, "lead.updated", lead);
      return lead;
    },
  );

  r.delete("/leads/:id", { onRequest: [app.member("AGENT")], schema: { tags: ["leads"], params: IdParam } }, async (req) => {
    const res = await prisma.lead.deleteMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!res.count) throw notFound("Lead");
    return { ok: true };
  });
}
