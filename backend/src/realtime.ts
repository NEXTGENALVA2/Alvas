import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import type { FastifyInstance } from "fastify";
import { env } from "./config/env.ts";
import { prisma } from "./lib/prisma.ts";
import { attachIo } from "./lib/realtime.ts";
import { createRedis, redisEnabled } from "./lib/redis.ts";

/**
 * Socket.IO on the same port as the API.
 * Agents: connect with auth { token: accessToken, workspaceId } and join workspace:<id> and user:<id>.
 * Widget visitors: auth { widgetToken } and join widget:<conversationId> for their own chat only.
 */
export function startRealtime(app: FastifyInstance) {
  const io = new Server(app.server, { cors: { origin: env.CORS_ORIGINS.split(",").map((s) => s.trim()), credentials: true }, path: "/socket.io" });
  if (redisEnabled) io.adapter(createAdapter(createRedis(), createRedis()));

  io.use(async (socket, next) => {
    try {
      const { token, workspaceId, widgetToken } = socket.handshake.auth as Record<string, string>;
      if (widgetToken) {
        const p = app.jwt.verify<{ sub: string; name: string }>(widgetToken);
        if (!p.sub.startsWith("widget:")) return next(new Error("unauthorized"));
        const identity = await prisma.contactIdentity.findUnique({ where: { channelType_externalUserId: { channelType: "WEB", externalUserId: p.sub.slice(7) } } });
        const conv = identity && (await prisma.conversation.findUnique({ where: { channelId_contactId: { channelId: p.name, contactId: identity.contactId } } }));
        if (conv) socket.join(`widget:${conv.id}`);
        return next();
      }
      const p = app.jwt.verify<{ sub: string }>(token);
      const m = await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: p.sub, workspaceId } } });
      if (!m) return next(new Error("forbidden"));
      socket.join(`workspace:${workspaceId}`);
      socket.join(`user:${p.sub}`);
      socket.data = { userId: p.sub, workspaceId };
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    // Typing indicator between agents looking at the same chat.
    socket.on("typing", (payload: { conversationId: string }) => {
      if (socket.data?.workspaceId) socket.to(`workspace:${socket.data.workspaceId}`).emit("typing", { conversationId: payload?.conversationId, userId: socket.data.userId });
    });
  });

  attachIo(io);
  return io;
}
