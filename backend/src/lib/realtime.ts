import type { Server } from "socket.io";
import { Emitter } from "@socket.io/redis-emitter";
import { createRedis, redisEnabled } from "./redis.ts";

/**
 * Server events the frontend listens to (room workspace:<id>):
 * message.created, message.updated, conversation.updated, comment.created, comment.updated,
 * order.updated, lead.updated, notification.created, ai.replied
 */
export type RealtimeEvent =
  | "message.created"
  | "message.updated"
  | "conversation.updated"
  | "comment.created"
  | "comment.updated"
  | "order.updated"
  | "lead.updated"
  | "notification.created"
  | "ai.replied"
  | "call.incoming"
  | "call.updated"
  | "automation.ran"
  | "post.updated";

let io: Server | null = null;
let emitter: Emitter | null = null;

export function attachIo(server: Server) {
  io = server;
}

function target() {
  if (io) return io;
  if (!emitter && redisEnabled) emitter = new Emitter(createRedis());
  return emitter;
}

export function emitToWorkspace(workspaceId: string, event: RealtimeEvent, payload: unknown) {
  target()?.to(`workspace:${workspaceId}`).emit(event, payload);
}

export function emitToUser(userId: string, event: RealtimeEvent, payload: unknown) {
  target()?.to(`user:${userId}`).emit(event, payload);
}

export function emitToRoom(room: string, event: string, payload: unknown) {
  target()?.to(room).emit(event, payload);
}
