import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { measure, textFor } from "../src/channels/postText.ts";
import { fitCaption } from "../src/services/captionFit.ts";
import { app, prisma, signIn } from "./helpers.ts";

type Caller = Awaited<ReturnType<typeof signIn>>;
let owner: Caller;
beforeAll(async () => {
  owner = await signIn("ayesha@example.com");
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const long = [
  "✨ ঈদ অফার: সব চার্জারে ১০% ছাড়!",
  "আমাদের 65W ফাস্ট চার্জার এখন মাত্র ৳১,৪৯০। ল্যাপটপ, ফোন আর ট্যাবলেট সব চার্জ হয়।",
  "সারা দেশে ক্যাশ অন ডেলিভারি। ঢাকায় ১-২ দিনে, ঢাকার বাইরে ২-৩ দিনে পৌঁছে যাবে।",
  "অর্ডার করতে ইনবক্স করুন অথবা কমেন্টে \"দাম\" লিখুন। স্টক সীমিত, শুক্রবার পর্যন্ত অফার চলবে।".repeat(3),
  "#EidOffer #Charger #OnlineShopBD #CashOnDelivery #Dhaka",
].join("\n");
const post = (caption: string, link: string | null = null) => ({ caption, mediaUrls: ["x"], link, format: "post" as const });

describe("captions that fit every platform", () => {
  it("leaves a caption that fits alone", () => {
    expect(fitCaption("MESSENGER", post(long))).toBe(long);
    expect(fitCaption("X", post("Short and sweet"))).toBe("Short and sweet");
  });

  it("shortens for X, Bluesky, Threads and Pinterest without cutting words, and keeps the first line", () => {
    for (const type of ["X", "BLUESKY", "THREADS", "PINTEREST", "MASTODON"] as const) {
      const out = fitCaption(type, post(long, "https://shop.example.com/eid-offer-chargers"));
      const sent = textFor(type, post(out, "https://shop.example.com/eid-offer-chargers"), true);
      expect(measure(type, sent), type).toBeLessThanOrEqual({ X: 280, BLUESKY: 300, THREADS: 500, PINTEREST: 500, MASTODON: 500 }[type]);
      expect(out.startsWith("✨ ঈদ অফার"), type).toBe(true);
    }
  });

  it("drops hashtags before words", () => {
    const text = "Charger 65W, only 1490 Tk. Cash on delivery.\n" + "#tag".repeat(1) + " #a #b #c #d #e #f #g #h #i #j #k #l #m #n #o #p #q #r #s #t #u #v #w #x #y #z #aa #bb #cc #dd #ee #ff #gg #hh #ii #jj #kk #ll #mm #nn #oo #pp #qq #rr #ss #tt #uu #vv";
    const out = fitCaption("X", post(text));
    expect(out.startsWith("Charger 65W, only 1490 Tk. Cash on delivery.")).toBe(true);
    expect(out.endsWith("…")).toBe(false);
  });

  it("makes a version for each short page through the API", async () => {
    const channels = await prisma.channel.findMany({ where: { workspaceId: owner.workspaceId } });
    const fb = channels.find((c) => c.type === "MESSENGER");
    const x = channels.find((c) => c.type === "X") ?? (await prisma.channel.create({ data: { workspaceId: owner.workspaceId, type: "X", name: "Shop on X", externalId: `x-${Date.now()}` } }));
    const r = await owner("POST", "/posts/caption/fit", { caption: long, channelIds: [x.id, ...(fb ? [fb.id] : [])], hasMedia: true });
    expect(r.status).toBe(200);
    expect(measure("X", r.body.perChannel[x.id])).toBeLessThanOrEqual(280);
    if (fb) expect(r.body.perChannel[fb.id]).toBeUndefined(); // Facebook takes the long caption as it is
  });

  it("turns speech into text for the caption writer (demo without a key)", async () => {
    const b = "----v";
    const body = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="voice.webm"\r\nContent-Type: audio/webm\r\n\r\n`), Buffer.alloc(2000, 1), Buffer.from(`\r\n--${b}--\r\n`)]);
    const res = await app.inject({ method: "POST", url: "/api/v1/posts/caption/voice", payload: body, headers: { authorization: `Bearer ${owner.token}`, "x-workspace-id": owner.workspaceId, "content-type": `multipart/form-data; boundary=${b}` } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ demo: true });
  });
});
