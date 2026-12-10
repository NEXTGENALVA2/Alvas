import { Redis } from "ioredis";
import { env } from "../config/env.ts";

export const redisEnabled = Boolean(env.REDIS_URL);

/** New connection each call: BullMQ and Socket.IO adapters each need their own. */
export function createRedis(): Redis {
  if (!redisEnabled) throw new Error("REDIS_URL is not set");
  return new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
}
