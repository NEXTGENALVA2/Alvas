import { env } from "./config/env.ts";
import { buildApp } from "./app.ts";
import { startRealtime } from "./realtime.ts";
import { registerJobs, scheduleRepeating } from "./jobs/index.ts";
import { shouldRunWorkersInApi, startWorkers } from "./lib/queue.ts";
import { prisma } from "./lib/prisma.ts";

registerJobs();
const app = await buildApp();
const io = startRealtime(app);
const workers = shouldRunWorkersInApi() ? startWorkers((m) => app.log.info(m)) : [];
await scheduleRepeating();

await app.listen({ port: env.PORT, host: env.HOST });
app.log.info(`AI provider: ${env.AI_PROVIDER}${env.AI_PROVIDER === "claude" ? ` (${env.AI_MODEL})` : " (rule-based demo replies; set ANTHROPIC_API_KEY for real AI)"}`);
app.log.info(`API docs: ${env.PUBLIC_URL}/docs`);

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    app.log.info(`${sig}, shutting down`);
    await Promise.allSettled(workers.map((w) => w.close()));
    io.close();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
