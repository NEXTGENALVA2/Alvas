import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { env } from "../config/env.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { phoneProviders } from "../telephony/registry.ts";
import { credsOf, defaultIntegration, integrationView } from "../services/integrations.ts";
import { agentIdentity, contactByPhone, logIncoming, serializeCall, updateCallStatus, userIdFromIdentity } from "../services/calls.ts";
import { IdParam } from "./_shared.ts";
import { autoCallStatus, handleDigit, placeConfirmCall, startTwiml } from "../services/autocall.ts";
import type { Prisma } from "../generated/prisma/client.ts";

const FILTERS: Record<string, Prisma.CallWhereInput> = {
  all: {},
  missed: { status: { in: ["MISSED", "NO_ANSWER", "BUSY"] } },
  in: { direction: "IN" },
  out: { direction: "OUT", auto: false },
  auto: { auto: true },
};

export default async function callRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** What the agent's browser needs to ring and dial: the softphone to load and its token. */
  r.get("/calls/setup", { onRequest: [app.member("AGENT")], schema: { tags: ["calls"] } }, async (req) => {
    const line = await defaultIntegration(req.ctx.workspaceId, "TELEPHONY");
    if (!line || !phoneProviders.has(line.provider)) return { connected: false };
    const p = phoneProviders.get(line.provider);
    const identity = agentIdentity(req.ctx.userId);
    const tok = await p.clientToken(credsOf(line), identity);
    const creds = credsOf(line);
    return { connected: true, line: integrationView(line), softphone: p.softphone, identity, token: tok.token, sdkUrl: tok.sdkUrl ?? null, ttlSeconds: tok.ttlSeconds, number: creds.callerId || creds.number || ((line.config as any)?.numbers ?? [])[0] || null };
  });

  r.get(
    "/calls",
    { onRequest: [app.member()], schema: { tags: ["calls"], querystring: z.object({ f: z.enum(["all", "missed", "in", "out", "auto"]).default("all"), q: z.string().optional(), limit: z.coerce.number().min(1).max(200).default(50) }) } },
    async (req) => {
      const ws = req.ctx.workspaceId;
      const q = req.query.q?.trim();
      const where: Prisma.CallWhereInput = { workspaceId: ws, ...FILTERS[req.query.f], ...(q ? { OR: [{ fromNumber: { contains: q } }, { toNumber: { contains: q } }, { contact: { name: { contains: q, mode: "insensitive" } } }, { note: { contains: q, mode: "insensitive" } }] } : {}) };
      const [rows, counts, members] = await Promise.all([
        prisma.call.findMany({ where, include: { contact: true }, orderBy: { startedAt: "desc" }, take: req.query.limit }),
        Promise.all(Object.entries(FILTERS).map(async ([k, w]) => [k, await prisma.call.count({ where: { workspaceId: ws, ...w } })] as const)),
        prisma.membership.findMany({ where: { workspaceId: ws }, include: { user: { select: { id: true, name: true } } } }),
      ]);
      const names = Object.fromEntries(members.map((m) => [m.user.id, m.user.name]));
      const since = new Date(Date.now() - 86400_000);
      const today = await prisma.call.groupBy({ by: ["status"], where: { workspaceId: ws, startedAt: { gte: since } }, _count: true });
      // Automatic confirmation calls show which order they were about.
      const orderIds = [...new Set(rows.map((c) => c.orderId).filter((x): x is string => !!x))];
      const orders = orderIds.length ? await prisma.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, number: true, status: true, customerName: true, totalPaisa: true } }) : [];
      return {
        items: rows.map((c) => ({ ...serializeCall(c), agentName: c.agentId ? (names[c.agentId] ?? null) : null, order: orders.find((o) => o.id === c.orderId) ?? null })),
        counts: Object.fromEntries(counts),
        last24h: Object.fromEntries(today.map((t) => [t.status, t._count])),
      };
    },
  );

  r.get("/calls/:id", { onRequest: [app.member()], schema: { tags: ["calls"], params: IdParam } }, async (req) => {
    const c = await prisma.call.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, include: { contact: true } });
    if (!c) throw notFound("Call");
    const [orders, conversation, history] = c.contactId
      ? await Promise.all([
          prisma.order.findMany({ where: { workspaceId: c.workspaceId, contactId: c.contactId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, number: true, status: true, totalPaisa: true, createdAt: true } }),
          prisma.conversation.findFirst({ where: { workspaceId: c.workspaceId, contactId: c.contactId }, orderBy: { lastMessageAt: "desc" }, select: { id: true } }),
          prisma.call.findMany({ where: { workspaceId: c.workspaceId, contactId: c.contactId, id: { not: c.id } }, orderBy: { startedAt: "desc" }, take: 5 }),
        ])
      : [[], null, []];
    return { ...serializeCall(c), recentOrders: orders, conversationId: conversation?.id ?? null, history: history.map((h) => serializeCall(h)) };
  });

  /** Start an outbound call. With Twilio the browser then dials with device.connect({ params: { To, CallRef } }). */
  r.post("/calls", { onRequest: [app.member("AGENT")], schema: { tags: ["calls"], body: z.object({ to: z.string().min(3).max(30), contactId: z.string().optional() }) } }, async (req, reply) => {
    const ws = req.ctx.workspaceId;
    const line = await defaultIntegration(ws, "TELEPHONY");
    if (!line) throw badRequest("Connect a phone line in Store settings, Calling, first");
    const creds = credsOf(line);
    const contact = req.body.contactId ? await prisma.contact.findFirst({ where: { id: req.body.contactId, workspaceId: ws } }) : await contactByPhone(ws, req.body.to);
    const call = await prisma.call.create({
      data: { workspaceId: ws, integrationId: line.id, provider: line.provider, direction: "OUT", status: "RINGING", fromNumber: creds.callerId || creds.number || "shop", toNumber: req.body.to.trim(), contactId: contact?.id ?? null, agentId: req.ctx.userId },
      include: { contact: true },
    });
    emitToWorkspace(ws, "call.updated", serializeCall(call));
    return reply.code(201).send(serializeCall(call));
  });

  /** The softphone reports answer / hang up; agents add notes and the outcome. */
  r.patch(
    "/calls/:id",
    {
      onRequest: [app.member("AGENT")],
      schema: { tags: ["calls"], params: IdParam, body: z.object({ status: z.enum(["IN_PROGRESS", "COMPLETED", "MISSED", "BUSY", "NO_ANSWER", "FAILED"]).optional(), note: z.string().max(2000).nullish(), outcome: z.string().max(60).nullish(), contactId: z.string().nullish() }) },
    },
    async (req) => {
      const c = await prisma.call.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
      if (!c) throw notFound("Call");
      const { status, ...rest } = req.body;
      if (rest.contactId && !(await prisma.contact.findFirst({ where: { id: rest.contactId, workspaceId: req.ctx.workspaceId } }))) throw notFound("Contact");
      if (Object.keys(rest).length) await prisma.call.update({ where: { id: c.id }, data: rest });
      if (status) await updateCallStatus(c.id, status, { agentId: status === "IN_PROGRESS" ? req.ctx.userId : undefined });
      const fresh = await prisma.call.findUniqueOrThrow({ where: { id: c.id }, include: { contact: true } });
      if (!status) emitToWorkspace(req.ctx.workspaceId, "call.updated", serializeCall(fresh));
      return serializeCall(fresh);
    },
  );

  /** Call the customer now to confirm an order by keypress. */
  r.post("/orders/:id/confirm-call", { onRequest: [app.member("AGENT")], schema: { tags: ["calls"], params: IdParam } }, async (req, reply) => {
    const call = await placeConfirmCall(req.ctx.workspaceId, req.params.id, { actorId: req.ctx.userId });
    return reply.code(201).send(serializeCall(call));
  });

  /** Demo line: press a key as if you were the customer on an automatic call. */
  r.post("/calls/:id/press", { onRequest: [app.member("AGENT")], schema: { tags: ["calls"], params: IdParam, body: z.object({ digit: z.string().regex(/^[0-9*#]$/) }) } }, async (req) => {
    const call = await prisma.call.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!call) throw notFound("Call");
    if (!call.auto || call.provider !== "demo") throw badRequest("Only automatic calls on the Demo line can be answered here");
    if (!["RINGING", "IN_PROGRESS"].includes(call.status)) throw badRequest("This call has ended");
    const res = await handleDigit(call.id, req.body.digit, { userId: req.ctx.userId });
    return { outcome: res.outcome, call: serializeCall(await prisma.call.findUniqueOrThrow({ where: { id: call.id }, include: { contact: true } })) };
  });

  /** Demo line only: pretend a customer is calling, so the ringing screen can be tried. */
  r.post("/calls/simulate-incoming", { onRequest: [app.member("AGENT")], schema: { tags: ["calls"], body: z.object({ phone: z.string().max(30).optional() }).nullish() } }, async (req, reply) => {
    const ws = req.ctx.workspaceId;
    const line = await defaultIntegration(ws, "TELEPHONY");
    if (!line || line.provider !== "demo") throw badRequest("Simulated calls work with the Demo line. Connect it in Store settings, Calling.");
    let from = req.body?.phone;
    if (!from) {
      const withPhone = await prisma.contact.findMany({ where: { workspaceId: ws, phone: { not: null }, deletedAt: null }, select: { phone: true }, take: 20 });
      from = withPhone.length ? withPhone[Math.floor(Math.random() * withPhone.length)].phone! : "01712-345678";
    }
    const call = await logIncoming({ workspaceId: ws, integrationId: line.id, provider: "demo", externalId: null, from, to: credsOf(line).number || "Shop line" });
    return reply.code(201).send(serializeCall(call));
  });
}

/** Provider webhooks (Twilio and the like). Public, checked with the provider's signature. */
export async function voiceWebhookRoutes(app: FastifyInstance) {
  const fullUrl = (req: FastifyRequest) => `${env.PUBLIC_URL.replace(/\/$/, "")}${req.url.startsWith("/") ? req.url : `/${req.url}`}`;
  const paramsOf = (req: FastifyRequest) => Object.fromEntries(Object.entries({ ...((req.query as object) ?? {}), ...((req.body as object) ?? {}) }).map(([k, v]) => [k, String(v)])) as Record<string, string>;
  // Signatures cover the POST body only; the query string is part of the URL.
  const bodyOf = (req: FastifyRequest) => Object.fromEntries(Object.entries((req.body as object) ?? {}).map(([k, v]) => [k, String(v)])) as Record<string, string>;

  async function load(req: FastifyRequest<{ Params: { integrationId: string } }>) {
    const line = await prisma.integration.findUnique({ where: { id: req.params.integrationId } });
    if (!line || line.kind !== "TELEPHONY" || !phoneProviders.has(line.provider)) throw notFound("Phone line");
    const p = phoneProviders.get(line.provider);
    const creds = credsOf(line);
    p.verifyWebhook?.(creds, { url: fullUrl(req), headers: req.headers, params: bodyOf(req) });
    return { line, p, creds, params: paramsOf(req) };
  }
  const base = (id: string) => `${env.PUBLIC_URL.replace(/\/$/, "")}/api/v1/webhooks/voice/${id}`;

  app.post<{ Params: { integrationId: string } }>("/webhooks/voice/:integrationId/incoming", { schema: { tags: ["webhooks"], hide: true }, config: { rateLimit: false } }, async (req, reply) => {
    const { line, p, creds, params } = await load(req);
    await logIncoming({ workspaceId: line.workspaceId, integrationId: line.id, provider: line.provider, externalId: params.CallSid ?? null, from: params.From ?? "unknown", to: params.To ?? "" });
    const agents = await prisma.membership.findMany({ where: { workspaceId: line.workspaceId, role: { in: ["OWNER", "ADMIN", "AGENT"] } }, select: { userId: true } });
    const out = p.answerIncoming?.(creds, { identities: agents.map((a) => agentIdentity(a.userId)), dialDoneUrl: `${base(line.id)}/status`, statusUrl: `${base(line.id)}/status`, record: creds.record === "yes", greeting: (line.config as any)?.greeting });
    if (!out) return reply.code(204).send();
    return reply.type(out.contentType).send(out.body);
  });

  app.post<{ Params: { integrationId: string } }>("/webhooks/voice/:integrationId/outgoing", { schema: { tags: ["webhooks"], hide: true }, config: { rateLimit: false } }, async (req, reply) => {
    const { line, p, creds, params } = await load(req);
    const to = (params.To ?? "").trim();
    if (!to) throw badRequest("No number to call");
    // Link the provider's call id to the row the browser created with POST /calls.
    const ref = params.CallRef ? await prisma.call.findFirst({ where: { id: params.CallRef, workspaceId: line.workspaceId } }) : null;
    if (ref) await prisma.call.update({ where: { id: ref.id }, data: { externalId: params.CallSid ?? null } });
    else {
      const agentId = userIdFromIdentity(params.From ?? "");
      const contact = await contactByPhone(line.workspaceId, to);
      await prisma.call.create({ data: { workspaceId: line.workspaceId, integrationId: line.id, provider: line.provider, externalId: params.CallSid ?? null, direction: "OUT", status: "RINGING", fromNumber: creds.callerId ?? "", toNumber: to, contactId: contact?.id ?? null, agentId } });
    }
    const out = p.connectOutgoing?.(creds, { to, callerId: creds.callerId, statusUrl: `${base(line.id)}/status`, record: creds.record === "yes" });
    if (!out) return reply.code(204).send();
    return reply.type(out.contentType).send(out.body);
  });

  // Automatic confirmation calls (Twilio): read the order, take the keypress, follow the call status.
  app.post<{ Params: { integrationId: string; callId: string } }>("/webhooks/voice/:integrationId/auto/:callId/start", { schema: { tags: ["webhooks"], hide: true }, config: { rateLimit: false } }, async (req, reply) => {
    await load(req);
    return reply.type("text/xml").send(await startTwiml(req.params.callId));
  });
  app.post<{ Params: { integrationId: string; callId: string } }>("/webhooks/voice/:integrationId/auto/:callId/gather", { schema: { tags: ["webhooks"], hide: true }, config: { rateLimit: false } }, async (req, reply) => {
    const { params } = await load(req);
    const res = await handleDigit(req.params.callId, String(params.Digits ?? ""));
    return reply.type("text/xml").send(res.twiml);
  });
  app.post<{ Params: { integrationId: string; callId: string } }>("/webhooks/voice/:integrationId/auto/:callId/status", { schema: { tags: ["webhooks"], hide: true }, config: { rateLimit: false } }, async (req, reply) => {
    const { p, params } = await load(req);
    const ev = p.parseStatus?.({ url: fullUrl(req), headers: req.headers, params });
    if (ev) await autoCallStatus(req.params.callId, ev.status, ev.durationSec, params.AnsweredBy);
    return reply.type("text/xml").send('<?xml version="1.0" encoding="UTF-8"?><Response/>');
  });

  app.post<{ Params: { integrationId: string } }>("/webhooks/voice/:integrationId/status", { schema: { tags: ["webhooks"], hide: true }, config: { rateLimit: false } }, async (req, reply) => {
    const { line, p, params } = await load(req);
    const ev = p.parseStatus?.({ url: fullUrl(req), headers: req.headers, params });
    if (ev) {
      const call = await prisma.call.findFirst({ where: { workspaceId: line.workspaceId, externalId: ev.externalId } });
      // The agent who picked up is the <Client> leg that reported "answered".
      const agentId = params.To?.startsWith("client:") ? userIdFromIdentity(params.To) : undefined;
      if (call) await updateCallStatus(call.id, ev.status, { durationSec: ev.durationSec, recordingUrl: ev.recordingUrl, agentId });
    }
    // Twilio expects TwiML from a Dial action; an empty response ends the call.
    return reply.type("text/xml").send('<?xml version="1.0" encoding="UTF-8"?><Response/>');
  });
}
