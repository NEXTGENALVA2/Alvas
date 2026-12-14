import { Queue, Worker, type JobsOptions } from "bullmq";
import { createRedis, redisEnabled } from "./redis.ts";
import { env } from "../config/env.ts";

/**
 * Job queues. With Redis, jobs go through BullMQ and a worker process (or the API itself) runs them.
 * Without Redis, jobs run in-process right after the request returns, so a laptop needs nothing extra.
 */
export const QUEUES = ["inbound", "ai-reply", "outbound", "comments", "knowledge", "insights", "courier", "ads", "posts"] as const;
export type QueueName = (typeof QUEUES)[number];

type Handler = (data: any) => Promise<void>;
const handlers = new Map<QueueName, Handler>();
const queues = new Map<QueueName, Queue>();

export function registerHandler(name: QueueName, fn: Handler) {
  handlers.set(name, fn);
}

const defaults: JobsOptions = { attempts: 3, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: 1000, removeOnFail: 5000 };

export async function enqueue(name: QueueName, data: unknown, opts: JobsOptions = {}) {
  if (!redisEnabled) {
    const fn = handlers.get(name);
    if (!fn) throw new Error(`No handler for queue ${name}`);
    const delay = opts.delay ?? 0;
    setTimeout(() => {
      fn(data).catch((err) => console.error(`[job ${name}] failed`, err));
    }, delay);
    return;
  }
  let q = queues.get(name);
  if (!q) {
    q = new Queue(name, { connection: createRedis() });
    queues.set(name, q);
  }
  await q.add(name, data, { ...defaults, ...opts });
}

export function startWorkers(log: (msg: string) => void = console.log) {
  if (!redisEnabled) {
    log("Queues: no REDIS_URL, jobs run in-process");
    return [];
  }
  const concurrency: Partial<Record<QueueName, number>> = { "ai-reply": 8, inbound: 16, outbound: 8 };
  return QUEUES.map((name) => {
    const fn = handlers.get(name);
    if (!fn) throw new Error(`No handler for queue ${name}`);
    const w = new Worker(name, async (job) => fn(job.data), { connection: createRedis(), concurrency: concurrency[name] ?? 4 });
    w.on("failed", (job, err) => console.error(`[job ${name}:${job?.id}] failed: ${err.message}`));
    log(`Worker started: ${name}`);
    return w;
  });
}

export const shouldRunWorkersInApi = () => !redisEnabled || env.RUN_WORKERS_IN_API;
