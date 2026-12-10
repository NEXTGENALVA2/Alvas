import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.ts";
import { env } from "../config/env.ts";
import { decrypt, decryptJson, hmacSha256Hex, safeEqual, sha256 } from "../lib/crypto.ts";
import { enqueue } from "../lib/queue.ts";
import { unauthorized, notFound } from "../lib/errors.ts";
import { mapCourierStatus } from "../couriers/index.ts";
import { setOrderStatus } from "../services/orders.ts";

/** Store the raw event once (idempotent on eventKey), answer 200 fast, process on the inbound queue. */
async function storeAndQueue(channelType: string, eventKey: string, payload: unknown, workspaceId?: string) {
  try {
    const ev = await prisma.webhookEvent.create({ data: { channelType, eventKey, payload: payload as any, workspaceId } });
    await enqueue("inbound", { eventId: ev.id });
  } catch (e: any) {
    if (e?.code !== "P2002") throw e; // P2002 = already received: a platform retry
  }
}

export default async function webhookRoutes(app: FastifyInstance) {
  // ---- Meta (Messenger, Instagram, WhatsApp) ----
  app.get("/webhooks/meta", { schema: { tags: ["webhooks"] } }, async (req, reply) => {
    const q = req.query as Record<string, string>;
    if (q["hub.mode"] === "subscribe" && q["hub.verify_token"] === env.META_VERIFY_TOKEN) return reply.type("text/plain").send(q["hub.challenge"]);
    return reply.code(403).send("Verification failed");
  });

  app.post("/webhooks/meta", { schema: { tags: ["webhooks"] }, config: { rateLimit: false } }, async (req, reply) => {
    if (env.META_APP_SECRET) {
      const sig = String(req.headers["x-hub-signature-256"] ?? "");
      const expected = "sha256=" + hmacSha256Hex(env.META_APP_SECRET, req.rawBody ?? "");
      if (!safeEqual(sig, expected)) throw unauthorized("Bad signature");
    } else if (env.NODE_ENV === "production") {
      throw unauthorized("META_APP_SECRET is not set");
    }
    await storeAndQueue("meta", sha256(req.rawBody?.toString() ?? JSON.stringify(req.body)), req.body);
    return reply.code(200).send("EVENT_RECEIVED");
  });

  // ---- Telegram: one URL per bot, checked with the secret we gave Telegram ----
  app.post<{ Params: { channelId: string } }>("/webhooks/telegram/:channelId", { schema: { tags: ["webhooks"] }, config: { rateLimit: false } }, async (req, reply) => {
    const ch = await prisma.channel.findUnique({ where: { id: req.params.channelId } });
    if (!ch || ch.type !== "TELEGRAM" || !ch.secretEnc) throw notFound("Channel");
    if (!safeEqual(String(req.headers["x-telegram-bot-api-secret-token"] ?? ""), decrypt(ch.secretEnc))) throw unauthorized("Bad secret");
    const update = req.body as any;
    await storeAndQueue("telegram", `tg:${ch.externalId}:${update.update_id}`, { botId: ch.externalId, update }, ch.workspaceId);
    return reply.send({ ok: true });
  });

  // ---- Steadfast status webhook: set its URL and bearer token in the Steadfast panel ----
  app.post<{ Params: { accountId: string } }>("/webhooks/courier/steadfast/:accountId", { schema: { tags: ["webhooks"] } }, async (req, reply) => {
    const acct = await prisma.courierAccount.findUnique({ where: { id: req.params.accountId } });
    if (!acct) throw notFound("Courier account");
    const creds = decryptJson<Record<string, string>>(acct.credentialsEnc);
    const auth = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    if (!creds.webhookToken || !safeEqual(auth, creds.webhookToken)) throw unauthorized("Bad token");
    const b = req.body as any;
    const order = await prisma.order.findFirst({
      where: { workspaceId: acct.workspaceId, OR: [{ consignmentId: String(b.consignment_id ?? "") }, { number: Number(b.invoice) || -1 }] },
    });
    const status = mapCourierStatus(b.status ?? b.delivery_status);
    if (order && status) await setOrderStatus(acct.workspaceId, order.id, status, { type: "SYSTEM" }, `Steadfast: ${b.status ?? b.delivery_status}`);
    return reply.send({ status: "success", message: "Webhook received" });
  });
}
