import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import { prisma } from "../lib/prisma.ts";
import { randomToken } from "../lib/crypto.ts";
import { enqueue } from "../lib/queue.ts";
import { notFound, unauthorized } from "../lib/errors.ts";
import type { InboundMessage } from "../channels/types.ts";

/** Public API for the website chat widget. Visitors get a signed token tied to one widget key. */
async function visitor(app: FastifyInstance, req: FastifyRequest) {
  const token = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  try {
    const p = app.jwt.verify<{ sub: string; name: string }>(token);
    if (!p.sub.startsWith("widget:")) throw new Error();
    const channel = await prisma.channel.findUnique({ where: { id: p.name } });
    if (!channel || channel.type !== "WEB" || channel.status === "DISCONNECTED") throw new Error();
    return { visitorId: p.sub.slice(7), channel };
  } catch {
    throw unauthorized("Start a chat session first");
  }
}

export default async function widgetRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const limited = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });

  r.get("/widget/config/:key", { ...limited(60), schema: { tags: ["widget"], params: z.object({ key: z.string() }) } }, async (req) => {
    const ch = await prisma.channel.findUnique({ where: { publicKey: req.params.key }, include: { workspace: true } });
    if (!ch || ch.status === "DISCONNECTED") throw notFound("Widget");
    const s = (ch.settings ?? {}) as Record<string, unknown>;
    return {
      name: ch.workspace.name,
      greeting: s.greeting ?? "আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?",
      color: s.color ?? "#E8613C",
      position: s.position ?? "right",
      askName: s.askName ?? false,
    };
  });

  r.post("/widget/session", { ...limited(20), schema: { tags: ["widget"], body: z.object({ key: z.string(), name: z.string().max(80).optional(), phone: z.string().max(20).optional() }) } }, async (req) => {
    const ch = await prisma.channel.findUnique({ where: { publicKey: req.body.key } });
    if (!ch || ch.status === "DISCONNECTED") throw notFound("Widget");
    const visitorId = `v_${randomToken(10)}`;
    const token = app.jwt.sign({ sub: `widget:${visitorId}`, name: ch.id }, { expiresIn: "30d" });
    if (req.body.name || req.body.phone) {
      await prisma.contact.create({
        data: { workspaceId: ch.workspaceId, name: req.body.name ?? `Website visitor ${visitorId.slice(-4)}`, phone: req.body.phone, source: "Website chat", identities: { create: { channelType: "WEB", externalUserId: visitorId } } },
      });
    }
    return { token, visitorId };
  });

  r.post("/widget/messages", { ...limited(30), schema: { tags: ["widget"], body: z.object({ text: z.string().min(1).max(2000), page: z.string().max(300).optional() }) } }, async (req, reply) => {
    const { visitorId, channel } = await visitor(app, req);
    const ev: InboundMessage = {
      kind: "message",
      channelType: "WEB",
      channelExternalId: channel.externalId,
      externalMessageId: `w_${randomToken(10)}`,
      threadId: visitorId,
      sender: { externalUserId: visitorId, name: `Website visitor ${visitorId.slice(-4)}` },
      text: req.body.text,
      referral: req.body.page ? { source: "website", adTitle: req.body.page } : undefined,
      timestamp: Date.now(),
    };
    const stored = await prisma.webhookEvent.create({ data: { workspaceId: channel.workspaceId, channelType: "widget", eventKey: ev.externalMessageId, payload: ev as any } });
    await enqueue("inbound", { eventId: stored.id });
    return reply.code(202).send({ ok: true, id: ev.externalMessageId });
  });

  /** Poll for replies (the widget also listens on Socket.IO room widget:<conversationId>). */
  r.get("/widget/messages", { ...limited(120), schema: { tags: ["widget"], querystring: z.object({ after: z.coerce.date().optional() }) } }, async (req) => {
    const { visitorId, channel } = await visitor(app, req);
    const identity = await prisma.contactIdentity.findUnique({ where: { channelType_externalUserId: { channelType: "WEB", externalUserId: visitorId } } });
    if (!identity) return { conversationId: null, items: [] };
    const conv = await prisma.conversation.findUnique({ where: { channelId_contactId: { channelId: channel.id, contactId: identity.contactId } } });
    if (!conv) return { conversationId: null, items: [] };
    const rows = await prisma.message.findMany({
      where: { conversationId: conv.id, deletedAt: null, type: { not: "SYSTEM" }, ...(req.query.after ? { createdAt: { gt: req.query.after } } : {}), NOT: { deliveryStatus: "PENDING", direction: "OUT" } },
      orderBy: { createdAt: "asc" },
      take: 100,
    });
    return {
      conversationId: conv.id,
      items: rows.filter((m) => !(m.meta as any)?.draft).map((m) => ({ id: m.id, from: m.senderType === "CUSTOMER" ? "visitor" : "shop", text: m.text, at: m.createdAt })),
    };
  });

  // The embeddable script: <script src=".../widget.js" data-key="wk_..." async></script>
  app.get("/widget.js", async (_req, reply) => {
    const js = await readFile(new URL("../../public/widget.js", import.meta.url), "utf8");
    return reply.type("application/javascript; charset=utf-8").header("cache-control", "public, max-age=300").send(js);
  });
}
