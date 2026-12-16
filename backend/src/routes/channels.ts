import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { encrypt, randomToken } from "../lib/crypto.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { audit } from "../lib/audit.ts";
import { env } from "../config/env.ts";
import { setTelegramWebhook, telegramGetMe } from "../channels/telegram.ts";
import { NOT_POSSIBLE, OAUTH_PROVIDERS, PLATFORM, PLATFORMS } from "../channels/platforms.ts";
import { accountsFor, exchangeCode, oauthReady, oauthStartUrl, readState, redirectUri, verifyPasted, type FoundAccount } from "../channels/oauth.ts";
import { accessToken } from "../channels/tokens.ts";
import type { Channel } from "../generated/prisma/client.ts";
import type { ChannelType } from "../generated/prisma/enums.ts";

const TYPES = PLATFORMS.map((p) => p.type) as [ChannelType, ...ChannelType[]];
/** Settings a platform lets people set (board, subreddit, server...), plus the Telegram post channel. */
const settingKeys = (type: ChannelType) => [...PLATFORM[type].fields.filter((f) => f.to === "setting").map((f) => f.key), ...(type === "TELEGRAM" ? ["postChatId"] : [])];

/** Channel as the frontend sees it. Tokens and secrets never leave the server. */
export const publicChannel = (c: Channel) => {
  const s = (c.settings ?? {}) as Record<string, any>;
  const p = PLATFORM[c.type];
  const shown = Object.fromEntries(settingKeys(c.type).filter((k) => s[k] != null).map((k) => [k, s[k]]));
  return {
    id: c.id,
    type: c.type,
    name: c.name,
    externalId: c.externalId,
    status: c.status,
    publicKey: c.publicKey,
    tokenExpiresAt: c.tokenExpiresAt,
    createdAt: c.createdAt,
    postChatId: s.postChatId ?? null,
    demo: !!s.demo,
    settings: shown,
    /** Lists to pick a setting from, e.g. Pinterest boards. */
    choices: s.boards ? { boardId: s.boards } : {},
    /** What the channel still needs before it can post. */
    needs: (p?.post?.requires ?? []).filter((q) => !s[q.setting]).map((q) => q.message),
    canRefresh: !!c.refreshTokenEnc,
  };
};

/** The platform list for the frontend: no env names, no secrets. */
const publicPlatform = (p: (typeof PLATFORMS)[number]) => ({
  type: p.type, label: p.label, account: p.account, plural: p.plural, short: p.short, color: p.color, icon: p.icon, group: p.group, help: p.help,
  chat: p.chat, comments: p.comments, post: p.post ?? null, connect: p.connect, fields: p.fields, docs: p.docs ?? null, limits: p.limits ?? null,
  oauth: p.oauth ? { ready: oauthReady(p.type), provider: OAUTH_PROVIDERS[p.oauth.provider].label } : null,
});

