import { prisma } from "./prisma.ts";

export async function audit(workspaceId: string, actorId: string | null, action: string, entity: string, entityId?: string, data?: unknown) {
  await prisma.auditLog.create({ data: { workspaceId, actorId, action, entity, entityId, data: data as any } });
}
