import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, forbidden, notFound } from "../lib/errors.ts";
import { fetchAudio, transcribeMessage, transcribeProvider } from "../services/transcribe.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { enqueue } from "../lib/queue.ts";
import { randomToken } from "../lib/crypto.ts";
import { queueReply, ingestMessage, systemNote } from "../services/inbox.ts";
import { upsertLead } from "../services/leads.ts";
import { buildReplyContext } from "../ai/context.ts";
import { ai } from "../ai/provider.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { ChannelType } from "../generated/prisma/enums.ts";
import { IdParam, initialsOf } from "./_shared.ts";
import { REASON_KEYS, assertReason, linkOrder, ordersForConversation, unlinkOrder } from "../services/orderLinks.ts";
import { TAG_COLORS, createTag, deleteTag, listTags, updateTag } from "../services/tags.ts";

const listInclude = { contact: true, channel: true } satisfies Prisma.ConversationInclude;
type ConvRow = Prisma.ConversationGetPayload<{ include: typeof listInclude }>;

function windowLeft(c: { windowExpiresAt: Date | null; channel: { type: string } }) {
  if (!c.windowExpiresAt || c.channel.type !== "WHATSAPP") return null;
  const ms = c.windowExpiresAt.getTime() - Date.now();
  if (ms <= 0) return { closed: true, label: "Closed", secondsLeft: 0 };
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return { closed: false, label: `${h}h ${m}m`, secondsLeft: Math.floor(ms / 1000) };
}

const row = (c: ConvRow) => ({
  id: c.id,
  name: c.contact.name,
  initials: initialsOf(c.contact.name),
  avatarUrl: c.contact.avatarUrl,
  contactId: c.contactId,
  channel: c.channel.type,
  channelId: c.channelId,
  page: c.channel.name,
  label: c.label,
  tags: c.tags,
  unread: c.unreadCount,
  awaiting: c.awaitingHuman,
  ai: c.aiActive,
  assigneeId: c.assigneeId,
  status: c.status,
  lastMessageAt: c.lastMessageAt,
  lastMessagePreview: c.lastMessagePreview,
  window: windowLeft(c),
});

