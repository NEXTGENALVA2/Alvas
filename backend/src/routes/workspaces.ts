import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { randomToken, sha256 } from "../lib/crypto.ts";
import { badRequest, forbidden, notFound } from "../lib/errors.ts";
import { creditsLeft } from "../lib/usage.ts";
import { audit } from "../lib/audit.ts";
import { emailEnabled, inviteMail, inviteUrl, sendMail } from "../lib/email.ts";
import { createWorkspaceFor } from "../services/workspace.ts";
import { isTimeZone } from "../lib/locale.ts";

const CountryZ = z.string().regex(/^[A-Za-z]{2}$/, "Use a two-letter country code such as BD or US").transform((s) => s.toUpperCase());
const CurrencyZ = z.string().regex(/^[A-Za-z]{3}$/, "Use a three-letter currency code such as BDT or USD").transform((s) => s.toUpperCase());
const TimeZoneZ = z.string().refine(isTimeZone, "Unknown time zone");

const RoleZ = z.enum(["OWNER", "ADMIN", "AGENT", "VIEWER"]);

export default async function workspaceRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post("/workspaces", { onRequest: [app.authenticate], schema: { tags: ["workspace"], body: z.object({ name: z.string().min(2), place: z.string().optional(), country: CountryZ.optional(), currency: CurrencyZ.optional(), timezone: TimeZoneZ.optional() }) } }, async (req, reply) => {
    const { name, ...opts } = req.body;
    const ws = await createWorkspaceFor(req.user.sub, name, opts);
    return reply.code(201).send(ws);
  });

  /** Current workspace (from X-Workspace-Id) with AI credits for the sidebar meter and badge counts. */
  r.get("/workspace", { onRequest: [app.member()], schema: { tags: ["workspace"] } }, async (req) => {
    const id = req.ctx.workspaceId;
    const [ws, credits, unread, review, notifications] = await Promise.all([
      prisma.workspace.findUniqueOrThrow({ where: { id } }),
      creditsLeft(id),
      prisma.conversation.aggregate({ where: { workspaceId: id }, _sum: { unreadCount: true } }),
      prisma.comment.count({ where: { workspaceId: id, state: "REVIEW" } }),
      prisma.notification.count({ where: { workspaceId: id, readAt: null, OR: [{ userId: null }, { userId: req.ctx.userId }] } }),
    ]);
    return { ...ws, role: req.ctx.role, access: req.ctx.perms, customAccess: req.ctx.custom, credits, badges: { messages: unread._sum.unreadCount ?? 0, comments: review, notifications } };
  });

  r.patch(
    "/workspace",
    { onRequest: [app.member("ADMIN")], schema: { tags: ["workspace"], body: z.object({ name: z.string().min(2).optional(), place: z.string().optional(), country: CountryZ.optional(), currency: CurrencyZ.optional(), timezone: TimeZoneZ.optional() }) } },
    async (req) => {
      const ws = await prisma.workspace.update({ where: { id: req.ctx.workspaceId }, data: req.body });
      await audit(req.ctx.workspaceId, req.ctx.userId, "workspace.update", "Workspace", ws.id, req.body);
      return ws;
    },
  );

  r.get("/workspace/members", { onRequest: [app.member()], schema: { tags: ["workspace"] } }, async (req) => {
    const rows = await prisma.membership.findMany({ where: { workspaceId: req.ctx.workspaceId }, include: { user: true }, orderBy: { createdAt: "asc" } });
    const invites = await prisma.invite.findMany({ where: { workspaceId: req.ctx.workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } } });
    return {
      members: rows.map((m) => ({ userId: m.userId, name: m.user.name, email: m.user.email, role: m.role, since: m.createdAt })),
      invites: invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt })),
    };
  });

  r.post("/workspace/invites", { onRequest: [app.member("ADMIN")], schema: { tags: ["workspace"], body: z.object({ email: z.string().email(), role: RoleZ.exclude(["OWNER"]).default("AGENT") }) } }, async (req, reply) => {
    const token = randomToken(24);
    const invite = await prisma.invite.create({
      data: { workspaceId: req.ctx.workspaceId, email: req.body.email.toLowerCase(), role: req.body.role, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 7 * 86400_000) },
    });
    await audit(req.ctx.workspaceId, req.ctx.userId, "invite.create", "Invite", invite.id, { email: invite.email, role: invite.role });
    // The link is returned too, so it can be copied when email is off or doesn't arrive.
    let emailed = false;
    if (emailEnabled()) {
      const [ws, from] = await Promise.all([prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId } }), prisma.user.findUniqueOrThrow({ where: { id: req.ctx.userId } })]);
      emailed = await sendMail(inviteMail(invite.email, ws.name, from.name, token)).then(
        () => true,
        (err) => (req.log.error({ err }, "Invite email failed"), false),
      );
    }
    return reply.code(201).send({ id: invite.id, email: invite.email, role: invite.role, link: inviteUrl(token), token, emailed });
  });

  r.post("/invites/accept", { onRequest: [app.authenticate], schema: { tags: ["workspace"], body: z.object({ token: z.string() }) } }, async (req) => {
    const invite = await prisma.invite.findUnique({ where: { tokenHash: sha256(req.body.token) } });
    if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) throw badRequest("This invite has expired or was already used");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user.sub } });
    if (user.email !== invite.email) throw forbidden(`This invite is for ${invite.email}`);
    await prisma.$transaction([
      prisma.membership.upsert({
        where: { userId_workspaceId: { userId: user.id, workspaceId: invite.workspaceId } },
        create: { userId: user.id, workspaceId: invite.workspaceId, role: invite.role },
        update: {},
      }),
      prisma.invite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } }),
    ]);
    return { workspaceId: invite.workspaceId };
  });

  r.patch("/workspace/members/:userId", { onRequest: [app.member("OWNER")], schema: { tags: ["workspace"], params: z.object({ userId: z.string() }), body: z.object({ role: RoleZ }) } }, async (req) => {
    const m = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: req.params.userId, workspaceId: req.ctx.workspaceId } } });
    if (!m) throw notFound("Member");
    if (m.role === "OWNER" && req.body.role !== "OWNER") {
      const owners = await prisma.membership.count({ where: { workspaceId: req.ctx.workspaceId, role: "OWNER" } });
      if (owners < 2) throw badRequest("A workspace needs at least one owner");
    }
    await audit(req.ctx.workspaceId, req.ctx.userId, "member.role", "Membership", m.id, { from: m.role, to: req.body.role });
    return prisma.membership.update({ where: { id: m.id }, data: { role: req.body.role } });
  });

  r.delete("/workspace/members/:userId", { onRequest: [app.member("ADMIN")], schema: { tags: ["workspace"], params: z.object({ userId: z.string() }) } }, async (req) => {
    const m = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: req.params.userId, workspaceId: req.ctx.workspaceId } } });
    if (!m) throw notFound("Member");
    if (m.role === "OWNER") throw badRequest("Change the owner's role before removing them");
    await prisma.membership.delete({ where: { id: m.id } });
    await prisma.conversation.updateMany({ where: { workspaceId: req.ctx.workspaceId, assigneeId: m.userId }, data: { assigneeId: null } });
    await audit(req.ctx.workspaceId, req.ctx.userId, "member.remove", "Membership", m.id);
    return { ok: true };
  });
}
