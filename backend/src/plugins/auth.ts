import fp from "fastify-plugin";
import jwt from "@fastify/jwt";
import type { FastifyReply, FastifyRequest } from "fastify";
import { env } from "../config/env.ts";
import { prisma } from "../lib/prisma.ts";
import { forbidden, unauthorized, badRequest } from "../lib/errors.ts";
import type { Role } from "../generated/prisma/enums.ts";
import { check, effective, moduleForPath, withoutCosts, type Permissions } from "../services/permissions.ts";

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string; name: string };
    user: { sub: string; name: string };
  }
}

export interface RequestContext {
  userId: string;
  workspaceId: string;
  role: Role;
  /** What this member may see and change: the owner's custom set, or the role's default. */
  perms: Permissions;
  /** True when the owner set custom permissions for this member. */
  custom: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    ctx: RequestContext;
  }
  interface FastifyInstance {
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    /** Signed-in user who is a member of the workspace in the X-Workspace-Id header, with at least `min` role. */
    member: (min?: Role) => (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

const RANK: Record<Role, number> = { VIEWER: 0, AGENT: 1, ADMIN: 2, OWNER: 3 };

export default fp(async (app) => {
  await app.register(jwt, { secret: env.JWT_SECRET, sign: { expiresIn: env.ACCESS_TOKEN_TTL } });

  // Cost and profit are taken out here, for every route, so a new one can't forget to.
  app.addHook("preSerialization", async (req, _reply, payload) => (req.ctx && !req.ctx.perms.flags.seeProfit ? withoutCosts(payload) : payload));

  app.decorate("authenticate", async (req: FastifyRequest) => {
    try {
      await req.jwtVerify();
    } catch {
      throw unauthorized();
    }
  });

  app.decorate("member", (min: Role = "VIEWER") => async (req: FastifyRequest) => {
    try {
      await req.jwtVerify();
    } catch {
      throw unauthorized();
    }
    const header = req.headers["x-workspace-id"];
    const workspaceId = Array.isArray(header) ? header[0] : header;
    if (!workspaceId) throw badRequest("Send the X-Workspace-Id header");
    const m = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: req.user.sub, workspaceId } } });
    if (!m) throw forbidden("You are not a member of this workspace");
    if (!m.active) throw forbidden("Your access to this business is paused. Ask the owner.");
    const perms = effective(m.role, m.permissions);
    const custom = m.role !== "OWNER" && m.permissions != null;
    if (m.role !== "OWNER") {
      if (min === "OWNER") throw forbidden("Only the owner can do this");
      const path = req.url;
      // With custom permissions the module level decides, not the role. Routes outside every module keep the role check.
      if (!(custom && moduleForPath(path))) {
        if (RANK[m.role] < RANK[min]) throw forbidden(`This needs the ${min.toLowerCase()} role or higher`);
      }
      const verdict = check(perms, req.method, path);
      if (!verdict.ok) throw forbidden(verdict.reason);
    }
    req.ctx = { userId: req.user.sub, workspaceId, role: m.role, perms, custom };
    if (!m.lastSeenAt || Date.now() - m.lastSeenAt.getTime() > 5 * 60_000) {
      prisma.membership.update({ where: { id: m.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
    }
  });
});
