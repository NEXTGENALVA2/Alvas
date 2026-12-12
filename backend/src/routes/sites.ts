import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";
import { env } from "../config/env.ts";
import { audit } from "../lib/audit.ts";
import { countryFromPhone } from "../integrations/common.ts";
import { BLOCKS, BLOCK_TYPES, DEFAULT_THEME, type Block, type Theme } from "../sites/blocks.ts";
import { TEMPLATES, templateOf } from "../sites/templates.ts";
import { renderNotFound, renderPage, renderProductPage, type ProductLite, type RenderCtx } from "../sites/render.ts";
import { createOrder } from "../services/orders.ts";
import { contactByPhone } from "../services/calls.ts";
import { payPageUrl } from "../services/payments.ts";

const BlockZ = z.object({ id: z.string().min(1).max(40), type: z.enum(BLOCK_TYPES as [string, ...string[]]), props: z.record(z.string(), z.unknown()).default({}) });
const BlocksZ = z.array(BlockZ).max(80);
const ThemeZ = z.object({ primary: z.string().regex(/^#[0-9a-fA-F]{3,8}$/), background: z.string().regex(/^#[0-9a-fA-F]{3,8}$/), text: z.string().regex(/^#[0-9a-fA-F]{3,8}$/), font: z.enum(["system", "serif", "rounded", "bangla"]), radius: z.number().min(0).max(28) }).partial();
const PathZ = z.string().regex(/^\/([a-z0-9-]+)?$/, "A path like /about (lowercase letters, numbers and dashes)").refine((p) => !p.startsWith("/p/") && p !== "/p", "/p is kept for product pages");
const SlugZ = z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/, "Lowercase letters, numbers and dashes");

const base = () => env.PUBLIC_URL.replace(/\/$/, "");
const siteUrl = (s: { slug: string; customDomain: string | null }) => (s.customDomain ? `https://${s.customDomain}` : `${base()}/s/${s.slug}`);

async function catalog(workspaceId: string): Promise<ProductLite[]> {
  const rows = await prisma.product.findMany({ where: { workspaceId, active: true }, include: { variants: true }, orderBy: { name: "asc" } });
  return rows.map((p) => ({ id: p.id, sku: p.sku, name: p.name, description: p.description, pricePaisa: p.pricePaisa, stock: p.stock, images: p.images, variants: p.variants.map((v) => ({ id: v.id, name: v.name, pricePaisa: v.pricePaisa, stock: v.stock })) }));
}

async function siteFor(workspaceId: string, id: string) {
  const s = await prisma.site.findFirst({ where: { id, workspaceId }, include: { pages: { orderBy: [{ sort: "asc" }, { path: "asc" }] } } });
  if (!s) throw notFound("Site");
  return s;
}

const view = (s: Awaited<ReturnType<typeof siteFor>>) => ({
  id: s.id,
  name: s.name,
  slug: s.slug,
  customDomain: s.customDomain,
  theme: { ...DEFAULT_THEME, ...((s.theme as object) ?? {}) },
  url: siteUrl(s),
  publishedAt: s.publishedAt,
  // Draft differs from what visitors see.
  unpublishedChanges: s.pages.some((p) => JSON.stringify(p.blocks) !== JSON.stringify(p.publishedBlocks)),
  pages: s.pages.map((p) => ({ id: p.id, path: p.path, title: p.title, blocks: p.blocks, showInNav: p.showInNav, sort: p.sort, published: p.publishedBlocks !== null })),
});

async function uniqueSlug(wanted: string) {
  const root = wanted.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "shop";
  for (let i = 0; i < 50; i++) {
    const s = i ? `${root}-${i + 1}` : root;
    if (!(await prisma.site.findUnique({ where: { slug: s } }))) return s;
  }
  return `${root}-${Date.now().toString(36)}`;
}

export default async function siteRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/sites/blocks", { onRequest: [app.member()], schema: { tags: ["sites"] } }, async () => ({
    blocks: BLOCKS,
    templates: TEMPLATES.map((t) => ({ key: t.key, name: t.name, description: t.description, theme: t.theme })),
  }));

  r.get("/sites", { onRequest: [app.member()], schema: { tags: ["sites"] } }, async (req) => {
    const rows = await prisma.site.findMany({ where: { workspaceId: req.ctx.workspaceId }, include: { pages: { orderBy: [{ sort: "asc" }, { path: "asc" }] } }, orderBy: { createdAt: "asc" } });
    return rows.map(view);
  });

  r.post("/sites", { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], body: z.object({ name: z.string().min(1).max(80).optional(), template: z.string().default("gadget") }) } }, async (req, reply) => {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId } });
    const t = templateOf(req.body.template);
    const name = req.body.name ?? ws.name;
    const site = await prisma.site.create({
      data: {
        workspaceId: ws.id,
        name,
        slug: await uniqueSlug(ws.slug),
        theme: t.theme as any,
        pages: { create: t.pages(name).map((p, i) => ({ path: p.path, title: p.title, blocks: p.blocks as any, sort: i })) },
      },
    });
    await audit(ws.id, req.ctx.userId, "site.create", "Site", site.id, { template: t.key });
    return reply.code(201).send(view(await siteFor(ws.id, site.id)));
  });

  r.get("/sites/:id", { onRequest: [app.member()], schema: { tags: ["sites"], params: z.object({ id: z.string() }) } }, async (req) => view(await siteFor(req.ctx.workspaceId, req.params.id)));

  r.patch(
    "/sites/:id",
    { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string() }), body: z.object({ name: z.string().min(1).max(80).optional(), slug: SlugZ.optional(), theme: ThemeZ.optional(), customDomain: z.string().regex(/^([a-z0-9-]+\.)+[a-z]{2,}$/i).nullish() }) } },
    async (req) => {
      const s = await siteFor(req.ctx.workspaceId, req.params.id);
      const b = req.body;
      if (b.slug && b.slug !== s.slug && (await prisma.site.findUnique({ where: { slug: b.slug } }))) throw conflict("That address is taken");
      if (b.customDomain && (await prisma.site.findFirst({ where: { customDomain: b.customDomain.toLowerCase(), id: { not: s.id } } }))) throw conflict("That domain is used by another site");
      await prisma.site.update({
        where: { id: s.id },
        data: { name: b.name, slug: b.slug, customDomain: b.customDomain === undefined ? undefined : (b.customDomain?.toLowerCase() ?? null), theme: b.theme ? ({ ...DEFAULT_THEME, ...((s.theme as object) ?? {}), ...b.theme } as any) : undefined },
      });
      refreshDomains().catch(() => {});
      return view(await siteFor(req.ctx.workspaceId, s.id));
    },
  );

  r.delete("/sites/:id", { onRequest: [app.member("OWNER")], schema: { tags: ["sites"], params: z.object({ id: z.string() }) } }, async (req) => {
    const s = await siteFor(req.ctx.workspaceId, req.params.id);
    await prisma.site.delete({ where: { id: s.id } });
    return { ok: true };
  });

  // ---- pages ----
  r.post("/sites/:id/pages", { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string() }), body: z.object({ title: z.string().min(1).max(60), path: PathZ, copyFrom: z.string().optional() }) } }, async (req, reply) => {
    const s = await siteFor(req.ctx.workspaceId, req.params.id);
    if (s.pages.some((p) => p.path === req.body.path)) throw conflict(`There is already a page at ${req.body.path}`);
    const home = s.pages.find((p) => p.path === "/");
    // A new page starts with the same header and footer as the home page.
    const frame = ((home?.blocks as unknown as Block[]) ?? []).filter((b) => ["announcement", "header", "footer"].includes(b.type));
    const src = req.body.copyFrom ? s.pages.find((p) => p.id === req.body.copyFrom) : null;
    const blocks = src ? (src.blocks as unknown as Block[]) : [...frame.filter((b) => b.type !== "footer"), { id: `b${Date.now().toString(36)}`, type: "text", props: { heading: req.body.title, body: "" } }, ...frame.filter((b) => b.type === "footer")];
    const page = await prisma.sitePage.create({ data: { siteId: s.id, title: req.body.title, path: req.body.path, blocks: blocks as any, sort: s.pages.length } });
    return reply.code(201).send(page);
  });

  r.patch(
    "/sites/:id/pages/:pageId",
    { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string(), pageId: z.string() }), body: z.object({ title: z.string().min(1).max(60).optional(), path: PathZ.optional(), blocks: BlocksZ.optional(), showInNav: z.boolean().optional(), sort: z.number().int().min(0).optional() }) } },
    async (req) => {
      const s = await siteFor(req.ctx.workspaceId, req.params.id);
      const page = s.pages.find((p) => p.id === req.params.pageId);
      if (!page) throw notFound("Page");
      if (req.body.path && req.body.path !== page.path) {
        if (page.path === "/") throw badRequest("The home page always lives at /");
        if (s.pages.some((p) => p.path === req.body.path)) throw conflict(`There is already a page at ${req.body.path}`);
      }
      return prisma.sitePage.update({ where: { id: page.id }, data: { ...req.body, blocks: req.body.blocks as any } });
    },
  );

  r.delete("/sites/:id/pages/:pageId", { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string(), pageId: z.string() }) } }, async (req) => {
    const s = await siteFor(req.ctx.workspaceId, req.params.id);
    const page = s.pages.find((p) => p.id === req.params.pageId);
    if (!page) throw notFound("Page");
    if (page.path === "/") throw badRequest("The home page can't be deleted");
    await prisma.sitePage.delete({ where: { id: page.id } });
    return { ok: true };
  });

  /** Draw a page as visitors would see it, from unsaved blocks if given. Used by the editor's live preview. */
  r.post(
    "/sites/:id/preview",
    { onRequest: [app.member()], schema: { tags: ["sites"], params: z.object({ id: z.string() }), body: z.object({ pageId: z.string(), blocks: BlocksZ.optional(), theme: ThemeZ.optional(), selectedId: z.string().nullish() }) } },
    async (req, reply) => {
      const s = await siteFor(req.ctx.workspaceId, req.params.id);
      const page = s.pages.find((p) => p.id === req.body.pageId);
      if (!page) throw notFound("Page");
      const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { currency: true } });
      const ctx: RenderCtx = {
        siteName: s.name,
        slug: s.slug,
        theme: { ...DEFAULT_THEME, ...((s.theme as object) ?? {}), ...(req.body.theme ?? {}) } as Theme,
        currency: ws.currency,
        products: await catalog(req.ctx.workspaceId),
        nav: s.pages.filter((p) => p.showInNav).map((p) => ({ title: p.title, path: p.path })),
        basePath: `/s/${s.slug}`,
        mode: "preview",
        selectedId: req.body.selectedId,
        currentPath: page.path,
      };
      return reply.type("text/html; charset=utf-8").send(renderPage({ title: page.title, blocks: (req.body.blocks ?? page.blocks) as unknown as Block[] }, ctx));
    },
  );

  r.post("/sites/:id/publish", { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string() }) } }, async (req) => {
    const s = await siteFor(req.ctx.workspaceId, req.params.id);
    await prisma.$transaction([...s.pages.map((p) => prisma.sitePage.update({ where: { id: p.id }, data: { publishedBlocks: p.blocks as any } })), prisma.site.update({ where: { id: s.id }, data: { publishedAt: new Date() } })]);
    await audit(req.ctx.workspaceId, req.ctx.userId, "site.publish", "Site", s.id);
    return view(await siteFor(req.ctx.workspaceId, s.id));
  });

  r.post("/sites/:id/unpublish", { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string() }) } }, async (req) => {
    const s = await siteFor(req.ctx.workspaceId, req.params.id);
    await prisma.site.update({ where: { id: s.id }, data: { publishedAt: null } });
    return view(await siteFor(req.ctx.workspaceId, s.id));
  });
}

