import { prisma } from "./prisma.ts";

export const currentPeriod = (d = new Date()) => d.toISOString().slice(0, 7);

export async function addUsage(workspaceId: string, { aiCredits = 0, messages = 0 }: { aiCredits?: number; messages?: number }) {
  const period = currentPeriod();
  await prisma.usageRecord.upsert({
    where: { workspaceId_period: { workspaceId, period } },
    create: { workspaceId, period, aiCredits, messages },
    update: { aiCredits: { increment: aiCredits }, messages: { increment: messages } },
  });
}

export async function creditsLeft(workspaceId: string): Promise<{ used: number; limit: number; left: number }> {
  const [usage, settings] = await Promise.all([
    prisma.usageRecord.findUnique({ where: { workspaceId_period: { workspaceId, period: currentPeriod() } } }),
    prisma.aiSettings.findUnique({ where: { workspaceId } }),
  ]);
  const used = usage?.aiCredits ?? 0;
  const limit = settings?.monthlyCreditLimit ?? 10000;
  return { used, limit, left: Math.max(0, limit - used) };
}
