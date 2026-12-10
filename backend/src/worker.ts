import { registerJobs, scheduleRepeating } from "./jobs/index.ts";
import { startWorkers } from "./lib/queue.ts";
import { redisEnabled } from "./lib/redis.ts";
import { prisma } from "./lib/prisma.ts";

/** Separate worker process: scale it independently of the API (set RUN_WORKERS_IN_API=false on the API then). */
if (!redisEnabled) {
  console.error("The worker process needs REDIS_URL. Without Redis, jobs run inside the API process.");
  process.exit(1);
}
registerJobs();
const workers = startWorkers();
await scheduleRepeating();
console.log("Dakghor worker running");

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await Promise.allSettled(workers.map((w) => w.close()));
    await prisma.$disconnect();
    process.exit(0);
  });
}