// ---------------- public storefront ----------------

/** Custom domains -> site slug, kept in memory so the URL rewrite stays synchronous. */
const domains = new Map<string, string>();
export async function refreshDomains() {
  const rows = await prisma.site.findMany({ where: { customDomain: { not: null }, publishedAt: { not: null } }, select: { slug: true, customDomain: true } });
  domains.clear();
  for (const r of rows) domains.set(r.customDomain!, r.slug);
}
/** Fastify rewriteUrl: a request to shop.example.com/about is served as /s/<slug>/about. */
export function rewriteForDomain(host: string | undefined, url: string) {
  const h = (host ?? "").split(":")[0].toLowerCase();
  const slug = h && domains.get(h);
  if (!slug || /^\/(api|docs|socket\.io|widget\.js|health|s\/)/.test(url)) return url;
  return `/s/${slug}${url === "/" ? "" : url}`;
}

export async function storefrontRoutes(app: FastifyInstance) {
  const html = (reply: FastifyReply, code: number, body: string) => reply.code(code).type("text/html; charset=utf-8").header("cache-control", "public, max-age=30").send(body);

  async function serve(req: FastifyRequest<{ Params: { slug: string; "*"?: string } }>, reply: FastifyReply) {
    const site = await prisma.site.findUnique({ where: { slug: req.params.slug }, include: { pages: { orderBy: [{ sort: "asc" }, { path: "asc" }] }, workspace: { select: { currency: true } } } });
    if (!site) return html(reply, 404, renderNotFound("Not found", "There is no shop at this address."));
    if (!site.publishedAt) return html(reply, 404, renderNotFound(site.name, "This shop's website is coming soon."));
    const rest = (req.params["*"] ?? "").replace(/\/+$/, "");
    const path = `/${rest}`;
    const host = String(req.headers.host ?? "").split(":")[0].toLowerCase();
    const ctx: RenderCtx = {
      siteName: site.name,
      slug: site.slug,
      theme: { ...DEFAULT_THEME, ...((site.theme as object) ?? {}) } as Theme,
      currency: site.workspace.currency,
      products: await catalog(site.workspaceId),
      nav: site.pages.filter((p) => p.showInNav && p.publishedBlocks).map((p) => ({ title: p.title, path: p.path })),
      basePath: site.customDomain && host === site.customDomain ? "" : `/s/${site.slug}`,
      mode: "live",
      currentPath: path,
    };
    if (rest.startsWith("p/")) {
      const sku = decodeURIComponent(rest.slice(2));
      const product = ctx.products.find((p) => p.sku.toLowerCase() === sku.toLowerCase());
      const home = site.pages.find((p) => p.path === "/");
      if (!product) return html(reply, 404, renderNotFound(site.name, "That product is not available."));
      return html(reply, 200, renderProductPage(product, ((home?.publishedBlocks ?? []) as unknown as Block[]), ctx));
    }
    const page = site.pages.find((p) => p.path === path && p.publishedBlocks);
    if (!page) return html(reply, 404, renderNotFound(site.name, "Page not found."));
    return html(reply, 200, renderPage({ title: page.title, blocks: page.publishedBlocks as unknown as Block[] }, ctx));
  }
  app.get("/s/:slug", { schema: { hide: true } }, serve);
  app.get("/s/:slug/*", { schema: { hide: true } }, serve);
}