export default async function channelRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/channels", { onRequest: [app.member()], schema: { tags: ["channels"] } }, async (req) => {
    const rows = await prisma.channel.findMany({ where: { workspaceId: req.ctx.workspaceId }, orderBy: { createdAt: "asc" } });
    return rows.map(publicChannel);
  });

  /** Every platform Dakghor can connect, how, and what each can do. The frontend draws Channels and Posts from this. */
  r.get("/channels/platforms", { onRequest: [app.member()], schema: { tags: ["channels"] } }, async () => ({
    live: env.CHANNELS_LIVE,
    platforms: PLATFORMS.map(publicPlatform),
    notPossible: NOT_POSSIBLE,
    /** For whoever sets up the OAuth apps: the redirect URL to register for each platform. */
    redirects: Object.fromEntries(PLATFORMS.filter((p) => p.oauth).map((p) => [p.type, redirectUri(p.type)])),
  }));

  /** Every connected page, number and account with what it can do and how busy it is. */
  r.get("/channels/overview", { onRequest: [app.member()], schema: { tags: ["channels"] } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const rows = await prisma.channel.findMany({ where: { workspaceId: ws }, orderBy: [{ type: "asc" }, { createdAt: "asc" }] });
    const since = new Date(Date.now() - 30 * 86400_000);
    const [convs, posts, orders] = await Promise.all([
      prisma.conversation.groupBy({ by: ["channelId"], where: { workspaceId: ws, lastMessageAt: { gte: since } }, _count: true }),
      prisma.post.groupBy({ by: ["channelId"], where: { workspaceId: ws, postedAt: { gte: since } }, _count: true }),
      prisma.$queryRaw<{ channelId: string; n: bigint }[]>`SELECT c."channelId", count(*) AS n FROM "Order" o JOIN "Conversation" c ON c.id = o."conversationId" WHERE o."workspaceId" = ${ws} AND o."deletedAt" IS NULL AND o."createdAt" >= ${since} GROUP BY c."channelId"`,
    ]);
    const n = (list: { channelId: string; _count: number }[], id: string) => list.find((x) => x.channelId === id)?._count ?? 0;
    return {
      live: env.CHANNELS_LIVE,
      platforms: PLATFORMS.map(publicPlatform),
      notPossible: NOT_POSSIBLE,
      channels: rows.map((c) => ({ ...publicChannel(c), chats30d: n(convs, c.id), posts30d: n(posts, c.id), orders30d: Number(orders.find((o) => o.channelId === c.id)?.n ?? 0) })),
    };
  });

  /**
   * Connect any platform by pasting what it needs (the fields in GET /channels/platforms). In live mode the details
   * are checked with the platform first. In test mode any platform can be added as a demo with nothing pasted.
   */
  r.post(
    "/channels/connect",
    {
      onRequest: [app.member("ADMIN")],
      schema: {
        tags: ["channels"],
        body: z.object({
          type: z.enum(TYPES),
          name: z.string().trim().max(80).optional(),
          fields: z.record(z.string(), z.string().trim().max(2000)).default({}),
          // Older clients
          externalId: z.string().trim().max(200).optional(),
          accessToken: z.string().trim().max(4000).optional(),
          demo: z.boolean().default(false),
        }),
      },
    },
    async (req, reply) => {
      const b = req.body;
      const p = PLATFORM[b.type];
      if (p.connect !== "fields") throw badRequest(`Connect ${p.label} with its own button`);
      if (b.demo && env.CHANNELS_LIVE) throw badRequest("Demo channels are only for test mode");
      const f: Record<string, string> = { ...b.fields };
      if (b.name && !f.name) f.name = b.name;
      if (b.externalId && !f.externalId) f.externalId = b.externalId;
      if (b.accessToken && !f.accessToken) f.accessToken = b.accessToken;
      const v = { name: "", externalId: "", token: "", secret: "", settings: {} as Record<string, string> };
      for (const field of p.fields) {
        const val = (f[field.key] ?? "").trim();
        if (!val) {
          if (!field.optional && !b.demo && field.to !== "name") throw badRequest(`${field.label} is missing`);
          continue;
        }
        if (field.pattern && !new RegExp(field.pattern).test(val)) throw badRequest(`${field.label} does not look right`);
        if (field.to === "setting") v.settings[field.key] = val;
        else (v as any)[field.to] = val;
      }
      if (b.type === "MASTODON" && v.settings.instance) v.settings.instance = v.settings.instance.replace(/\/$/, "");
      if (!b.demo && env.CHANNELS_LIVE) {
        try {
          const ok = await verifyPasted(b.type, { externalId: v.externalId || undefined, token: v.token || undefined, secret: v.secret || undefined, settings: v.settings });
          v.name = v.name || ok.name || "";
          v.externalId = v.externalId || ok.externalId || "";
        } catch (err: any) {
          throw badRequest(`${p.label} did not accept these details: ${String(err?.message ?? err).replace(/^[^:]+: /, "")}`);
        }
      }
      const externalId = v.externalId || (b.demo ? `demo_${b.type.toLowerCase()}_${randomToken(6)}` : b.type === "DISCORD" ? `hook_${randomToken(8)}` : "");
      if (!externalId) throw badRequest("Could not tell which account this is: fill in the account id");
      const name = v.name || (b.demo ? `${p.account} (demo)` : p.account);
      const existing = await prisma.channel.findUnique({ where: { type_externalId: { type: b.type, externalId } } });
      if (existing && existing.workspaceId !== req.ctx.workspaceId) throw badRequest(`This ${p.account} is already connected to another workspace`);
      const settings = { ...((existing?.settings as object) ?? {}), ...v.settings, ...(b.demo ? { demo: true } : {}) };
      const channel = await prisma.channel.upsert({
        where: { type_externalId: { type: b.type, externalId } },
        create: { workspaceId: req.ctx.workspaceId, type: b.type, name, externalId, accessTokenEnc: v.token ? encrypt(v.token) : null, secretEnc: v.secret ? encrypt(v.secret) : null, settings },
        update: { name, ...(v.token ? { accessTokenEnc: encrypt(v.token), refreshTokenEnc: null, tokenExpiresAt: null } : {}), ...(v.secret ? { secretEnc: encrypt(v.secret) } : {}), settings, status: "CONNECTED" },
      });
      await audit(req.ctx.workspaceId, req.ctx.userId, "channel.connect", "Channel", channel.id, { type: b.type, demo: b.demo });
      return reply.code(201).send(publicChannel(channel));
    },
  );

  /** One-click connect: the frontend sends the person to this URL, the platform sends them back to the callback. */
  r.get("/channels/oauth/:type/start", { onRequest: [app.member("ADMIN")], schema: { tags: ["channels"], params: z.object({ type: z.enum(TYPES) }) } }, async (req) => {
    try {
      return { url: oauthStartUrl(req.params.type, req.ctx.workspaceId, req.ctx.userId) };
    } catch (err: any) {
      throw badRequest(err.message);
    }
  });

  /** The platform returns here after the login (no Dakghor session: the signed state says which workspace). */
  r.get(
    "/channels/oauth/:type/callback",
    { schema: { tags: ["channels"], params: z.object({ type: z.enum(TYPES) }), querystring: z.object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional(), error_description: z.string().optional() }) } },
    async (req, reply) => {
      const back = (q: Record<string, string>) => reply.redirect(`${env.FRONTEND_URL.replace(/\/$/, "")}/#/channels?${new URLSearchParams(q)}`);
      const { type } = req.params;
      const label = PLATFORM[type].label;
      if (req.query.error) return back({ oauthError: `${label}: ${req.query.error_description || req.query.error}` });
      if (!req.query.code || !req.query.state) return back({ oauthError: `${label} did not finish the login` });
      try {
        const state = readState(req.query.state, type);
        const tokens = await exchangeCode(type, req.query.code, state);
        const found = await accountsFor(type, tokens);
        const saved = await saveAccounts(state.w, state.u, found);
        return back({ connected: type, n: String(saved.length), names: saved.map((c) => c.name).slice(0, 5).join(", ") });
      } catch (err: any) {
        return back({ oauthError: String(err?.message ?? err).slice(0, 300) });
      }
    },
  );

  async function saveAccounts(workspaceId: string, userId: string | null, found: FoundAccount[]) {
    const out: Channel[] = [];
    for (const a of found) {
      const existing = await prisma.channel.findUnique({ where: { type_externalId: { type: a.type, externalId: a.externalId } } });
      if (existing && existing.workspaceId !== workspaceId) continue; // never move a channel between workspaces
      const tokenData = { accessTokenEnc: encrypt(a.tokens.accessToken), refreshTokenEnc: a.tokens.refreshToken ? encrypt(a.tokens.refreshToken) : null, tokenExpiresAt: a.tokens.expiresAt ?? null };
      const settings = { ...((existing?.settings as Record<string, unknown>) ?? {}), ...(a.settings ?? {}) };
      // Keep a board or subreddit the person already picked.
      for (const k of ["boardId", "subreddit"]) if ((existing?.settings as any)?.[k]) settings[k] = (existing!.settings as any)[k];
      delete settings.demo;
      const ch = await prisma.channel.upsert({
        where: { type_externalId: { type: a.type, externalId: a.externalId } },
        create: { workspaceId, type: a.type, name: a.name, externalId: a.externalId, settings: settings as any, ...tokenData },
        update: { name: a.name, settings: settings as any, status: "CONNECTED", ...tokenData },
      });
      await audit(workspaceId, userId, "channel.connect", "Channel", ch.id, { type: a.type, oauth: true });
      out.push(ch);
    }
    if (!out.length) throw new Error("These accounts are already connected to another workspace");
    return out;
  }

  /** Lists to choose a setting from, fresh from the platform (Pinterest boards). */
  r.get("/channels/:id/choices", { onRequest: [app.member("ADMIN")], schema: { tags: ["channels"], params: z.object({ id: z.string() }) } }, async (req) => {
    const ch = await prisma.channel.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!ch) throw notFound("Channel");
    const s = (ch.settings ?? {}) as Record<string, any>;
    if (ch.type !== "PINTEREST") return {};
    if (!env.CHANNELS_LIVE || s.demo) return { boardId: s.boards ?? [{ value: "demo_board_1", label: "Shop products" }, { value: "demo_board_2", label: "Offers" }] };
    const res = await fetch("https://api.pinterest.com/v5/boards?page_size=100", { headers: { Authorization: `Bearer ${await accessToken(ch)}` } });
    if (!res.ok) throw badRequest(`Pinterest did not list the boards (${res.status})`);
    const boards = ((await res.json()) as any).items.map((b: any) => ({ value: b.id, label: b.name }));
    await prisma.channel.update({ where: { id: ch.id }, data: { settings: { ...s, boards } } });
    return { boardId: boards };
  });

  /** Rename a channel, or change its settings (Telegram post channel, Pinterest board, subreddit, server). */
  r.patch(
    "/channels/:id",
    {
      onRequest: [app.member("ADMIN")],
      schema: { tags: ["channels"], params: z.object({ id: z.string() }), body: z.object({ name: z.string().trim().min(1).max(80).optional(), postChatId: z.string().trim().max(80).nullish(), settings: z.record(z.string(), z.string().trim().max(300).nullable()).optional() }) },
    },
    async (req) => {
      const ch = await prisma.channel.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
      if (!ch) throw notFound("Channel");
      const settings = { ...((ch.settings as object) ?? {}) } as Record<string, unknown>;
      const incoming: Record<string, string | null | undefined> = { ...(req.body.settings ?? {}) };
      if (req.body.postChatId !== undefined) incoming.postChatId = req.body.postChatId;
      const allowed = settingKeys(ch.type);
      for (const [k, v] of Object.entries(incoming)) {
        if (!allowed.includes(k)) throw badRequest(`${PLATFORM[ch.type].label} has no setting called ${k}`);
        if (k === "postChatId" && v && !/^(@[A-Za-z0-9_]{4,}|-?\d{5,})$/.test(v)) throw badRequest("Use the channel's @username or its numeric id");
        const field = PLATFORM[ch.type].fields.find((f) => f.key === k);
        if (v && field?.pattern && !new RegExp(field.pattern).test(v)) throw badRequest(`${field.label} does not look right`);
        settings[k] = v || undefined;
      }
      const updated = await prisma.channel.update({ where: { id: ch.id }, data: { name: req.body.name, settings: settings as any } });
      return publicChannel(updated);
    },
  );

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
    const demo = !!(ch.settings as any)?.demo;
    await prisma.channel.update({ where: { id: ch.id }, data: { status: "DISCONNECTED", accessTokenEnc: demo ? ch.accessTokenEnc : null, refreshTokenEnc: null, secretEnc: demo || ch.type === "TELEGRAM" ? ch.secretEnc : null } });
    await audit(req.ctx.workspaceId, req.ctx.userId, "channel.disconnect", "Channel", ch.id);
    return { ok: true };
  });
}
