import { prisma } from "../lib/prisma.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";

export const TAG_COLORS = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"] as const;

/** Starting tags, like the labels shops use in Meta Business Suite. */
export const DEFAULT_TAGS: { name: string; color: (typeof TAG_COLORS)[number] }[] = [
  { name: "New order", color: "blue" },
  { name: "Order placed", color: "green" },
  { name: "Follow up", color: "yellow" },
  { name: "Price asked", color: "teal" },
  { name: "Cancel request", color: "red" },
  { name: "Exchange request", color: "orange" },
  { name: "Complaint", color: "red" },
  { name: "Paid", color: "green" },
  { name: "VIP", color: "purple" },
  { name: "Wholesale", color: "pink" },
];

export async function ensureDefaultTags(workspaceId: string) {
  const n = await prisma.conversationTag.count({ where: { workspaceId } });
  if (n) return;
  await prisma.conversationTag.createMany({ data: DEFAULT_TAGS.map((t, i) => ({ workspaceId, name: t.name, color: t.color, sort: i })), skipDuplicates: true });
}

export async function listTags(workspaceId: string) {
  await ensureDefaultTags(workspaceId);
  const tags = await prisma.conversationTag.findMany({ where: { workspaceId }, orderBy: [{ sort: "asc" }, { name: "asc" }] });
  const counts = await prisma.$queryRaw<{ tag: string; n: bigint }[]>`
    SELECT t AS tag, count(*) AS n FROM "Conversation", unnest(tags) AS t WHERE "workspaceId" = ${workspaceId} GROUP BY t`;
  const byName = new Map(counts.map((c) => [c.tag, Number(c.n)]));
  return tags.map((t) => ({ id: t.id, name: t.name, color: t.color, sort: t.sort, chats: byName.get(t.name) ?? 0 }));
}

/** Add tags to a chat, creating any tag the workspace does not have yet. */
export async function addTags(workspaceId: string, conversationId: string, names: string[]) {
  const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (!clean.length) return;
  const conv = await prisma.conversation.findFirst({ where: { id: conversationId, workspaceId } });
  if (!conv) return;
  for (const name of clean) {
    await prisma.conversationTag.upsert({ where: { workspaceId_name: { workspaceId, name } }, create: { workspaceId, name, color: DEFAULT_TAGS.find((t) => t.name === name)?.color ?? "gray", sort: 99 }, update: {} });
  }
  const tags = [...new Set([...conv.tags, ...clean])];
  if (tags.length === conv.tags.length) return;
  await prisma.conversation.update({ where: { id: conv.id }, data: { tags } });
  emitToWorkspace(workspaceId, "conversation.updated", { id: conv.id, tags });
}

export async function createTag(workspaceId: string, name: string, color: string) {
  const n = name.trim();
  if (!n) throw badRequest("Give the tag a name");
  if (await prisma.conversationTag.findUnique({ where: { workspaceId_name: { workspaceId, name: n } } })) throw conflict(`There is already a tag called ${n}`);
  const last = await prisma.conversationTag.findFirst({ where: { workspaceId }, orderBy: { sort: "desc" } });
  return prisma.conversationTag.create({ data: { workspaceId, name: n, color, sort: (last?.sort ?? 0) + 1 } });
}

/** Renaming a tag renames it on every chat that has it. */
export async function updateTag(workspaceId: string, id: string, data: { name?: string; color?: string; sort?: number }) {
  const t = await prisma.conversationTag.findFirst({ where: { id, workspaceId } });
  if (!t) throw notFound("Tag");
  const name = data.name?.trim();
  if (name && name !== t.name) {
    if (await prisma.conversationTag.findUnique({ where: { workspaceId_name: { workspaceId, name } } })) throw conflict(`There is already a tag called ${name}`);
    await prisma.$executeRaw`UPDATE "Conversation" SET tags = array_replace(tags, ${t.name}, ${name}) WHERE "workspaceId" = ${workspaceId} AND ${t.name} = ANY(tags)`;
  }
  return prisma.conversationTag.update({ where: { id }, data: { name: name || undefined, color: data.color, sort: data.sort } });
}

export async function deleteTag(workspaceId: string, id: string) {
  const t = await prisma.conversationTag.findFirst({ where: { id, workspaceId } });
  if (!t) throw notFound("Tag");
  await prisma.$executeRaw`UPDATE "Conversation" SET tags = array_remove(tags, ${t.name}) WHERE "workspaceId" = ${workspaceId} AND ${t.name} = ANY(tags)`;
  await prisma.conversationTag.delete({ where: { id } });
  return { ok: true };
}
