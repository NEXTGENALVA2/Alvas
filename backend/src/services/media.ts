/**
 * The shop's media library: uploads, checks, and copies of each picture in the shape every platform wants.
 * Pictures are never cropped to fit: they sit on a blurred copy of themselves, so nothing in them is lost.
 */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { env } from "../config/env.ts";
import { badRequest } from "../lib/errors.ts";
import { prisma } from "../lib/prisma.ts";
import { deleteFile, keyOf, putFile, readFile } from "../lib/storage.ts";

export type Shape = "1:1" | "4:5" | "9:16" | "16:9" | "2:3" | "4:3";
const SIZES: Record<Shape, [number, number]> = { "1:1": [1080, 1080], "4:5": [1080, 1350], "9:16": [1080, 1920], "16:9": [1920, 1080], "2:3": [1000, 1500], "4:3": [1200, 900] };
export const SHAPES = Object.keys(SIZES) as Shape[];

/**
 * The shape each platform shows best. null = post the picture as it is.
 * Feed posts get the tallest shape the feed allows (more of the screen); stories and reels are full screen.
 */
export function shapeFor(type: string, format: "post" | "reel" | "story"): Shape | null {
  if (format !== "post" && ["MESSENGER", "INSTAGRAM", "TIKTOK", "YOUTUBE", "PINTEREST"].includes(type)) return type === "PINTEREST" ? "2:3" : "9:16";
  const shapes: Record<string, Shape> = { MESSENGER: "4:5", INSTAGRAM: "4:5", THREADS: "4:5", TIKTOK: "9:16", PINTEREST: "2:3", X: "16:9", LINKEDIN: "1:1", BLUESKY: "1:1", GOOGLE_BUSINESS: "4:3" };
  return shapes[type] ?? null;
}

const MB = 1024 * 1024;
export const LIMITS = { image: 20 * MB, video: 300 * MB, audio: 20 * MB };

/** What a file really is, from its first bytes; the name and the browser's word for it are not trusted. */
export function sniff(head: Buffer): { kind: "image" | "video" | "audio"; mime: string; ext: string } | null {
  const at = (o: number, s: string) => head.subarray(o, o + s.length).toString("latin1") === s;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: "image", mime: "image/jpeg", ext: "jpg" };
  if (at(0, "\x89PNG")) return { kind: "image", mime: "image/png", ext: "png" };
  if (at(0, "RIFF") && at(8, "WEBP")) return { kind: "image", mime: "image/webp", ext: "webp" };
  if (at(0, "GIF8")) return { kind: "image", mime: "image/gif", ext: "gif" };
  if (at(4, "ftyp")) {
    const brand = head.subarray(8, 12).toString("latin1");
    if (/^(heic|heix|mif1|msf1|avif)/.test(brand)) return null; // iPhone HEIC and AVIF: not supported everywhere yet
    if (/^M4A/.test(brand)) return { kind: "audio", mime: "audio/mp4", ext: "m4a" };
    if (brand === "qt  ") return { kind: "video", mime: "video/quicktime", ext: "mov" };
    return { kind: "video", mime: "video/mp4", ext: "mp4" };
  }
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return { kind: "video", mime: "video/webm", ext: "webm" };
  if (at(0, "ID3") || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return { kind: "audio", mime: "audio/mpeg", ext: "mp3" };
  if (at(0, "RIFF") && at(8, "WAVE")) return { kind: "audio", mime: "audio/wav", ext: "wav" };
  if (at(0, "OggS")) return { kind: "audio", mime: "audio/ogg", ext: "ogg" };
  return null;
}

export async function storageUsed(workspaceId: string) {
  const sum = await prisma.mediaFile.aggregate({ where: { workspaceId }, _sum: { bytes: true } });
  return { used: sum._sum.bytes ?? 0, limit: env.STORAGE_LIMIT_MB * MB };
}
async function ensureRoom(workspaceId: string, bytes: number) {
  const { used, limit } = await storageUsed(workspaceId);
  if (used + bytes > limit) throw badRequest(`Your media storage is full (${Math.round(limit / MB)} MB). Delete old files first.`);
}

/**
 * A picture as platforms want it: upright, no hidden camera data (such as where it was taken), at most 4096 px,
 * JPEG unless it has see-through parts.
 */
