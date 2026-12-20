import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma.ts";
import { env } from "../config/env.ts";
import { randomToken, sha256 } from "../lib/crypto.ts";
import { badRequest, conflict, unauthorized } from "../lib/errors.ts";
import { emailEnabled, resetMail, resetUrl, sendMail } from "../lib/email.ts";
import { createWorkspaceFor } from "../services/workspace.ts";

const REFRESH_COOKIE = "dk_refresh";

async function issueTokens(app: FastifyInstance, reply: FastifyReply, user: { id: string; name: string }) {
  const accessToken = app.jwt.sign({ sub: user.id, name: user.name });
  const refreshToken = randomToken(48);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86400_000);
  await prisma.refreshToken.create({ data: { userId: user.id, tokenHash: sha256(refreshToken), expiresAt } });
  reply.setCookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/v1/auth",
    expires: expiresAt,
  });
  return { accessToken, refreshToken, expiresIn: env.ACCESS_TOKEN_TTL };
}

async function me(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: { memberships: { include: { workspace: true }, orderBy: { createdAt: "asc" } } },
  });
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    locale: user.locale,
    workspaces: user.memberships.map((m) => ({ id: m.workspace.id, name: m.workspace.name, place: m.workspace.place, role: m.role })),
  };
}

export default async function authRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const limited = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  r.post(
    "/auth/signup",
    {
      ...limited,
      schema: {
        tags: ["auth"],
        body: z.object({
          name: z.string().min(2),
          email: z.string().email(),
          phone: z.string().optional(),
          password: z.string().min(8),
          workspaceName: z.string().min(2).optional(),
          place: z.string().optional(),
          country: z.string().regex(/^[A-Za-z]{2}$/).optional(),
          currency: z.string().regex(/^[A-Za-z]{3}$/).optional(),
        }),
      },
    },
    async (req, reply) => {
      const b = req.body;
      const email = b.email.toLowerCase();
      if (await prisma.user.findUnique({ where: { email } })) throw conflict("An account with this email already exists");
      const user = await prisma.user.create({ data: { name: b.name, email, phone: b.phone, passwordHash: await bcrypt.hash(b.password, 11) } });
      const workspace = await createWorkspaceFor(user.id, b.workspaceName ?? `${b.name}'s shop`, { place: b.place, country: b.country, currency: b.currency });
      const tokens = await issueTokens(app, reply, user);
      return reply.code(201).send({ ...tokens, user: await me(user.id), workspaceId: workspace.id });
    },
  );

  r.post("/auth/login", { ...limited, schema: { tags: ["auth"], body: z.object({ email: z.string().email(), password: z.string() }) } }, async (req, reply) => {
    const user = await prisma.user.findUnique({ where: { email: req.body.email.toLowerCase() } });
    if (!user || !(await bcrypt.compare(req.body.password, user.passwordHash))) throw unauthorized("Wrong email or password");
    return { ...(await issueTokens(app, reply, user)), user: await me(user.id) };
  });

  /** Refresh token comes from the httpOnly cookie (web) or the body (mobile). Rotated on every use. */
  r.post("/auth/refresh", { schema: { tags: ["auth"], body: z.object({ refreshToken: z.string().optional() }).nullish() } }, async (req, reply) => {
    const token = req.body?.refreshToken ?? req.cookies[REFRESH_COOKIE];
    if (!token) throw unauthorized();
    const row = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
    if (!row || row.revokedAt || row.expiresAt < new Date()) {
      // Reuse of a revoked token means it may have leaked: sign that user out everywhere.
      if (row?.revokedAt) await prisma.refreshToken.updateMany({ where: { userId: row.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      throw unauthorized("Session expired, sign in again");
    }
    await prisma.refreshToken.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
    return issueTokens(app, reply, row.user);
  });

  r.post("/auth/logout", { schema: { tags: ["auth"], body: z.object({ refreshToken: z.string().optional() }).nullish() } }, async (req, reply) => {
    const token = req.body?.refreshToken ?? req.cookies[REFRESH_COOKIE];
    if (token) await prisma.refreshToken.updateMany({ where: { tokenHash: sha256(token) }, data: { revokedAt: new Date() } });
    reply.clearCookie(REFRESH_COOKIE, { path: "/api/v1/auth" });
    return { ok: true };
  });

  r.get("/auth/me", { onRequest: [app.authenticate], schema: { tags: ["auth"] } }, async (req) => me(req.user.sub));

  /**
   * Password reset with a short-lived signed token. The token embeds part of the current password hash,
   * so it stops working once the password changes.
   */
  r.post("/auth/forgot", { ...limited, schema: { tags: ["auth"], body: z.object({ email: z.string().email() }) } }, async (req) => {
    const user = await prisma.user.findUnique({ where: { email: req.body.email.toLowerCase() } });
    if (user) {
      const token = app.jwt.sign({ sub: user.id, name: "reset:" + user.passwordHash.slice(-12) }, { expiresIn: "30m" });
      // Not awaited: a slower answer would show that the account exists.
      if (emailEnabled()) sendMail(resetMail(user.email, user.name, token)).catch((err) => req.log.error({ err }, "Password reset email failed"));
      else if (env.NODE_ENV === "production") req.log.warn("Password reset asked for, but email is off. Set SMTP_HOST.");
      else req.log.info({ email: user.email }, `Password reset link: ${resetUrl(token)}`);
    }
    return { ok: true }; // same answer either way, so emails can't be probed
  });

  r.post("/auth/reset", { ...limited, schema: { tags: ["auth"], body: z.object({ token: z.string(), password: z.string().min(8) }) } }, async (req) => {
    let payload: { sub: string; name: string };
    try {
      payload = app.jwt.verify(req.body.token);
    } catch {
      throw badRequest("This reset link has expired");
    }
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || payload.name !== "reset:" + user.passwordHash.slice(-12)) throw badRequest("This reset link was already used");
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(req.body.password, 11) } });
    await prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    return { ok: true };
  });
}
