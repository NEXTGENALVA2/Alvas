/**
 * Team logins and what each one may do.
 * The owner (or anyone with edit on "Users and permissions") adds a login for a staff member with a password they pick,
 * then gives it a preset like "Customer care" or ticks module by module.
 */
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { badRequest, conflict, forbidden, notFound } from "../lib/errors.ts";
import { audit } from "../lib/audit.ts";
import { effective, meta, normalize, PRESETS } from "../services/permissions.ts";

const RoleZ = z.enum(["ADMIN", "AGENT", "VIEWER"]);
const PermZ = z.object({ modules: z.record(z.string(), z.enum(["none", "view", "edit"])).optional(), flags: z.record(z.string(), z.boolean()).optional() });
const UserParam = z.object({ userId: z.string() });

function view(m: any, me: string) {
  const perms = effective(m.role, m.permissions);
  return {
    userId: m.userId, name: m.user.name, email: m.user.email, phone: m.user.phone, role: m.role, title: m.title, active: m.active,
    custom: m.role !== "OWNER" && m.permissions != null, permissions: perms, lastSeenAt: m.lastSeenAt, since: m.createdAt, isMe: m.userId === me,
    preset: PRESETS.find((p) => JSON.stringify(p.permissions) === JSON.stringify(perms))?.key ?? null,
  };
}

