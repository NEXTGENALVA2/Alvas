import { prisma } from "../lib/prisma.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { notify } from "../lib/notify.ts";
import { addUsage, creditsLeft } from "../lib/usage.ts";
import { isEmojiOnly } from "../lib/lang.ts";
import { queueReply, systemNote } from "../services/inbox.ts";
import { upsertLead } from "../services/leads.ts";
import { createOrder, bookCourier } from "../services/orders.ts";
import { ai } from "./provider.ts";
import { buildReplyContext, loadCatalog, loadSettings, loadZones } from "./context.ts";
import { containsAvoidedWord, findUnknownAmounts } from "./guardrails.ts";
import { PROMPT_VERSION } from "./prompts.ts";
import type { ReplyDecision } from "./types.ts";

async function handoff(workspaceId: string, conversationId: string, reason: string) {
  const conv = await prisma.conversation.update({ where: { id: conversationId }, data: { aiActive: false, awaitingHuman: true, handoffReason: reason }, include: { contact: true } });
  await systemNote(workspaceId, conversationId, `AI paused and handed this to a person: ${reason}.`);
  emitToWorkspace(workspaceId, "conversation.updated", { id: conversationId, aiActive: false, awaitingHuman: true, handoffReason: reason });
  await notify(workspaceId, { type: "handoff", title: `${conv.contact.name} needs a person`, body: reason, link: `/messages/${conversationId}` });
}

/**
 * ai-reply job: decide and send the AI's answer to the newest customer message.
 * The model proposes; this function validates and executes (lead, order, courier, handoff).
 */
