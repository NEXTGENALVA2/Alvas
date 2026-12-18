import { autoTranscribe } from "./transcribe.ts";
import { prisma } from "../lib/prisma.ts";
import { emitToRoom, emitToWorkspace } from "../lib/realtime.ts";
import { enqueue } from "../lib/queue.ts";
import { addUsage } from "../lib/usage.ts";
import { detectLang } from "../lib/lang.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { adapterFor } from "../channels/index.ts";
import type { InboundMessage } from "../channels/types.ts";
import type { Message } from "../generated/prisma/client.ts";
import type { SenderType } from "../generated/prisma/enums.ts";
import { runMessageAutomation } from "./automation.ts";

const SOURCE_LABEL: Record<string, string> = {
  MESSENGER: "Facebook page",
  INSTAGRAM: "Instagram",
  WHATSAPP: "WhatsApp",
  TELEGRAM: "Telegram",
  WEB: "Website chat",
};

const preview = (m: { text?: string | null; type: string }) => (m.type === "TEXT" ? (m.text ?? "").slice(0, 140) : m.text ?? `[${m.type.toLowerCase()}]`);

/** Store one customer message, update the conversation and wake the AI. Safe to call twice for the same event. */
export async function ingestMessage(ev: InboundMessage): Promise<{ messageId: string; conversationId: string } | null> {
  const channel = await prisma.channel.findUnique({ where: { type_externalId: { type: ev.channelType, externalId: ev.channelExternalId } } });
  if (!channel || channel.status === "DISCONNECTED") return null;
  const workspaceId = channel.workspaceId;

  const dupe = await prisma.message.findUnique({ where: { channelId_externalId: { channelId: channel.id, externalId: ev.externalMessageId } } });
  if (dupe) return { messageId: dupe.id, conversationId: dupe.conversationId };

  // Contact: one per person per workspace, found through the channel identity.
  const identity = await prisma.contactIdentity.findUnique({
    where: { channelType_externalUserId: { channelType: ev.channelType, externalUserId: ev.sender.externalUserId } },
    include: { contact: true },
  });
  let contact = identity?.contact && identity.contact.workspaceId === workspaceId ? identity.contact : null;
  if (!contact) {
    const source = ev.referral?.adTitle ? `${SOURCE_LABEL[ev.channelType]} ad, ${ev.referral.adTitle}` : SOURCE_LABEL[ev.channelType];
    contact = await prisma.contact.create({
      data: {
        workspaceId,
        name: ev.sender.name ?? `${SOURCE_LABEL[ev.channelType]} visitor ${ev.sender.externalUserId.slice(-4)}`,
        phone: ev.sender.phone,
        source,
        firstContactAt: new Date(ev.timestamp),
        identities: identity ? undefined : { create: { channelType: ev.channelType, externalUserId: ev.sender.externalUserId } },
      },
    });
  }

  const text = ev.text?.trim() || null;
  const type = text ? "TEXT" : ev.attachments?.[0]?.type === "image" ? "IMAGE" : ev.attachments?.[0]?.type === "audio" ? "AUDIO" : ev.attachments?.length ? "FILE" : "TEXT";
  const windowExpiresAt = ev.replyWindowHours ? new Date(ev.timestamp + ev.replyWindowHours * 3600_000) : null;

  const conversation = await prisma.conversation.upsert({
    where: { channelId_contactId: { channelId: channel.id, contactId: contact.id } },
    create: { workspaceId, channelId: channel.id, contactId: contact.id, externalThreadId: ev.threadId, aiActive: true },
    update: { externalThreadId: ev.threadId },
  });

  let message: Message;
  try {
    message = await prisma.message.create({
      data: {
        workspaceId,
        conversationId: conversation.id,
        channelId: channel.id,
        direction: "IN",
        senderType: "CUSTOMER",
        type,
        text,
        lang: text ? detectLang(text) : null,
        media: ev.attachments?.length ? (ev.attachments as any) : undefined,
        meta: ev.referral ? ({ referral: ev.referral } as any) : undefined,
        externalId: ev.externalMessageId,
        deliveryStatus: "RECEIVED",
        createdAt: new Date(ev.timestamp),
      },
    });
  } catch (e: any) {
    if (e?.code === "P2002") return null; // a parallel delivery of the same event won the race
    throw e;
  }

  const updated = await prisma.conversation.update({
    where: { id: conversation.id },
    data: {
      lastMessageAt: message.createdAt,
      lastMessagePreview: preview(message),
      unreadCount: { increment: 1 },
      status: "OPEN",
      ...(windowExpiresAt ? { windowExpiresAt } : {}),
    },
  });
  await addUsage(workspaceId, { messages: 1 });

  emitToWorkspace(workspaceId, "message.created", { conversationId: conversation.id, message });
  emitToWorkspace(workspaceId, "conversation.updated", { id: updated.id, unreadCount: updated.unreadCount, lastMessageAt: updated.lastMessageAt, lastMessagePreview: updated.lastMessagePreview });

  // Automation rules (welcome, away message, keywords) run first and cost no AI credits.
  const isNew = (await prisma.message.count({ where: { conversationId: conversation.id, direction: "IN" } })) === 1;
  let stopAi = false;
  try {
    ({ stopAi } = await runMessageAutomation({ conversationId: conversation.id, message, isNew }));
  } catch (err: any) {
    console.warn("[automation] message rules failed", err?.message ?? err);
  }
  // Voice messages: transcribe first (when turned on) so the AI can read what was said.
  await autoTranscribe(workspaceId, message);
  const fresh = stopAi ? await prisma.conversation.findUnique({ where: { id: conversation.id } }) : updated;
  if (!stopAi && fresh && fresh.aiActive && !fresh.awaitingHuman) {
    // Small debounce: customers often send two or three short messages in a row.
    await enqueue("ai-reply", { conversationId: conversation.id, triggerMessageId: message.id }, { delay: 1200, jobId: `ai-${message.id}` });
  }
  return { messageId: message.id, conversationId: conversation.id };
}