export default async function userRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** The signed-in member's own access, for hiding screens and buttons. */
  r.get("/users/me", { onRequest: [app.member()], schema: { tags: ["users"] } }, async (req) => {
    const m = await prisma.membership.findUniqueOrThrow({ where: { userId_workspaceId: { userId: req.ctx.userId, workspaceId: req.ctx.workspaceId } }, include: { user: true } });
    return view(m, req.ctx.userId);
  });

  r.get("/users/permissions/meta", { onRequest: [app.member()], schema: { tags: ["users"] } }, async () => meta());

  r.get("/users", { onRequest: [app.member("ADMIN")], schema: { tags: ["users"] } }, async (req) => {
    const rows = await prisma.membership.findMany({ where: { workspaceId: req.ctx.workspaceId }, include: { user: true }, orderBy: [{ role: "asc" }, { createdAt: "asc" }] });
    return rows.map((m) => view(m, req.ctx.userId));
  });

  r.post(
    "/users",
    {
      onRequest: [app.member("ADMIN")],
      schema: {
        tags: ["users"],
        body: z.object({
          name: z.string().trim().min(2).max(80),
          email: z.string().trim().email(),
          phone: z.string().trim().max(20).optional(),
          password: z.string().min(8, "Use at least 8 characters").max(100).optional(),
          title: z.string().trim().max(60).optional(),
          role: RoleZ.default("AGENT"),
          preset: z.string().optional(),
          permissions: PermZ.optional(),
        }),
      },
    },
    async (req, reply) => {
      const b = req.body;
      const email = b.email.toLowerCase();
      const preset = b.preset ? PRESETS.find((p) => p.key === b.preset) : undefined;
      if (b.preset && !preset) throw badRequest("Unknown preset");
      const role = preset?.role ?? b.role;
      if (role === "ADMIN" && req.ctx.role !== "OWNER") throw forbidden("Only the owner can add someone with full access");
      const permissions = b.permissions ? normalize(b.permissions, role) : preset ? preset.permissions : null;

      let user = await prisma.user.findUnique({ where: { email } });
      if (user) {
        const already = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId: req.ctx.workspaceId } } });
        if (already) throw conflict(`${email} is already in this business`);
      } else {
        if (!b.password) throw badRequest("Set a password for the new login");
        if (b.phone && (await prisma.user.findUnique({ where: { phone: b.phone } }))) throw conflict("Another login uses this phone number");
        user = await prisma.user.create({ data: { name: b.name, email, phone: b.phone || null, passwordHash: await bcrypt.hash(b.password, 11) } });
      }
      const m = await prisma.membership.create({
        data: { userId: user.id, workspaceId: req.ctx.workspaceId, role, title: b.title || preset?.label || null, permissions: (permissions as any) ?? undefined, createdById: req.ctx.userId },
        include: { user: true },
      });
      await audit(req.ctx.workspaceId, req.ctx.userId, "user.create", "Membership", m.id, { email, role, preset: preset?.key });
      return reply.code(201).send({ ...view(m, req.ctx.userId), existing: !b.password || undefined });
    },
  );

  r.patch(
    "/users/:userId",
    {
      onRequest: [app.member("ADMIN")],
      schema: {
        tags: ["users"],
        params: UserParam,
        body: z.object({
          name: z.string().trim().min(2).max(80).optional(),
          title: z.string().trim().max(60).nullable().optional(),
          role: RoleZ.optional(),
          active: z.boolean().optional(),
          preset: z.string().optional(),
          /** null puts the member back on their role's default access. */
          permissions: PermZ.nullable().optional(),
        }),
      },
    },
    async (req) => {
      const m = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: req.params.userId, workspaceId: req.ctx.workspaceId } } });
      if (!m) throw notFound("User");
      if (m.role === "OWNER") throw badRequest("The owner always has full access");
      if (m.userId === req.ctx.userId) throw badRequest("You can't change your own access");
      const b = req.body;
      const preset = b.preset ? PRESETS.find((p) => p.key === b.preset) : undefined;
      if (b.preset && !preset) throw badRequest("Unknown preset");
      const role = preset?.role ?? b.role ?? m.role;
      if ((role === "ADMIN" || m.role === "ADMIN") && req.ctx.role !== "OWNER") throw forbidden("Only the owner can change someone with full access");
      const data: any = {};
      if (b.title !== undefined) data.title = b.title;
      if (b.active !== undefined) data.active = b.active;
      if (role !== m.role) data.role = role;
      if (preset) data.permissions = preset.permissions;
      // Prisma wants DbNull to set a JSON column back to SQL NULL (role default access).
      if (b.permissions !== undefined) data.permissions = b.permissions === null ? Prisma.DbNull : normalize(b.permissions, role);
      const updated = await prisma.membership.update({ where: { id: m.id }, data, include: { user: true } });
      if (b.name) await prisma.user.update({ where: { id: m.userId }, data: { name: b.name } });
      if (b.active === false) await prisma.conversation.updateMany({ where: { workspaceId: req.ctx.workspaceId, assigneeId: m.userId }, data: { assigneeId: null } });
      await audit(req.ctx.workspaceId, req.ctx.userId, "user.update", "Membership", m.id, { ...b, permissions: b.permissions ? "custom" : b.permissions });
      return view({ ...updated, user: { ...updated.user, name: b.name ?? updated.user.name } }, req.ctx.userId);
    },
  );

  /** Set a new password for a login the business created. Not allowed for someone who also owns another business. */
  r.post("/users/:userId/password", { onRequest: [app.member("ADMIN")], schema: { tags: ["users"], params: UserParam, body: z.object({ password: z.string().min(8, "Use at least 8 characters").max(100) }) } }, async (req) => {
    const m = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: req.params.userId, workspaceId: req.ctx.workspaceId } } });
    if (!m) throw notFound("User");
    if (m.role === "OWNER" && m.userId !== req.ctx.userId) throw forbidden("You can't change the owner's password");
    if (m.createdById == null && m.userId !== req.ctx.userId) throw forbidden("This person made their own login. They can reset their password from the sign-in page.");
    await prisma.user.update({ where: { id: m.userId }, data: { passwordHash: await bcrypt.hash(req.body.password, 11) } });
    await prisma.refreshToken.updateMany({ where: { userId: m.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(req.ctx.workspaceId, req.ctx.userId, "user.password", "Membership", m.id);
    return { ok: true };
  });

  r.delete("/users/:userId", { onRequest: [app.member("ADMIN")], schema: { tags: ["users"], params: UserParam } }, async (req) => {
    const m = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: req.params.userId, workspaceId: req.ctx.workspaceId } } });
    if (!m) throw notFound("User");
    if (m.role === "OWNER") throw badRequest("The owner can't be removed");
    if (m.userId === req.ctx.userId) throw badRequest("You can't remove yourself");
    if (m.role === "ADMIN" && req.ctx.role !== "OWNER") throw forbidden("Only the owner can remove someone with full access");
    await prisma.membership.delete({ where: { id: m.id } });
    await prisma.conversation.updateMany({ where: { workspaceId: req.ctx.workspaceId, assigneeId: m.userId }, data: { assigneeId: null } });
    await prisma.refreshToken.updateMany({ where: { userId: m.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(req.ctx.workspaceId, req.ctx.userId, "user.remove", "Membership", m.id);
    return { ok: true };
  });
}