export default async function conversationRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** Inbox list. Filters match the prototype tabs: all, unread, awaiting, orders. Cursor pagination. */
  r.get(
    "/conversations",
    {
      onRequest: [app.member()],
      schema: {
        tags: ["inbox"],
        querystring: z.object({
          filter: z.enum(["all", "unread", "awaiting", "orders"]).default("all"),
          q: z.string().optional(),
          channel: z.enum(ChannelType).optional(),
          channelId: z.string().optional().describe("One page, number or account"),
          label: z.enum(["CUSTOMER", "LEAD", "ORDER"]).optional(),
          tag: z.string().optional(),
          assignee: z.string().optional().describe("user id, or 'me'"),
          cursor: z.string().optional(),
          limit: z.coerce.number().min(1).max(100).default(30),
        }),
      },
    },
    async (req) => {
      const { filter, q, channel, channelId, label, tag, assignee, cursor, limit } = req.query;
      const ws = req.ctx.workspaceId;
      // "Only chats assigned to them": the member sees their own chats plus the ones nobody has picked up yet.
      const mine: Prisma.ConversationWhereInput = req.ctx.perms.flags.onlyAssignedChats ? { OR: [{ assigneeId: req.ctx.userId }, { assigneeId: null }] } : {};
      const where: Prisma.ConversationWhereInput = {
        workspaceId: ws,
        contact: { deletedAt: null },
        AND: [mine],
        ...(filter === "unread" ? { unreadCount: { gt: 0 } } : {}),
        ...(filter === "awaiting" ? { awaitingHuman: true } : {}),
        ...(filter === "orders" ? { label: "ORDER" } : {}),
        ...(channel ? { channel: { type: channel } } : {}),
        ...(channelId ? { channelId } : {}),
        ...(label ? { label } : {}),
        ...(tag ? { tags: { has: tag } } : {}),
        ...(assignee ? { assigneeId: assignee === "me" ? req.ctx.userId : assignee } : {}),
        ...(q
          ? {
              OR: [
                { contact: { name: { contains: q, mode: "insensitive" } } },
                { contact: { phone: { contains: q } } },
                { lastMessagePreview: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      };
      const rows = await prisma.conversation.findMany({
        where,
        include: listInclude,
        orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }],
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      const [all, unread, awaiting, orders] = await Promise.all([
        prisma.conversation.count({ where: { workspaceId: ws, contact: { deletedAt: null }, ...mine } }),
        prisma.conversation.count({ where: { workspaceId: ws, contact: { deletedAt: null }, ...mine, unreadCount: { gt: 0 } } }),
        prisma.conversation.count({ where: { workspaceId: ws, contact: { deletedAt: null }, ...mine, awaitingHuman: true } }),
        prisma.conversation.count({ where: { workspaceId: ws, contact: { deletedAt: null }, ...mine, label: "ORDER" } }),
      ]);
      return {
        items: rows.slice(0, limit).map(row),
        nextCursor: rows.length > limit ? rows[limit - 1].id : null,
        counts: { all, unread, awaiting, orders },
      };
    },
  );

  /** One conversation with everything the details panel needs (Contact 360, insight, assignee). */
  r.get("/conversations/:id", { onRequest: [app.member()], schema: { tags: ["inbox"], params: IdParam } }, async (req) => {
    const c = await prisma.conversation.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, include: listInclude });
    if (!c) throw notFound("Conversation");
    if (req.ctx.perms.flags.onlyAssignedChats && c.assigneeId && c.assigneeId !== req.ctx.userId) throw forbidden("This chat is assigned to someone else");
    const [messages, orders, notes] = await Promise.all([
      prisma.message.count({ where: { conversation: { contactId: c.contactId }, deletedAt: null, senderType: { not: "SYSTEM" } } }),
      prisma.order.count({ where: { contactId: c.contactId, deletedAt: null, status: { notIn: ["CANCELLED"] } } }),
      prisma.note.findMany({ where: { contactId: c.contactId, workspaceId: req.ctx.workspaceId }, orderBy: { createdAt: "desc" }, take: 20 }),
    ]);
    const k = c.contact;
    return {
      ...row(c),
      handoffReason: c.handoffReason,
      contact: {
        id: k.id,
        name: k.name,
        phone: k.phone,
        email: k.email,
        address: k.address,
        source: k.source,
        firstContactAt: k.firstContactAt,
        messages,
        orders,
        lifetimePaisa: k.lifetimePaisa,
        tags: k.tags,
        insight: k.insight,
        insightAt: k.insightAt,
      },
      notes,
    };
  });

  /** AI on/off, assign, tags, label (Customer, Lead, Order), status. */
  r.patch(
    "/conversations/:id",
    {
      onRequest: [app.member("AGENT")],
      schema: {
        tags: ["inbox"],
        params: IdParam,
        body: z.object({
          aiActive: z.boolean().optional(),
          assigneeId: z.string().nullable().optional(),
          tags: z.array(z.string()).optional(),
          label: z.enum(["CUSTOMER", "LEAD", "ORDER"]).optional(),
          status: z.enum(["OPEN", "CLOSED"]).optional(),
        }),
      },
    },
    async (req) => {
      const c = await prisma.conversation.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
      if (!c) throw notFound("Conversation");
      if (req.body.assigneeId) {
        const m = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: req.body.assigneeId, workspaceId: req.ctx.workspaceId } } });
        if (!m) throw badRequest("That person is not in this workspace");
      }
      const data: Prisma.ConversationUpdateInput = { ...req.body };
      if (req.body.aiActive === true) Object.assign(data, { awaitingHuman: false, handoffReason: null });
      const updated = await prisma.conversation.update({ where: { id: c.id }, data, include: listInclude });
      emitToWorkspace(req.ctx.workspaceId, "conversation.updated", row(updated));
      return row(updated);
    },
  );

  r.post("/conversations/:id/read", { onRequest: [app.member()], schema: { tags: ["inbox"], params: IdParam } }, async (req) => {
    const res = await prisma.conversation.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, data: { unreadCount: 0 } });
    if (!res.count) throw notFound("Conversation");
    emitToWorkspace(req.ctx.workspaceId, "conversation.updated", { id: req.params.id, unreadCount: 0 });
    return { ok: true };
  });

  /** Messages, newest page first; pass `before` (a message id) to load older ones. Returned oldest to newest. */
  r.get(
    "/conversations/:id/messages",
    { onRequest: [app.member()], schema: { tags: ["inbox"], params: IdParam, querystring: z.object({ before: z.string().optional(), limit: z.coerce.number().min(1).max(100).default(50) }) } },
    async (req) => {
      const c = await prisma.conversation.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
      if (!c) throw notFound("Conversation");
      const rows = await prisma.message.findMany({
        where: { conversationId: c.id, deletedAt: null },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: req.query.limit + 1,
        ...(req.query.before ? { cursor: { id: req.query.before }, skip: 1 } : {}),
        include: { order: { include: { items: true } } },
      });
      const page = rows.slice(0, req.query.limit).reverse();
      return {
        items: page.map((m) => ({
          id: m.id,
          from: m.senderType.toLowerCase(),
          direction: m.direction,
          type: m.type,
          text: m.text,
          lang: m.lang,
          media: m.media,
          meta: m.meta,
          status: m.deliveryStatus,
          error: m.error,
          authorId: m.authorId,
          latencyMs: m.aiLatencyMs,
          draft: Boolean((m.meta as any)?.draft),
          order: m.order
            ? { id: m.order.id, number: m.order.number, status: m.order.status, totalPaisa: m.order.totalPaisa, courier: m.order.courierProvider, trackingCode: m.order.trackingCode, items: m.order.items.map((i) => ({ name: i.name, quantity: i.quantity })) }
            : null,
          createdAt: m.createdAt,
        })),
        olderCursor: rows.length > req.query.limit ? page[0]?.id ?? null : null,
        /** Which speech-to-text service the Transcribe button uses: openai, deepgram, or demo (no key set). */
        transcriber: transcribeProvider(),
      };
    },
  );

  /** A person replies. Like the prototype, replying pauses the AI for this conversation. */
  r.post(
    "/conversations/:id/messages",
    { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], params: IdParam, body: z.object({ text: z.string().min(1).max(4000), idempotencyKey: z.string().max(100).optional(), keepAi: z.boolean().default(false) }) } },
    async (req, reply) => {
      const c = await prisma.conversation.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
      if (!c) throw notFound("Conversation");
      const message = await queueReply({
        workspaceId: req.ctx.workspaceId,
        conversationId: c.id,
        text: req.body.text,
        senderType: "HUMAN",
        authorId: req.ctx.userId,
        idempotencyKey: req.body.idempotencyKey ? `${req.ctx.userId}:${req.body.idempotencyKey}` : undefined,
      });
      let aiPaused = false;
      if (c.aiActive && !req.body.keepAi) {
        await prisma.conversation.update({ where: { id: c.id }, data: { aiActive: false, awaitingHuman: false, assigneeId: c.assigneeId ?? req.ctx.userId } });
        aiPaused = true;
        emitToWorkspace(req.ctx.workspaceId, "conversation.updated", { id: c.id, aiActive: false, awaitingHuman: false });
      } else if (c.awaitingHuman) {
        await prisma.conversation.update({ where: { id: c.id }, data: { awaitingHuman: false } });
      }
      return reply.code(201).send({ message, aiPaused });
    },
  );

  /** Suggested replies shown above the composer when the AI is paused. */
  r.get("/conversations/:id/suggestions", { onRequest: [app.member()], schema: { tags: ["inbox"], params: IdParam } }, async (req) => {
    const c = await prisma.conversation.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!c) throw notFound("Conversation");
    const built = await buildReplyContext(c.id);
    if (!built) return { items: [] };
    // Ask for a reply as if no handoff rules applied: a person reviews it before sending.
    const ctx = { ...built.ctx, settings: { ...built.ctx.settings, handoffOnComplaint: false, handoffOnDiscount: false, handoffOnRefund: false, handoffWhenUnsure: false } };
    try {
      const { decision } = await ai.reply(ctx);
      const items = [decision.reply].filter(Boolean).map((text) => ({ text, lang: decision.language }));
      return { items };
    } catch {
      return { items: [] };
    }
  });

  /** Quick action "+ Lead" in the composer row. */
  r.post("/conversations/:id/lead", { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], params: IdParam, body: z.object({ note: z.string().optional() }).nullish() } }, async (req) => {
    const c = await prisma.conversation.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, include: { channel: true, contact: true } });
    if (!c) throw notFound("Conversation");
    const { lead, created } = await upsertLead({ workspaceId: req.ctx.workspaceId, contactId: c.contactId, conversationId: c.id, channelType: c.channel.type, source: c.contact.source, note: req.body?.note ?? c.lastMessagePreview, ownerId: req.ctx.userId });
    // Someone who already ordered stays an order customer; everyone else becomes a lead.
    if (c.label === "CUSTOMER") {
      const updated = await prisma.conversation.update({ where: { id: c.id }, data: { label: "LEAD" }, include: listInclude });
      emitToWorkspace(req.ctx.workspaceId, "conversation.updated", row(updated));
    }
    return { lead, created };
  });

  // ---- orders attached to this chat ----
  r.get("/conversations/:id/orders", { onRequest: [app.member()], schema: { tags: ["inbox"], params: IdParam } }, async (req) => ordersForConversation(req.ctx.workspaceId, req.params.id));

  r.post(
    "/conversations/:id/orders",
    {
      onRequest: [app.member("AGENT")],
      schema: { tags: ["inbox"], params: IdParam, body: z.object({ orderId: z.string().optional(), number: z.coerce.number().int().optional(), reason: z.enum(REASON_KEYS).default("other"), note: z.string().max(300).optional() }) },
    },
    async (req) => {
      const b = req.body;
      const o = b.orderId
        ? await prisma.order.findFirst({ where: { id: b.orderId, workspaceId: req.ctx.workspaceId, deletedAt: null } })
        : b.number
          ? await prisma.order.findFirst({ where: { number: b.number, workspaceId: req.ctx.workspaceId, deletedAt: null } })
          : null;
      if (!o) throw notFound("Order");
      return linkOrder(req.ctx.workspaceId, o.id, req.params.id, assertReason(b.reason), { type: "HUMAN", id: req.ctx.userId }, b.note);
    },
  );

  r.delete("/conversations/:id/orders/:orderId", { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], params: IdParam.extend({ orderId: z.string() }) } }, async (req) =>
    unlinkOrder(req.ctx.workspaceId, req.params.orderId, req.params.id, { type: "HUMAN", id: req.ctx.userId }),
  );

  // ---- tags ----
  r.get("/tags", { onRequest: [app.member()], schema: { tags: ["inbox"] } }, async (req) => listTags(req.ctx.workspaceId));
  r.post("/tags", { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], body: z.object({ name: z.string().min(1).max(40), color: z.enum(TAG_COLORS).default("gray") }) } }, async (req, reply) =>
    reply.code(201).send(await createTag(req.ctx.workspaceId, req.body.name, req.body.color)),
  );
  r.patch("/tags/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["inbox"], params: IdParam, body: z.object({ name: z.string().min(1).max(40).optional(), color: z.enum(TAG_COLORS).optional(), sort: z.number().int().min(0).optional() }) } }, async (req) =>
    updateTag(req.ctx.workspaceId, req.params.id, req.body),
  );
  r.delete("/tags/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["inbox"], params: IdParam } }, async (req) => deleteTag(req.ctx.workspaceId, req.params.id));

  // ---- message actions ----
  /** Turn a customer's voice message into text, shown under the recording. */
  r.post("/messages/:id/transcribe", { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], params: IdParam, body: z.object({ again: z.boolean().optional() }).nullish() } }, async (req) =>
    transcribeMessage(req.ctx.workspaceId, req.params.id, req.ctx.userId, !!req.body?.again),
  );

  /** The voice recording itself, streamed through the backend because WhatsApp and Telegram links need the page token. */
  r.get("/messages/:id/audio", { onRequest: [app.member()], schema: { tags: ["inbox"], params: IdParam } }, async (req, reply) => {
    const m = await prisma.message.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!m) throw notFound("Message");
    const audio = await fetchAudio(m);
    return reply.type(audio.mime).header("cache-control", "private, max-age=3600").send(audio.bytes);
  });

  r.post("/messages/:id/retry", { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], params: IdParam } }, async (req) => {
    const m = await prisma.message.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!m) throw notFound("Message");
    if (m.deliveryStatus !== "FAILED") throw badRequest("Only failed messages can be retried");
    await prisma.message.update({ where: { id: m.id }, data: { deliveryStatus: "PENDING", error: null } });
    await enqueue("outbound", { messageId: m.id });
    return { ok: true };
  });

  /** Approval mode: the AI drafts, a person approves (optionally editing the text). */
  r.post("/messages/:id/approve", { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], params: IdParam, body: z.object({ text: z.string().min(1).optional() }).nullish() } }, async (req) => {
    const m = await prisma.message.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!m || !(m.meta as any)?.draft) throw notFound("Draft");
    const meta = { ...(m.meta as any), draft: false, approvedBy: req.ctx.userId };
    const updated = await prisma.message.update({ where: { id: m.id }, data: { text: req.body?.text ?? m.text, meta, createdAt: new Date() } });
    await prisma.conversation.update({ where: { id: m.conversationId }, data: { lastMessageAt: updated.createdAt, lastMessagePreview: updated.text?.slice(0, 140), unreadCount: 0 } });
    await enqueue("outbound", { messageId: m.id });
    emitToWorkspace(req.ctx.workspaceId, "message.updated", { conversationId: m.conversationId, message: updated });
    return updated;
  });

  r.delete("/messages/:id/draft", { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], params: IdParam } }, async (req) => {
    const m = await prisma.message.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!m || !(m.meta as any)?.draft) throw notFound("Draft");
    await prisma.message.update({ where: { id: m.id }, data: { deletedAt: new Date() } });
    return { ok: true };
  });

  /** Thumbs up / down on an AI reply; feeds the evaluation set. */
  r.post("/messages/:id/feedback", { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], params: IdParam, body: z.object({ value: z.union([z.literal(1), z.literal(-1)]) }) } }, async (req) => {
    const m = await prisma.message.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId, senderType: "AI" } });
    if (!m) throw notFound("AI message");
    const trigger = m.idempotencyKey?.startsWith("ai-") ? m.idempotencyKey.slice(3) : null;
    const res = await prisma.aiReplyLog.updateMany({ where: { workspaceId: req.ctx.workspaceId, messageId: trigger ?? "-" }, data: { feedback: req.body.value } });
    return { ok: true, updated: res.count };
  });

  /**
   * Development helper behind the prototype's "Simulate a customer" button:
   * pushes a customer message into a conversation through the normal inbound pipeline (AI included).
   */
  r.post("/conversations/:id/simulate", { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], params: IdParam, body: z.object({ text: z.string().min(1) }) } }, async (req, reply) => {
    const c = await prisma.conversation.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, include: { channel: true, contact: { include: { identities: true } } } });
    if (!c) throw notFound("Conversation");
    const identity = c.contact.identities.find((i) => i.channelType === c.channel.type);
    const res = await ingestMessage({
      kind: "message",
      channelType: c.channel.type,
      channelExternalId: c.channel.externalId,
      externalMessageId: `sim_${randomToken(8)}`,
      threadId: c.externalThreadId ?? identity?.externalUserId ?? "sim",
      sender: { externalUserId: identity?.externalUserId ?? `sim_${c.contactId}` },
      text: req.body.text,
      timestamp: Date.now(),
      replyWindowHours: c.channel.type === "WHATSAPP" ? 24 : undefined,
    });
    return reply.code(201).send(res);
  });

  /** Hand back to the AI after a person is done. */
  r.post("/conversations/:id/resume-ai", { onRequest: [app.member("AGENT")], schema: { tags: ["inbox"], params: IdParam } }, async (req) => {
    const c = await prisma.conversation.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!c) throw notFound("Conversation");
    await prisma.conversation.update({ where: { id: c.id }, data: { aiActive: true, awaitingHuman: false, handoffReason: null } });
    await systemNote(req.ctx.workspaceId, c.id, "AI is answering this conversation again.");
    emitToWorkspace(req.ctx.workspaceId, "conversation.updated", { id: c.id, aiActive: true, awaitingHuman: false });
    return { ok: true };
  });
}
