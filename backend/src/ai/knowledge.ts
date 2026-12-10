import { prisma } from "../lib/prisma.ts";

/** Split text into ~800 character chunks on paragraph and sentence breaks. */
export function chunkText(text: string, size = 800): string[] {
  const parts = text.replace(/\r/g, "").split(/\n{2,}|(?<=[.!?।])\s+/);
  const chunks: string[] = [];
  let cur = "";
  for (const p of parts) {
    if ((cur + " " + p).length > size && cur) {
      chunks.push(cur.trim());
      cur = "";
    }
    cur += (cur ? " " : "") + p;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

/** Index a knowledge source: fetch the website if needed, chunk, store. Runs on the knowledge queue. */
export async function indexKnowledgeSource(sourceId: string) {
  const src = await prisma.knowledgeSource.findUnique({ where: { id: sourceId } });
  if (!src || src.type === "CATALOG") return;
  await prisma.knowledgeSource.update({ where: { id: src.id }, data: { status: "INDEXING", error: null } });
  try {
    let text = src.content ?? "";
    if (src.type === "WEBSITE" && src.url) {
      const res = await fetch(src.url, { signal: AbortSignal.timeout(20000), headers: { "user-agent": "DakghorBot/1.0" } });
      const html = await res.text();
      text = html
        .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/g, " ")
        .replace(/\s{2,}/g, " ")
        .slice(0, 200_000);
    }
    const chunks = chunkText(text);
    await prisma.$transaction([
      prisma.knowledgeChunk.deleteMany({ where: { sourceId: src.id } }),
      prisma.knowledgeChunk.createMany({ data: chunks.map((t, i) => ({ workspaceId: src.workspaceId, sourceId: src.id, position: i, text: t })) }),
      prisma.knowledgeSource.update({ where: { id: src.id }, data: { status: "INDEXED", content: src.type === "WEBSITE" ? text : src.content } }),
    ]);
  } catch (err: any) {
    await prisma.knowledgeSource.update({ where: { id: src.id }, data: { status: "FAILED", error: String(err?.message ?? err).slice(0, 500) } });
  }
}

/**
 * Keyword search over knowledge chunks with Postgres full-text search ('simple' config works for Bangla and English).
 * Swap for pgvector embeddings later without changing callers.
 */
export async function searchKnowledge(workspaceId: string, query: string, limit = 4): Promise<{ text: string; title: string }[]> {
  const words = Array.from(new Set(query.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])).slice(0, 12);
  if (words.length) {
    const tsq = words.map((w) => w.replace(/'/g, "")).join(" | ");
    const rows = await prisma.$queryRaw<{ text: string; title: string }[]>`
      SELECT c."text", s."title"
      FROM "KnowledgeChunk" c JOIN "KnowledgeSource" s ON s."id" = c."sourceId"
      WHERE c."workspaceId" = ${workspaceId}
        AND to_tsvector('simple', c."text") @@ to_tsquery('simple', ${tsq})
      ORDER BY ts_rank(to_tsvector('simple', c."text"), to_tsquery('simple', ${tsq})) DESC
      LIMIT ${limit}`;
    if (rows.length) return rows;
  }
  // Small knowledge bases: hand over the first chunks so policies are always in view.
  const rows = await prisma.knowledgeChunk.findMany({ where: { workspaceId }, orderBy: { position: "asc" }, take: limit, include: { source: true } });
  return rows.map((r) => ({ text: r.text, title: r.source.title }));
}
