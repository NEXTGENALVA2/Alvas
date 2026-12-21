import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { shapeFor, shapedUrl, sniff } from "../src/services/media.ts";
import { app, prisma, signIn } from "./helpers.ts";

type Caller = Awaited<ReturnType<typeof signIn>>;
let owner: Caller;
let care: Caller;

beforeAll(async () => {
  [owner, care] = [await signIn("ayesha@example.com"), await signIn("care@example.com")];
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

/** Builds a multipart body by hand, as a browser would send it. */
function form(data: Buffer, filename: string, type = "application/octet-stream") {
  const b = "----dakghor" + Math.random().toString(16).slice(2);
  const body = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`), data, Buffer.from(`\r\n--${b}--\r\n`)]);
  return { body, type: `multipart/form-data; boundary=${b}` };
}
async function upload(who: Caller, data: Buffer, filename = "photo.jpg") {
  const f = form(data, filename);
  const res = await app.inject({ method: "POST", url: "/api/v1/media", payload: f.body, headers: { authorization: `Bearer ${who.token}`, "x-workspace-id": who.workspaceId, "content-type": f.type } });
  return { status: res.statusCode, body: res.json() };
}
// A wide photo with camera data (EXIF) that says it was taken sideways.
const photo = () => sharp({ create: { width: 1600, height: 900, channels: 3, background: "#c0392b" } }).jpeg().withMetadata({ orientation: 6, exif: { IFD0: { Make: "SecretPhone" } } }).toBuffer();

describe("media library", () => {
  it("knows files by their bytes, not their names", async () => {
    expect(sniff(await photo())?.kind).toBe("image");
    expect(sniff(Buffer.from("\0\0\0\x18ftypmp42", "latin1"))?.mime).toBe("video/mp4");
    expect(sniff(Buffer.from("\0\0\0\x18ftypheic", "latin1"))).toBeNull();
    expect(sniff(Buffer.from("<html><script>"))).toBeNull();
  });

  it("uploads a picture upright, without camera data, and serves it publicly", async () => {
    const r = await upload(owner, await photo());
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ kind: "image", width: 900, height: 1600 }); // turned upright
    const file = await app.inject({ method: "GET", url: new URL(r.body.url).pathname });
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("image/jpeg");
    const meta = await sharp(file.rawPayload).metadata();
    expect(meta.exif).toBeUndefined();
    expect(file.rawPayload.includes("SecretPhone")).toBe(false);
  });

  it("refuses a file that only pretends to be a picture", async () => {
    const r = await upload(owner, Buffer.from("<script>alert(1)</script>"), "cat.jpg");
    expect(r.status).toBe(400);
  });

  it("refuses paths that leave the folder", async () => {
    for (const p of ["/files/../.env", "/files/..%2f..%2fpackage.json", "/files/x/y.jpg"]) expect((await app.inject({ method: "GET", url: p })).statusCode).toBe(404);
  });

  it("lists, previews and deletes only the shop's own files", async () => {
    const mine = await upload(owner, await photo());
    const list = await owner("GET", "/media");
    expect(list.body.items.some((m: { id: string }) => m.id === mine.body.id)).toBe(true);
    expect(list.body.storage.used).toBeGreaterThan(0);

    const preview = await app.inject({ method: "GET", url: `/api/v1/media/${mine.body.id}/shape/9x16`, headers: { authorization: `Bearer ${owner.token}`, "x-workspace-id": owner.workspaceId } });
    expect(await sharp(preview.rawPayload).metadata()).toMatchObject({ width: 1080, height: 1920 });

    // A file from another shop is invisible and cannot be deleted from here.
    const elsewhere = await prisma.mediaFile.create({ data: { workspaceId: (await prisma.workspace.create({ data: { name: "Other shop", slug: `other-${Date.now()}` } })).id, kind: "image", mime: "image/jpeg", key: `k-${Date.now()}`, url: `u-${Date.now()}`, bytes: 1 } });
    expect((await owner("GET", "/media")).body.items.some((m: { id: string }) => m.id === elsewhere.id)).toBe(false);
    expect((await owner("DELETE", `/media/${elsewhere.id}`)).status).toBe(404);

    expect((await care("DELETE", `/media/${mine.body.id}`)).status).toBe(403); // a view-only login cannot delete
    expect((await owner("DELETE", `/media/${mine.body.id}`)).status).toBe(200);
    expect((await owner("DELETE", `/media/${mine.body.id}`)).status).toBe(404);
    expect((await app.inject({ method: "GET", url: new URL(mine.body.url).pathname })).statusCode).toBe(404); // the file is gone too
  });
});

describe("pictures in every platform's shape", () => {
  it("picks the right shape for each place", () => {
    expect(shapeFor("INSTAGRAM", "post")).toBe("4:5");
    expect(shapeFor("INSTAGRAM", "reel")).toBe("9:16");
    expect(shapeFor("YOUTUBE", "story")).toBe("9:16");
    expect(shapeFor("PINTEREST", "post")).toBe("2:3");
    expect(shapeFor("X", "post")).toBe("16:9");
    expect(shapeFor("TELEGRAM", "post")).toBeNull();
  });

  it("makes each shape once, keeps the whole picture, and leaves outside links alone", async () => {
    const up = await upload(owner, await photo());
    const tall = await shapedUrl(owner.workspaceId, up.body.url, "4:5");
    expect(tall).not.toBe(up.body.url);
    expect(await shapedUrl(owner.workspaceId, up.body.url, "4:5")).toBe(tall); // cached
    const file = await app.inject({ method: "GET", url: new URL(tall).pathname });
    expect(await sharp(file.rawPayload).metadata()).toMatchObject({ width: 1080, height: 1350 });
    await shapedUrl(owner.workspaceId, up.body.url, "16:9");
    const row = await prisma.mediaFile.findUniqueOrThrow({ where: { id: up.body.id } });
    expect(Object.keys(row.variants as object).sort()).toEqual(["16:9", "4:5"]);
    expect(await shapedUrl(owner.workspaceId, "https://example.com/a.jpg", "4:5")).toBe("https://example.com/a.jpg");
    // Another shop cannot get copies of this shop's pictures.
    expect(await shapedUrl(care.workspaceId === owner.workspaceId ? "00000000-0000-0000-0000-000000000000" : care.workspaceId, up.body.url, "1:1")).toBe(up.body.url);
  });
});