/** Queue a reply from the AI, a person, or the system. The outbound worker sends it. */
export async function queueReply(input: {
  workspaceId: string;
  conversationId: string;
  text: string;
  senderType: Exclude<SenderType, "CUSTOMER">;
  authorId?: string | null;
  aiLatencyMs?: number;
  idempotencyKey?: string;
  draft?: boolean;
  meta?: Record<string, unknown>;
}) {
  const conv = await prisma.conversation.findFirst({ where: { id: input.conversationId, workspaceId: input.workspaceId }, include: { channel: true } });
  if (!conv) throw notFound("Conversation");
  if (input.idempotencyKey) {
    const existing = await prisma.message.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return existing;
  }
  if (!input.draft && conv.windowExpiresAt && conv.windowExpiresAt < new Date() && conv.channel.type === "WHATSAPP") {
    throw badRequest("The 24-hour WhatsApp window is closed. Only an approved template can reach this customer now.");
  }
  const message = await prisma.message.create({
    data: {
      workspaceId: input.workspaceId,
      conversationId: conv.id,
      channelId: conv.channelId,
      direction: "OUT",
      senderType: input.senderType,
      text: input.text,
      lang: detectLang(input.text),
      authorId: input.authorId ?? null,
      aiLatencyMs: input.aiLatencyMs,
      idempotencyKey: input.idempotencyKey,
      deliveryStatus: "PENDING",
      meta: { ...(input.meta ?? {}), ...(input.draft ? { draft: true } : {}) } as any,
    },
  });
  if (!input.draft) {
    await prisma.conversation.update({
      where: { id: conv.id },
      data: { lastMessageAt: message.createdAt, lastMessagePreview: preview(message), unreadCount: 0 },
    });
    await enqueue("outbound", { messageId: message.id });
  }
  emitToWorkspace(input.workspaceId, "message.created", { conversationId: conv.id, message });
  return message;
}

/** Outbound worker: send through the channel and record delivery. */
export async function sendQueuedMessage(messageId: string) {
  const message = await prisma.message.findUnique({ where: { id: messageId }, include: { conversation: { include: { channel: true } } } });
  if (!message || message.deliveryStatus !== "PENDING") return;
  const conv = message.conversation;
  try {
    const res = await adapterFor(conv.channel).sendMessage(conv.channel, conv.externalThreadId ?? "", message.text ?? "");
    const updated = await prisma.message.update({ where: { id: message.id }, data: { deliveryStatus: "SENT", externalId: res.externalId ?? null } });
    emitToWorkspace(message.workspaceId, "message.updated", { conversationId: conv.id, message: updated });
    if (conv.channel.type === "WEB") widgetEmit(conv.id, updated);
  } catch (err: any) {
    const updated = await prisma.message.update({ where: { id: message.id }, data: { deliveryStatus: "FAILED", error: String(err?.message ?? err).slice(0, 500) } });
    emitToWorkspace(message.workspaceId, "message.updated", { conversationId: conv.id, message: updated });
    throw err;
  }
}

/** System note inside the thread ("AI paused and handed this to a person: ..."). */
export async function systemNote(workspaceId: string, conversationId: string, text: string) {
  const message = await prisma.message.create({
    data: { workspaceId, conversationId, direction: "OUT", senderType: "SYSTEM", type: "SYSTEM", text, deliveryStatus: "SENT" },
  });
  emitToWorkspace(workspaceId, "message.created", { conversationId, message });
  return message;
}

// ---- website widget push: the widget joins room widget:<conversationId> ----
export function widgetEmit(conversationId: string, message: Message) {
  emitToRoom(`widget:${conversationId}`, "message", { id: message.id, from: message.senderType, text: message.text, at: message.createdAt });
}
