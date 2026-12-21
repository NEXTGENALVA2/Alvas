import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { env } from "../config/env.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { prisma } from "../lib/prisma.ts";
import { LOCAL_DIR, isSafeKey, readFile } from "../lib/storage.ts";
import { LIMITS, SHAPES, fitImage, removeMedia, saveFile, saveImage, sniff, storageUsed, type Shape } from "../services/media.ts";

const view = (m: { id: string; kind: string; mime: string; url: string; bytes: number; width: number | null; height: number | null; durationMs: number | null; name: string | null; source: string; createdAt: Date }) => ({
  id: m.id, kind: m.kind, mime: m.mime, url: m.url, bytes: m.bytes, width: m.width, height: m.height, durationMs: m.durationMs, name: m.name, source: m.source, createdAt: m.createdAt,
});

export default async function mediaRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/media", { onRequest: [app.member()], schema: { tags: ["media"], querystring: z.object({ kind: z.enum(["image", "video", "audio"]).optional(), cursor: z.string().optional(), limit: z.coerce.number().min(1).max(100).default(40) }) } }, async (req) => {
    const rows = await prisma.mediaFile.findMany({
      where: { workspaceId: req.ctx.workspaceId, ...(req.query.kind ? { kind: req.query.kind } : {}) },
      orderBy: { createdAt: "desc" },
      take: req.query.limit + 1,
      ...(req.query.cursor ? { cursor: { id: req.query.cursor }, skip: 1 } : {}),
    });
    const more = rows.length > req.query.limit;
    return { items: rows.slice(0, req.query.limit).map(view), next: more ? rows[req.query.limit - 1].id : null, storage: await storageUsed(req.ctx.workspaceId) };
  });

  /** One picture, video or sound per request. The file is checked by its contents, not its name. */
  r.post("/media", { onRequest: [app.member("AGENT")], config: { rateLimit: { max: 60, timeWindow: "1 minute" } }, schema: { tags: ["media"], consumes: ["multipart/form-data"] } }, async (req, reply) => {
    const file = await req.file({ limits: { fileSize: LIMITS.video, files: 1 } });
    if (!file) throw badRequest("Attach a file");
    const data = await file.toBuffer().catch(() => {
      throw badRequest(`That file is too big. Pictures up to ${LIMITS.image / 1048576} MB, videos up to ${LIMITS.video / 1048576} MB.`);
    });
    const type = sniff(data.subarray(0, 32));
    if (!type) throw badRequest("Upload a JPG, PNG, WebP or GIF picture, an MP4, MOV or WebM video, or an MP3, M4A, WAV or OGG sound. iPhone HEIC photos: share them as JPG.");
    if (data.length > LIMITS[type.kind]) throw badRequest(`That ${type.kind} is too big (up to ${LIMITS[type.kind] / 1048576} MB).`);
    const opts = { name: file.filename, userId: req.ctx.userId };
    const saved = type.kind === "image" ? await saveImage(req.ctx.workspaceId, data, opts) : await saveFile(req.ctx.workspaceId, data, type.kind, type.mime, type.ext, opts);
    return reply.code(201).send(view(saved));
  });

  r.delete("/media/:id", { onRequest: [app.member("AGENT")], schema: { tags: ["media"], params: z.object({ id: z.string() }) } }, async (req) => {
    if (!(await removeMedia(req.ctx.workspaceId, req.params.id))) throw notFound("File");
    return { ok: true };
  });

  /** How a picture will look in each shape, without saving anything. */
  r.get("/media/:id/shape/:shape", { onRequest: [app.member()], schema: { tags: ["media"], params: z.object({ id: z.string(), shape: z.string() }) } }, async (req, reply) => {
    const shape = req.params.shape.replace("x", ":") as Shape;
    if (!SHAPES.includes(shape)) throw badRequest(`Shapes: ${SHAPES.join(", ")}`);
    const file = await prisma.mediaFile.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId, kind: "image" } });
    if (!file) throw notFound("Picture");
    const data = await fitImage(await readFile(file.key), shape);
    return reply.type("image/jpeg").header("cache-control", "private, max-age=3600").send(data);
  });
}

const TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg" };

/** Files kept on this computer (STORAGE_DRIVER=local), public so platforms can fetch them. Links are unguessable. */
export async function localFiles(app: FastifyInstance) {
  if (env.STORAGE_DRIVER !== "local") return;
  app.get<{ Params: { "*": string } }>("/files/*", { schema: { hide: true }, config: { rateLimit: false } }, async (req, reply) => {
    const key = req.params["*"];
    if (!isSafeKey(key)) throw notFound("File");
    const file = path.join(LOCAL_DIR, key);
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat) throw notFound("File");
    reply.header("content-length", stat.size).header("cache-control", "public, max-age=31536000, immutable").header("x-content-type-options", "nosniff");
    return reply.type(TYPES[key.split(".").pop()!] ?? "application/octet-stream").send(fs.createReadStream(file));
  });
}
