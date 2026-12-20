import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { useTransport } from "../src/lib/email.ts";
import { app, call, newAddress, prisma, signIn } from "./helpers.ts";

type Caller = Awaited<ReturnType<typeof signIn>>;
let owner: Caller;
let care: Caller;
let content: Caller;
let counter: Caller;
const run = Date.now();
const sent: { to: string; subject: string; text: string }[] = [];

beforeAll(async () => {
  useTransport({ sendMail: async (m) => void sent.push(m) });
  [owner, care, content, counter] = [await signIn("ayesha@example.com"), await signIn("care@example.com"), await signIn("content@example.com"), await signIn("counter@example.com")];
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const tokenIn = (text: string) => decodeURIComponent(text.match(/token=([\w.%-]+)/)![1]);
const cable = () => prisma.product.findFirstOrThrow({ where: { workspaceId: owner.workspaceId, sku: "CBL-C1" } });
const signUp = async (email: string, shop = "Test Shop") => call("POST", "/auth/signup", { name: "Test Owner", email, password: "password123", workspaceName: shop }, { "x-forwarded-for": newAddress() });

describe("signing in", () => {
  it("refuses a wrong password and a missing token", async () => {
    expect((await call("POST", "/auth/login", { email: "ayesha@example.com", password: "nope-nope" }, { "x-forwarded-for": newAddress() })).status).toBe(401);
    expect((await call("GET", "/orders")).status).toBe(401);
  });
  it("stops password guessing after 10 tries a minute", async () => {
    const from = { "x-forwarded-for": newAddress() };
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await call("POST", "/auth/login", { email: "nobody@example.com", password: "x" }, from)).status);
    expect(codes[0]).toBe(401);
    expect(codes[10]).toBe(429);
  });
  it("rotates the refresh token and signs out everywhere when an old one is used again", async () => {
    const first = (await signUp(`rotate${run}@example.com`)).body.refreshToken;
    const second = await call("POST", "/auth/refresh", { refreshToken: first });
    expect(second.status).toBe(200);
    expect((await call("POST", "/auth/refresh", { refreshToken: first })).status).toBe(401);
    expect((await call("POST", "/auth/refresh", { refreshToken: second.body.refreshToken })).status).toBe(401);
  });
});

describe("password reset by email", () => {
  it("emails a link that works once, and says the same for unknown addresses", async () => {
    const email = `reset${run}@example.com`;
    await signUp(email);
    const known = await call("POST", "/auth/forgot", { email }, { "x-forwarded-for": newAddress() });
    const unknown = await call("POST", "/auth/forgot", { email: `nobody${run}@example.com` }, { "x-forwarded-for": newAddress() });
    expect(unknown.body).toEqual(known.body);
    const mails = sent.filter((m) => m.subject.includes("password"));
    expect(mails.map((m) => m.to)).toEqual([email]);

    const token = tokenIn(mails[0].text);
    expect((await call("POST", "/auth/reset", { token, password: "a-new-password" })).status).toBe(200);
    expect((await call("POST", "/auth/reset", { token, password: "another-one-1" })).status).toBe(400);
    await signIn(email, "a-new-password");
    await expect(signIn(email, "password123")).rejects.toThrow();
  });
});

describe("invites", () => {
  it("emails the link and only lets the invited address join", async () => {
    const email = `invited${run}@example.com`;
    const made = await owner("POST", "/workspace/invites", { email, role: "AGENT" });
    expect(made.body.emailed).toBe(true);
    const token = tokenIn(sent.find((m) => m.to === email)!.text);

    const other = (await signUp(`other${run}@example.com`)).body.accessToken;
    expect((await call("POST", "/invites/accept", { token }, { authorization: `Bearer ${other}` })).status).toBe(403);
    const right = (await signUp(email)).body.accessToken;
    expect((await call("POST", "/invites/accept", { token }, { authorization: `Bearer ${right}` })).body.workspaceId).toBe(owner.workspaceId);
  });
  it("still gives the link when the mail server is down", async () => {
    useTransport({ sendMail: async () => Promise.reject(new Error("down")) });
    const r = await owner("POST", "/workspace/invites", { email: `down${run}@example.com`, role: "VIEWER" });
    useTransport({ sendMail: async (m) => void sent.push(m) });
    expect(r.status).toBe(201);
    expect(r.body.emailed).toBe(false);
    expect(r.body.link).toContain("http://shop.test/invite?token=");
  });
});

