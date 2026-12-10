import { prisma } from "./prisma.ts";
import { emitToWorkspace } from "./realtime.ts";

/** In-app notification for the whole workspace (userId null) or one person. */
export async function notify(workspaceId: string, n: { type: string; title: string; body?: string; link?: string; userId?: string | null }) {
  const row = await prisma.notification.create({ data: { workspaceId, userId: n.userId ?? null, type: n.type, title: n.title, body: n.body, link: n.link } });
  emitToWorkspace(workspaceId, "notification.created", row);
  return row;
}
