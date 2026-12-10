import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { encrypt, randomToken } from "../lib/crypto.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { audit } from "../lib/audit.ts";
import { env } from "../config/env.ts";
import { setTelegramWebhook, telegramGetMe } from "../channels/telegram.ts";
import type { Channel } from "../generated/prisma/client.ts";

/** Channel as the frontend sees it. Tokens never leave the server. */
export const publicChannel = (c: Channel) => ({
  id: c.id,
  type: c.type,
  name: c.name,
  externalId: c.externalId,
  status: c.status,
  publicKey: c.publicKey,
  tokenExpiresAt: c.tokenExpiresAt,
  createdAt: c.createdAt,
});

export default async function channelRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/channels", { onRequest: [app.member()], schema: { tags: ["channels"] } }, async (req) => {
    const rows = await prisma.channel.findMany({ where: { workspaceId: req.ctx.workspaceId }, orderBy: { createdAt: "asc" } });
    return rows.map(publicChannel);
  });

  /** Telegram: paste the bot token from BotFather. We register the webhook with Telegram. */
  r.post("/channels/telegram", { onRequest: [app.member("ADMIN")], schema: { tags: ["channels"], body: z.object({ botToken: z.string().regex(/^\d+:[\w-]+$/, "That does not look like a bot token") }) } }, async (req, reply) => {
    let bot: { id: number; username: string; first_name: string };
    try {
      bot = await telegramGetMe(req.body.botToken);
    } catch {
      throw badRequest("Telegram did not accept this bot token");
    }
    const secret = randomToken(24);
    const channel = await prisma.channel.upsert({
      where: { type_externalId: { type: "TELEGRAM", externalId: String(bot.id) } },
      create: { workspaceId: req.ctx.workspaceId, type: "TELEGRAM", name: `@${bot.username}`, externalId: String(bot.id), accessTokenEnc: encrypt(req.body.botToken), secretEnc: encrypt(secret) },
      update: { workspaceId: req.ctx.workspaceId, accessTokenEnc: encrypt(req.body.botToken), secretEnc: encrypt(secret), status: "CONNECTED" },
    });
    await setTelegramWebhook(req.body.botToken, `${env.PUBLIC_URL.replace(/\/$/, "")}/api/v1/webhooks/telegram/${channel.id}`, secret);
    await audit(req.ctx.workspaceId, req.ctx.userId, "channel.connect", "Channel", channel.id, { type: "TELEGRAM" });
    return reply.code(201).send(publicChannel(channel));
  });

  /**
   * Messenger, Instagram, WhatsApp: after the Meta login (Facebook Login for Business / Embedded Signup) in the frontend,
   * send the page or phone number id and its long-lived token here.
   */
  r.post(
    "/channels/meta",
    {
      onRequest: [app.member("ADMIN")],
      schema: {
        tags: ["channels"],
        body: z.object({
          type: z.enum(["MESSENGER", "INSTAGRAM", "WHATSAPP"]),
          externalId: z.string().min(3).describe("Page id, Instagram account id, or WhatsApp phone number id"),
          name: z.string().min(1),
          accessToken: z.string().min(10),
          tokenExpiresAt: z.coerce.date().optional(),
        }),
      },
    },
    async (req, reply) => {
      const b = req.body;
      const channel = await prisma.channel.upsert({
        where: { type_externalId: { type: b.type, externalId: b.externalId } },
        create: { workspaceId: req.ctx.workspaceId, type: b.type, name: b.name, externalId: b.externalId, accessTokenEnc: encrypt(b.accessToken), tokenExpiresAt: b.tokenExpiresAt },
        update: { workspaceId: req.ctx.workspaceId, name: b.name, accessTokenEnc: encrypt(b.accessToken), tokenExpiresAt: b.tokenExpiresAt, status: "CONNECTED" },
      });
      await audit(req.ctx.workspaceId, req.ctx.userId, "channel.connect", "Channel", channel.id, { type: b.type });
      return reply.code(201).send(publicChannel(channel));
    },
  );

  /** Website chat: one more widget (e.g. a second domain). */
  r.post("/channels/web", { onRequest: [app.member("ADMIN")], schema: { tags: ["channels"], body: z.object({ name: z.string().min(1) }) } }, async (req, reply) => {
    const channel = await prisma.channel.create({
      data: { workspaceId: req.ctx.workspaceId, type: "WEB", name: req.body.name, externalId: `web_${randomToken(10)}`, publicKey: `wk_${randomToken(16)}` },
    });
    return reply.code(201).send({
      ...publicChannel(channel),
      embed: `<script src="${env.PUBLIC_URL.replace(/\/$/, "")}/widget.js" data-key="${channel.publicKey}" async></script>`,
    });
  });

  r.delete("/channels/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["channels"], params: z.object({ id: z.string() }) } }, async (req) => {
    const ch = await prisma.channel.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!ch) throw notFound("Channel");
    // Keep the history; just stop using the channel and forget its token.
    await prisma.channel.update({ where: { id: ch.id }, data: { status: "DISCONNECTED", accessTokenEnc: null } });
    await audit(req.ctx.workspaceId, req.ctx.userId, "channel.disconnect", "Channel", ch.id);
    return { ok: true };
  });
}