export async function runAiReply({ conversationId, triggerMessageId }: { conversationId: string; triggerMessageId: string }) {
  const started = Date.now();
  const conv = await prisma.conversation.findUnique({ where: { id: conversationId }, include: { channel: true } });
  if (!conv || !conv.aiActive || conv.awaitingHuman) return;
  const workspaceId = conv.workspaceId;

  // Only answer the newest customer message; earlier jobs in a burst step aside.
  const newest = await prisma.message.findFirst({ where: { conversationId, senderType: "CUSTOMER" }, orderBy: { createdAt: "desc" } });
  if (!newest || newest.id !== triggerMessageId) return;
  const answered = await prisma.message.findFirst({ where: { conversationId, senderType: { in: ["AI", "HUMAN"] }, createdAt: { gt: newest.createdAt } } });
  if (answered) return;

  const settings = await loadSettings(workspaceId);
  if (settings.mode === "OFF") return;
  if (!newest.text || isEmojiOnly(newest.text)) return;

  // Keyword rules run first and cost no AI credits.
  const rules = await prisma.automationRule.findMany({ where: { workspaceId, enabled: true }, orderBy: { position: "asc" } });
  const lower = newest.text.toLowerCase();
  const rule = rules.find((r) => r.keywords.some((k) => lower.includes(k.toLowerCase())));
  if (rule) {
    if (rule.addTag) await prisma.conversation.update({ where: { id: conversationId }, data: { tags: { push: rule.addTag } } });
    if (rule.handoff) return handoff(workspaceId, conversationId, `rule "${rule.name}" matched`);
    if (rule.replyText) {
      await queueReply({ workspaceId, conversationId, text: rule.replyText, senderType: "AI", aiLatencyMs: Date.now() - started, idempotencyKey: `ai-${triggerMessageId}`, meta: { rule: rule.id } });
      return;
    }
  }

  const credits = await creditsLeft(workspaceId);
  if (credits.left <= 0) {
    await notify(workspaceId, { type: "credits", title: "AI credits used up", body: "The AI stopped replying. Add credits or raise the limit in billing." });
    return handoff(workspaceId, conversationId, "AI credits used up for this month");
  }

  const built = await buildReplyContext(conversationId);
  if (!built) return;
  const { ctx, contactId } = built;

  let decision: ReplyDecision;
  let usage;
  try {
    ({ decision, usage } = await ai.reply(ctx));
  } catch (err: any) {
    console.error("[ai-reply] provider failed", err?.message ?? err);
    return handoff(workspaceId, conversationId, "the AI could not answer");
  }
  const latencyMs = Date.now() - started;
  await prisma.aiReplyLog.create({
    data: { workspaceId, conversationId, messageId: triggerMessageId, kind: "reply", model: usage.model, promptVersion: PROMPT_VERSION, intent: decision.intent, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, latencyMs, credits: 1 },
  });
  await addUsage(workspaceId, { aiCredits: 1 });

  // ---- guardrails ----
  if (decision.handoff) return handoff(workspaceId, conversationId, decision.handoffReason || decision.intent.replace("_", " "));
  if (settings.handoffWhenUnsure && decision.confidence < 0.5) return handoff(workspaceId, conversationId, "the AI is not sure of the answer");
  const unknown = findUnknownAmounts(decision.reply, ctx);
  if (unknown.length) return handoff(workspaceId, conversationId, `the AI quoted ${unknown.map((n) => "৳" + n).join(", ")}, which is not in the catalog`);
  const avoided = containsAvoidedWord(decision.reply, settings.wordsToAvoid);
  if (avoided) return handoff(workspaceId, conversationId, `the reply used an avoided word ("${avoided}")`);

  // ---- tools: the backend validates and executes ----
  if (decision.lead.capture && !decision.order.place) {
    const { created } = await upsertLead({ workspaceId, contactId, conversationId, channelType: conv.channel.type, source: ctx.adContext ?? conv.channel.name, note: decision.lead.note });
    if (created) await notify(workspaceId, { type: "lead", title: `New lead: ${ctx.contact.name}`, body: decision.lead.note ?? undefined, link: "/leads" });
  }

  let orderNote: string | undefined;
  if (decision.order.place) {
    const o = decision.order;
    if (!o.items.length || !o.customerName || !o.phone || !o.address) {
      return handoff(workspaceId, conversationId, "the AI tried to place an order without full details");
    }
    try {
      const items = await Promise.all(
        o.items.map(async (it) => {
          const p = await prisma.product.findFirst({ where: { workspaceId, sku: it.sku }, include: { variants: true } });
          const variant = it.variant ? p?.variants.find((v) => v.name.toLowerCase() === it.variant!.toLowerCase()) : undefined;
          return { sku: it.sku, variantId: variant?.id, quantity: Math.max(1, it.quantity) };
        }),
      );
      const order = await createOrder({
        workspaceId,
        contactId,
        conversationId,
        items,
        customerName: o.customerName,
        phone: o.phone,
        address: o.address,
        paymentMode: o.paymentMode ?? "COD",
        actorType: "AI",
      });
      orderNote = `Order #${order.number}`;
      await notify(workspaceId, { type: "order", title: `AI placed order #${order.number}`, body: `${order.customerName}, ৳${order.totalPaisa / 100}`, link: `/orders/${order.id}` });
      // Auto-book the courier when the shop has one connected and auto-booking on.
      const courier = await prisma.courierAccount.findFirst({ where: { workspaceId, active: true }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
      if (courier) {
        try {
          await bookCourier(workspaceId, order.id, courier.provider, { type: "AI" });
        } catch (err: any) {
          await notify(workspaceId, { type: "courier", title: `Courier booking failed for order #${order.number}`, body: String(err?.message ?? err).slice(0, 200), link: `/orders/${order.id}` });
        }
      }
    } catch (err: any) {
      return handoff(workspaceId, conversationId, `the order could not be placed (${String(err?.message ?? err).slice(0, 120)})`);
    }
  }

  if (!decision.reply.trim()) return;
  const draft = settings.mode === "APPROVAL";
  const message = await queueReply({
    workspaceId,
    conversationId,
    text: decision.reply.trim(),
    senderType: "AI",
    aiLatencyMs: latencyMs,
    idempotencyKey: `ai-${triggerMessageId}`,
    draft,
    meta: { intent: decision.intent, confidence: decision.confidence, order: orderNote },
  });
  if (draft) {
    await notify(workspaceId, { type: "approval", title: `AI reply waiting for approval`, body: decision.reply.slice(0, 120), link: `/messages/${conversationId}` });
  } else {
    emitToWorkspace(workspaceId, "ai.replied", { conversationId, messageId: message.id, latencyMs });
  }
}

/** comments job: classify a new comment, then reply, hide, or leave it for review. */
export async function runCommentAi({ commentId }: { commentId: string }) {
  const { handleCommentDecision } = await import("../services/comments.ts");
  const comment = await prisma.comment.findUnique({ where: { id: commentId }, include: { post: true, workspace: true } });
  if (!comment || comment.state !== "NEW") return;
  const workspaceId = comment.workspaceId;
  const settings = await loadSettings(workspaceId);
  if (settings.mode === "OFF") return;
  const credits = await creditsLeft(workspaceId);
  if (credits.left <= 0) return;
  const started = Date.now();
  const [catalog, zones] = await Promise.all([loadCatalog(workspaceId), loadZones(workspaceId)]);
  try {
    const { decision, usage } = await ai.comment({
      business: { name: comment.workspace.name, place: comment.workspace.place },
      settings,
      catalog,
      zones,
      postTitle: comment.post.title,
      author: comment.authorName,
      text: comment.text,
    });
    await prisma.aiReplyLog.create({ data: { workspaceId, kind: "comment", model: usage.model, promptVersion: PROMPT_VERSION, intent: decision.category, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, latencyMs: Date.now() - started } });
    await addUsage(workspaceId, { aiCredits: 1 });
    await handleCommentDecision(comment.id, decision, settings.autoHideSpam);
  } catch (err: any) {
    console.error("[comments] AI failed", err?.message ?? err);
    await prisma.comment.update({ where: { id: commentId }, data: { state: "REVIEW" } });
  }
}

/** insights job (and the Generate button): short sales insight for one contact. */
export async function runInsight({ contactId }: { contactId: string }) {
  const contact = await prisma.contact.findUnique({ where: { id: contactId } });
  if (!contact) return null;
  const conv = await prisma.conversation.findFirst({ where: { contactId }, orderBy: { lastMessageAt: "desc" } });
  const built = conv ? await buildReplyContext(conv.id) : null;
  const started = Date.now();
  const orders = await prisma.order.count({ where: { contactId, deletedAt: null } });
  const { text, usage } = await ai.insight({
    contact: { name: contact.name, phone: contact.phone, address: contact.address, city: contact.city, ordersCount: orders },
    transcript: built?.ctx.transcript ?? [],
    recentOrders: built?.ctx.recentOrders ?? [],
  });
  await prisma.aiReplyLog.create({ data: { workspaceId: contact.workspaceId, kind: "insight", model: usage.model, promptVersion: "insight-v1", inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, latencyMs: Date.now() - started } });
  await addUsage(contact.workspaceId, { aiCredits: 1 });
  return prisma.contact.update({ where: { id: contactId }, data: { insight: text, insightAt: new Date() } });
}
