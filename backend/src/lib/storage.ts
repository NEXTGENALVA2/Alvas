/**
 * Where uploaded and generated files live.
 * - local: a folder on this computer, served at PUBLIC_URL/files/... (fine on a laptop or one server)
 * - s3: any S3-compatible bucket (Cloudflare R2, Amazon S3, Backblaze B2, MinIO), served from S3_PUBLIC_URL
 * Social platforms fetch pictures and videos from these links, so in production they must be public https links.
 */
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DeleteObjectCommand, GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { env } from "../config/env.ts";

const trim = (s: string) => s.replace(/\/+$/, "");
export const LOCAL_DIR = path.resolve(env.STORAGE_DIR);

let s3: S3Client | null = null;
const client = () =>
  (s3 ??= new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT || undefined,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID ?? "", secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "" },
    forcePathStyle: Boolean(env.S3_ENDPOINT),
  }));

/** Keys are made by Dakghor (<workspace>/<uuid>.<ext>); anything else is refused so a key can never leave the folder. */
const SAFE_KEY = /^[0-9a-f-]{36}\/[0-9a-f-]{36}(-[0-9x]+)?\.(jpg|png|webp|gif|mp4|mov|webm|m4a|mp3|wav|ogg)$/;
export const isSafeKey = (key: string) => SAFE_KEY.test(key);

export function publicUrl(key: string) {
  return env.STORAGE_DRIVER === "s3" ? `${trim(env.S3_PUBLIC_URL ?? "")}/${key}` : `${trim(env.PUBLIC_URL)}/files/${key}`;
}

export async function putFile(key: string, body: Buffer | Readable, mime: string) {
  if (!isSafeKey(key)) throw new Error(`Unsafe storage key ${key}`);
  if (env.STORAGE_DRIVER === "s3") {
    await new Upload({ client: client(), params: { Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: mime, CacheControl: "public, max-age=31536000, immutable" } }).done();
  } else {
    const file = path.join(LOCAL_DIR, key);
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    if (Buffer.isBuffer(body)) await fs.promises.writeFile(file, body);
    else await pipeline(body, fs.createWriteStream(file));
  }
  return publicUrl(key);
}

export async function readFile(key: string): Promise<Buffer> {
  if (!isSafeKey(key)) throw new Error(`Unsafe storage key ${key}`);
  if (env.STORAGE_DRIVER === "s3") {
    const res = await client().send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }
  return fs.promises.readFile(path.join(LOCAL_DIR, key));
}

export async function deleteFile(key: string) {
  if (!isSafeKey(key)) return;
  if (env.STORAGE_DRIVER === "s3") await client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  else await fs.promises.rm(path.join(LOCAL_DIR, key), { force: true });
}

/** The storage key behind one of our own links, or null for a link to somewhere else. */
export function keyOf(url: string): string | null {
  const base = env.STORAGE_DRIVER === "s3" ? `${trim(env.S3_PUBLIC_URL ?? "")}/` : `${trim(env.PUBLIC_URL)}/files/`;
  if (!url.startsWith(base)) return null;
  const key = url.slice(base.length);
  return isSafeKey(key) ? key : null;
}
