import fp from "fastify-plugin";
import jwt from "@fastify/jwt";
import type { FastifyReply, FastifyRequest } from "fastify";
import { env } from "../config/env.ts";
import { prisma } from "../lib/prisma.ts";
import { forbidden, unauthorized, badRequest } from "../lib/errors.ts";
import type { Role } from "../generated/prisma/enums.ts";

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
    if (RANK[m.role] < RANK[min]) throw forbidden(`This needs the ${min.toLowerCase()} role or higher`);
    req.ctx = { userId: req.user.sub, workspaceId, role: m.role };
  });
});