/** Checkout from the published website. Public; creates an order like one taken in chat. */
export async function storefrontApi(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.post(
    "/storefront/:slug/checkout",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        tags: ["storefront"],
        params: z.object({ slug: z.string() }),
        body: z.object({
          items: z.array(z.object({ productId: z.string(), variantId: z.string().optional(), quantity: z.number().int().min(1).max(50) })).min(1).max(30),
          name: z.string().min(1).max(80),
          phone: z.string().min(6).max(20),
          address: z.string().min(3).max(300),
          email: z.string().email().optional(),
          note: z.string().max(300).optional(),
          payment: z.enum(["COD", "ONLINE"]).default("COD"),
          country: z.string().regex(/^[A-Za-z]{2}$/).optional(),
        }),
      },
    },
    async (req, reply) => {
      const site = await prisma.site.findUnique({ where: { slug: req.params.slug } });
      if (!site || !site.publishedAt) throw notFound("Shop");
      const b = req.body;
      const ws = site.workspaceId;
      const existing = await contactByPhone(ws, b.phone);
      const contact = existing ?? (await prisma.contact.create({ data: { workspaceId: ws, name: b.name, phone: b.phone, email: b.email, address: b.address, source: "Website" } }));
      const order = await createOrder({
        workspaceId: ws,
        contactId: contact.id,
        items: b.items,
        customerName: b.name,
        phone: b.phone,
        address: b.address,
        paymentMode: b.payment === "ONLINE" ? "ONLINE" : "COD",
        note: b.note,
        actorType: "SYSTEM",
        source: "STOREFRONT",
        channelType: "WEB",
        status: "PENDING",
        customerCountry: b.country?.toUpperCase() ?? countryFromPhone(b.phone),
        eventNote: "Ordered on the website",
      });
      await prisma.notification.create({ data: { workspaceId: ws, type: "order", title: `New website order #${order.number}`, body: `${b.name}, ${order.totalPaisa / 100}`, link: `#/orders/${order.number}` } }).catch(() => {});
      return reply.code(201).send({ number: order.number, totalPaisa: order.totalPaisa, payUrl: b.payment === "ONLINE" ? payPageUrl(order.id) : null });
    },
  );
}