async function cleanImage(input: Buffer) {
  let img = sharp(input, { failOn: "error", limitInputPixels: 80_000_000 }).rotate();
  const meta = await img.metadata();
  if (!meta.width || !meta.height) throw badRequest("This picture could not be read");
  img = img.resize({ width: 4096, height: 4096, fit: "inside", withoutEnlargement: true });
  const png = meta.hasAlpha && meta.format !== "jpeg";
  const { data, info } = await (png ? img.png({ compressionLevel: 9 }) : img.jpeg({ quality: 88, mozjpeg: true })).toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, mime: png ? "image/png" : "image/jpeg", ext: png ? "png" : "jpg" };
}

/** Saves a picture (any time) or a finished file already checked. */
export async function saveImage(workspaceId: string, input: Buffer, opts: { name?: string | null; userId?: string | null; source?: string } = {}) {
  const img = await cleanImage(input);
  await ensureRoom(workspaceId, img.data.length);
  const id = randomUUID();
  const key = `${workspaceId}/${id}.${img.ext}`;
  const url = await putFile(key, img.data, img.mime);
  return prisma.mediaFile.create({ data: { id, workspaceId, kind: "image", mime: img.mime, key, url, bytes: img.data.length, width: img.width, height: img.height, name: opts.name?.slice(0, 200) ?? null, source: opts.source ?? "upload", createdById: opts.userId ?? null } });
}

/** Saves a video or sound as it came. Its size and length are read when it is made into posts. */
export async function saveFile(workspaceId: string, data: Buffer, kind: "video" | "audio", mime: string, ext: string, opts: { name?: string | null; userId?: string | null; source?: string } = {}) {
  await ensureRoom(workspaceId, data.length);
  const id = randomUUID();
  const key = `${workspaceId}/${id}.${ext}`;
  const url = await putFile(key, data, mime);
  return prisma.mediaFile.create({ data: { id, workspaceId, kind, mime, key, url, bytes: data.length, name: opts.name?.slice(0, 200) ?? null, source: opts.source ?? "upload", createdById: opts.userId ?? null } });
}

/** Puts the picture, whole, on a blurred and darkened copy of itself in the asked shape. */
export async function fitImage(input: Buffer, shape: Shape) {
  const [w, h] = SIZES[shape];
  const meta = await sharp(input).metadata();
  const ratio = (meta.width ?? 1) / (meta.height ?? 1);
  // Close enough: fill the frame and trim a sliver instead of adding thin bars.
  if (Math.abs(ratio / (w / h) - 1) < 0.04) return sharp(input).resize(w, h, { fit: "cover" }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  const [back, front] = await Promise.all([
    sharp(input).resize(w, h, { fit: "cover" }).blur(40).modulate({ brightness: 0.8 }).toBuffer(),
    sharp(input).resize(w, h, { fit: "inside" }).toBuffer(),
  ]);
  return sharp(back).composite([{ input: front, gravity: "center" }]).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

/**
 * The link to a copy of one of the shop's own pictures in the asked shape, made the first time it is needed.
 * Links to pictures elsewhere, and videos, are returned as they are.
 */
export async function shapedUrl(workspaceId: string, url: string, shape: Shape | null): Promise<string> {
  if (!shape || !keyOf(url)) return url;
  const file = await prisma.mediaFile.findFirst({ where: { workspaceId, url, kind: "image" } });
  if (!file) return url;
  const done = (file.variants as Record<string, string>)[shape];
  if (done) return done;
  const data = await fitImage(await readFile(file.key), shape);
  const key = `${workspaceId}/${file.id}-${shape.replace(":", "x")}.jpg`;
  const made = await putFile(key, data, "image/jpeg");
  // Read again and merge, so two shapes made at the same time both stay.
  await prisma.$transaction(async (tx) => {
    const now = await tx.mediaFile.findUniqueOrThrow({ where: { id: file.id } });
    await tx.mediaFile.update({ where: { id: file.id }, data: { variants: { ...(now.variants as object), [shape]: made }, bytes: now.bytes + data.length } });
  });
  return made;
}

export async function removeMedia(workspaceId: string, id: string) {
  const file = await prisma.mediaFile.findFirst({ where: { id, workspaceId } });
  if (!file) return false;
  const variants = Object.values(file.variants as Record<string, string>).map(keyOf).filter((k): k is string => Boolean(k));
  await Promise.all([file.key, ...variants].map((k) => deleteFile(k).catch(() => {})));
  await prisma.mediaFile.delete({ where: { id } });
  return true;
}