describe("what each login may do", () => {
  it("keeps staff out of pages they were not given", async () => {
    expect((await owner("GET", "/users")).status).toBe(200);
    expect((await care("GET", "/users")).status).toBe(403);
    expect((await content("GET", "/orders")).status).toBe(403);
    expect((await counter("GET", "/conversations")).status).toBe(403);
    expect((await care("GET", "/orders")).status).toBe(200);
  });
  it("hides cost prices from customer care", async () => {
    const mine = (await owner("GET", "/products")).text;
    const theirs = await care("GET", "/products");
    expect(mine).toMatch(/"costPaisa":[1-9]/);
    expect(theirs.status).toBe(200);
    expect(theirs.text).not.toMatch(/"costPaisa":[1-9]/);
  });
  it("hides them in orders and stock too, and for a seller who may download data", async () => {
    const costs = /"(costPaisa|costBreakdown|unitCostPaisa|cogsPaisa|profitPaisa|marginPct|worthPaisa)"/;
    expect((await owner("GET", "/orders")).text).toMatch(costs);
    expect((await care("GET", "/orders")).text).not.toMatch(costs);
    expect((await counter("GET", "/locations")).text).not.toMatch(costs);

    const email = `export${run}@example.com`;
    const made = await owner("POST", "/users", { name: "Exporter", email, password: "password123", permissions: { modules: { products: "view", data: "view" }, flags: { export: true } } });
    expect(made.status).toBe(201);
    const csv = await (await signIn(email))("GET", "/export/products.csv");
    expect(csv.status).toBe(200);
    expect(csv.text).toContain("CBL-C1");
    expect(csv.text.split("\n")[0]).not.toContain("cost");
    expect((await owner("GET", "/export/products.csv")).text.split("\n")[0]).toContain("cost");
  });
  it("never shows one shop's orders to another", async () => {
    const order = await prisma.order.findFirstOrThrow({ where: { workspaceId: owner.workspaceId } });
    const r = await signUp(`stranger${run}@example.com`, "Other Shop");
    const token = { authorization: `Bearer ${r.body.accessToken}` };
    expect((await call("GET", `/orders/${order.id}`, undefined, { ...token, "x-workspace-id": r.body.workspaceId })).status).toBe(404);
    expect((await call("GET", "/orders", undefined, { ...token, "x-workspace-id": owner.workspaceId })).status).toBe(403);
  });
});

describe("selling", () => {
  it("takes stock for an order and puts it back when cancelled", async () => {
    const before = (await cable()).stock;
    const made = await owner("POST", "/orders", { items: [{ sku: "CBL-C1", quantity: 2 }], customerName: "Test Buyer", phone: "01799999001", address: "Test Road, Dhaka", deliveryChargeTaka: 60 });
    expect(made.status).toBe(201);
    expect(made.body.totalPaisa).toBe(2 * 35_000 + 6_000);
    expect((await cable()).stock).toBe(before - 2);
    expect((await owner("PATCH", `/orders/${made.body.id}/status`, { status: "CANCELLED" })).status).toBe(200);
    expect((await cable()).stock).toBe(before);
  });
  it("refuses to sell more than there is", async () => {
    const before = (await cable()).stock;
    const r = await owner("POST", "/orders", { items: [{ sku: "CBL-C1", quantity: 100_000 }], customerName: "Test Buyer", address: "Test Road, Dhaka" });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
    expect((await cable()).stock).toBe(before);
  });
  it("rings up a counter sale and keeps only what is owed", async () => {
    const p = await cable();
    const r = await counter("POST", "/pos/sales", { items: [{ productId: p.id, quantity: 1 }], payments: [{ method: "cash", amount: 500 }] });
    expect(r.status).toBe(201);
    expect(r.body.order.totalPaisa).toBe(35_000);
    expect(r.body.order.paidPaisa).toBe(35_000);
  });
  it("won't finish a counter sale that isn't paid", async () => {
    const p = await cable();
    expect((await counter("POST", "/pos/sales", { items: [{ productId: p.id, quantity: 1 }], payments: [] })).status).toBe(400);
  });
});

describe("the shop's website", () => {
  it("uses the shop's own price, whatever the visitor sends", async () => {
    const p = await cable();
    const r = await call("POST", "/storefront/example-gadget/checkout", { items: [{ productId: p.id, quantity: 1, unitPrice: 1, pricePaisa: 1 }], name: "Web Buyer", phone: "01799999002", address: "Test Road, Dhaka" }, { "x-forwarded-for": newAddress() });
    expect(r.status).toBe(201);
    expect(r.body.totalPaisa).toBeGreaterThanOrEqual(35_000);
  });
  it("refuses a blocked phone, however it is written", async () => {
    const p = await cable();
    await owner("POST", "/lists", { list: "block", kind: "phone", value: "01799999003", reason: "test" });
    const r = await call("POST", "/storefront/example-gadget/checkout", { items: [{ productId: p.id, quantity: 1 }], name: "Blocked", phone: "+880 1799-999003", address: "Test Road, Dhaka" }, { "x-forwarded-for": newAddress() });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
  });
  it("has a page, sitemap and product data for Google", async () => {
    const home = await app.inject({ url: "/s/example-gadget" });
    expect(home.statusCode).toBe(200);
    expect(home.body).toContain("application/ld+json");
    const map = await app.inject({ url: "/s/example-gadget/sitemap.xml" });
    expect(map.body).toContain("<urlset");
  });
});

describe("webhooks", () => {
  const body = JSON.stringify({ object: "page", entry: [] });
  const post = (signature: string) => app.inject({ method: "POST", url: "/api/v1/webhooks/meta", payload: body, headers: { "content-type": "application/json", "x-hub-signature-256": signature } });
  it("accept Meta's signature and nothing else", async () => {
    expect((await post("sha256=wrong")).statusCode).toBe(401);
    expect((await post(`sha256=${createHmac("sha256", "meta-test-secret").update(body).digest("hex")}`)).statusCode).toBe(200);
  });
});
