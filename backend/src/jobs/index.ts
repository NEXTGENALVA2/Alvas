import { prisma } from "../lib/prisma.ts";
import { registerHandler, enqueue } from "../lib/queue.ts";
import { redisEnabled } from "../lib/redis.ts";
import { decryptJson } from "../lib/crypto.ts";
import { parseMetaWebhook } from "../channels/meta.ts";
import { parseTelegramUpdate } from "../channels/telegram.ts";
import type { InboundEvent } from "../channels/types.ts";
import { ingestMessage, sendQueuedMessage } from "../services/inbox.ts";
import { ingestComment } from "../services/comments.ts";
import { setOrderStatus } from "../services/orders.ts";
import { getProvider, runnerFor } from "../couriers/index.ts";
import { runAiReply, runCommentAi, runInsight } from "../ai/pipeline.ts";
import { indexKnowledgeSource } from "../ai/knowledge.ts";
import { Queue } from "bullmq";
import { syncAllAds } from "../routes/ads.ts";
import { runDuePosts } from "../services/posts.ts";
import { createRedis } from "../lib/redis.ts";

/** inbound: turn a stored webhook event into messages and comments. */
async function processWebhookEvent({ eventId }: { eventId: string }) {
  const ev = await prisma.webhookEvent.findUnique({ where: { id: eventId } });
  if (!ev || ev.status === "PROCESSED") return;
  try {
    let events: InboundEvent[] = [];
    const payload = ev.payload as any;
    if (ev.channelType === "meta") events = parseMetaWebhook(payload);
    else if (ev.channelType === "telegram") {
      const m = parseTelegramUpdate(payload.update, payload.botId);
      if (m) events = [m];
    } else if (ev.channelType === "widget") events = [payload];
    for (const e of events) {
      if (e.kind === "message") await ingestMessage(e);
      else await ingestComment(e);
    }
    await prisma.webhookEvent.update({ where: { id: ev.id }, data: { status: events.length ? "PROCESSED" : "IGNORED" } });
  } catch (err: any) {
    await prisma.webhookEvent.update({ where: { id: ev.id }, data: { status: "FAILED", error: String(err?.message ?? err).slice(0, 500) } });
    throw err;
  }
}

/** courier: ask the courier for the status of every open shipment. */
export async function syncCourierStatuses() {
  const orders = await prisma.order.findMany({ where: { consignmentId: { not: null }, status: { in: ["PICKUP_BOOKED", "IN_TRANSIT"] }, deletedAt: null }, take: 500 });
  for (const o of orders) {
    try {
      const acct = await prisma.courierAccount.findUnique({ where: { workspaceId_provider: { workspaceId: o.workspaceId, provider: o.courierProvider! } } });
      if (!acct) continue;
      const runner = runnerFor(acct.provider);
      if (!runner.status) continue;
      const update = await runner.status(decryptJson(acct.credentialsEnc), o.consignmentId!);
      if (update?.status && update.status !== o.status) await setOrderStatus(o.workspaceId, o.id, update.status, { type: "SYSTEM" }, `${getProvider(acct.provider).name}: ${update.raw}`);
    } catch (err: any) {
      console.warn(`[courier] status check failed for order ${o.number}: ${err?.message}`);
    }
  }
}

export function registerJobs() {
  registerHandler("inbound", processWebhookEvent);
  registerHandler("ai-reply", runAiReply);
  registerHandler("outbound", ({ messageId }) => sendQueuedMessage(messageId));
  registerHandler("comments", runCommentAi);
  registerHandler("knowledge", ({ sourceId }) => indexKnowledgeSource(sourceId));
  registerHandler("insights", async ({ contactId }) => {
    await runInsight({ contactId });
  });
  registerHandler("courier", () => syncCourierStatuses());
  registerHandler("ads", async () => {
    await syncAllAds();
    // Monthly costs are posted on their day, checked on the same six-hourly beat.
    const { postRecurringCosts } = await import("../services/payroll.ts");
    const { prisma } = await import("../lib/prisma.ts");
    const ws = await prisma.recurringCost.findMany({ where: { active: true }, distinct: ["workspaceId"], select: { workspaceId: true } });
    for (const w of ws) await postRecurringCosts(w.workspaceId).catch((e) => console.warn("[costs] posting failed", e?.message ?? e));
  });
  registerHandler("posts", async () => {
    await runDuePosts();
    // Automatic order confirmation calls ride the same one-minute beat.
    const { runDueAutoCalls } = await import("../services/autocall.ts");
    await runDueAutoCalls();
  });
}

/** Repeating jobs: courier status sync every 30 minutes. */
export async function scheduleRepeating() {
  if (redisEnabled) {
    const q = new Queue("courier", { connection: createRedis() });
    await q.upsertJobScheduler("courier-sync", { every: 30 * 60_000 }, { name: "courier", data: {} });
    const ads = new Queue("ads", { connection: createRedis() });
    await ads.upsertJobScheduler("ads-sync", { every: 6 * 3600_000 }, { name: "ads", data: {} });
    const posts = new Queue("posts", { connection: createRedis() });
    await posts.upsertJobScheduler("posts-due", { every: 60_000 }, { name: "posts", data: {} });
  } else {
    setInterval(() => enqueue("courier", {}).catch(() => {}), 30 * 60_000).unref();
    setInterval(() => enqueue("ads", {}).catch(() => {}), 6 * 3600_000).unref();
    setInterval(() => enqueue("posts", {}).catch(() => {}), 60_000).unref();
  }
}
