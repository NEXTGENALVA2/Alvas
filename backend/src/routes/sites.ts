import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";
import { env } from "../config/env.ts";
import { audit } from "../lib/audit.ts";
import { countryFromPhone } from "../integrations/common.ts";
import { BLOCKS, BLOCK_TYPES, DEFAULT_THEME, STYLE_FIELDS, type Block, type Theme } from "../sites/blocks.ts";
import { LANDING, TEMPLATES, templateOf } from "../sites/templates.ts";
import { renderInquiryPage, renderNotFound, renderPage, renderProductPage, type ProductLite, type RenderCtx, type SiteSettings } from "../sites/render.ts";
import { getSettings } from "../services/settings.ts";
import { checkoutGuard } from "../services/checkout.ts";
import { createInquiry } from "./shop.ts";
import { phoneKey } from "../services/orders.ts";
import { orderIdsWithPhone } from "../services/phones.ts";
import { upsertLead } from "../services/leads.ts";
import { notify } from "../lib/notify.ts";
import { createOrder } from "../services/orders.ts";
import { contactByPhone } from "../services/calls.ts";
import { payPageUrl } from "../services/payments.ts";
import { designToPage, imageFromLink, proxyImage } from "../sites/designImport.ts";

const BlockZ = z.object({ id: z.string().min(1).max(40), type: z.enum(BLOCK_TYPES as [string, ...string[]]), props: z.record(z.string(), z.unknown()).default({}) });
const BlocksZ = z.array(BlockZ).max(80);
const ThemeZ = z.object({ primary: z.string().regex(/^#[0-9a-fA-F]{3,8}$/), background: z.string().regex(/^#[0-9a-fA-F]{3,8}$/), text: z.string().regex(/^#[0-9a-fA-F]{3,8}$/), font: z.enum(["system", "serif", "rounded", "bangla"]), radius: z.number().min(0).max(28) }).partial();
const PathZ = z.string().regex(/^\/([a-z0-9-]+)?$/, "A path like /about (lowercase letters, numbers and dashes)").refine((p) => !p.startsWith("/p/") && p !== "/p", "/p is kept for product pages");
const SettingsZ = z.object({
  favicon: z.string().max(500).optional(),
  whatsapp: z.string().max(30).optional(),
  messenger: z.string().max(200).optional(),
  chatButton: z.boolean().optional(),
  chatWidget: z.boolean().optional(),
  metaPixelId: z.string().regex(/^(\d{6,20})?$/, "A Meta Pixel id is only digits").optional(),
  gaId: z.string().regex(/^(G-[A-Za-z0-9]{4,15})?$/, "A Google Analytics id looks like G-XXXXXXX").optional(),
});
const SlugZ = z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/, "Lowercase letters, numbers and dashes");

const base = () => env.PUBLIC_URL.replace(/\/$/, "");
const siteUrl = (s: { slug: string; customDomain: string | null }) => (s.customDomain ? `https://${s.customDomain}` : `${base()}/s/${s.slug}`);

async function catalog(workspaceId: string): Promise<ProductLite[]> {
  const rows = await prisma.product.findMany({
    where: { workspaceId, active: true },
    include: { variants: true, reviews: { where: { status: "APPROVED" }, orderBy: { createdAt: "desc" }, take: 30, select: { name: true, rating: true, text: true, reply: true, verified: true, createdAt: true } } },
    orderBy: { name: "asc" },
  });
  return rows.map((p) => ({
    id: p.id, sku: p.sku, name: p.name, description: p.description, pricePaisa: p.pricePaisa, stock: p.stock, images: p.images,
    variants: p.variants.map((v) => ({ id: v.id, name: v.name, pricePaisa: v.pricePaisa, stock: v.stock })),
    reviews: p.reviews,
    rating: p.reviews.length ? { average: Math.round((p.reviews.reduce((n, r) => n + r.rating, 0) / p.reviews.length) * 10) / 10, count: p.reviews.length } : null,
  }));
}

/** What the website's cart needs from the checkout and review settings. */
async function shopCtx(workspaceId: string) {
  const s = await getSettings(workspaceId);
  return { checkout: { cod: s.checkout.cod, online: s.checkout.online, askEmail: s.checkout.askEmail, paused: s.checkout.paused, pausedMessage: s.checkout.pausedMessage }, reviewsEnabled: s.reviews.enabled };
}

/** Pictures from your latest posts, for the "Social posts" block. */
const recentPosts = (workspaceId: string) => prisma.post.findMany({ where: { workspaceId, mediaUrl: { not: null } }, orderBy: { postedAt: "desc" }, take: 12, select: { mediaUrl: true, caption: true, url: true } });
const widgetKey = async (workspaceId: string) => (await prisma.channel.findFirst({ where: { workspaceId, type: "WEB", status: { not: "DISCONNECTED" } }, select: { publicKey: true } }))?.publicKey ?? null;
const settingsOf = (s: { settings: unknown }) => ((s.settings && typeof s.settings === "object" ? s.settings : {}) as SiteSettings);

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
  settings: settingsOf(s),
  url: siteUrl(s),
  publishedAt: s.publishedAt,
  // Draft differs from what visitors see.
  unpublishedChanges: s.pages.some((p) => JSON.stringify(p.blocks) !== JSON.stringify(p.publishedBlocks)),
  pages: s.pages.map((p) => ({ id: p.id, path: p.path, title: p.title, blocks: p.blocks, showInNav: p.showInNav, sort: p.sort, published: p.publishedBlocks !== null, seoTitle: p.seoTitle, seoDescription: p.seoDescription, ogImage: p.ogImage })),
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
    styleFields: STYLE_FIELDS,
    pageTemplates: [
      { key: "blank", name: "Blank page", description: "Header, a heading and the footer." },
      { key: "landing", name: "Landing page", description: "One product with countdown, packages, reviews and an order form. Made for ads." },
      { key: "contact", name: "Contact page", description: "Contact details, map and a call-me-back form." },
    ],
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
    { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string() }), body: z.object({ name: z.string().min(1).max(80).optional(), slug: SlugZ.optional(), theme: ThemeZ.optional(), settings: SettingsZ.optional(), customDomain: z.string().regex(/^([a-z0-9-]+\.)+[a-z]{2,}$/i).nullish() }) } },
    async (req) => {
      const s = await siteFor(req.ctx.workspaceId, req.params.id);
      const b = req.body;
      if (b.slug && b.slug !== s.slug && (await prisma.site.findUnique({ where: { slug: b.slug } }))) throw conflict("That address is taken");
      if (b.customDomain && (await prisma.site.findFirst({ where: { customDomain: b.customDomain.toLowerCase(), id: { not: s.id } } }))) throw conflict("That domain is used by another site");
      await prisma.site.update({
        where: { id: s.id },
        data: { name: b.name, slug: b.slug, settings: b.settings ? ({ ...settingsOf(s), ...b.settings } as any) : undefined, customDomain: b.customDomain === undefined ? undefined : (b.customDomain?.toLowerCase() ?? null), theme: b.theme ? ({ ...DEFAULT_THEME, ...((s.theme as object) ?? {}), ...b.theme } as any) : undefined },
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
  r.post("/sites/:id/pages", { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string() }), body: z.object({ title: z.string().min(1).max(60), path: PathZ, copyFrom: z.string().optional(), template: z.enum(["blank", "landing", "contact"]).default("blank") }) } }, async (req, reply) => {
    const s = await siteFor(req.ctx.workspaceId, req.params.id);
    if (s.pages.some((p) => p.path === req.body.path)) throw conflict(`There is already a page at ${req.body.path}`);
    const home = s.pages.find((p) => p.path === "/");
    // A new page starts with the same header and footer as the home page.
    const frame = ((home?.blocks as unknown as Block[]) ?? []).filter((b) => ["announcement", "header", "footer"].includes(b.type));
    const src = req.body.copyFrom ? s.pages.find((p) => p.id === req.body.copyFrom) : null;
    const fresh = (type: string, props: Record<string, unknown> = {}) => ({ id: `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type, props: { ...(BLOCKS.find((d) => d.type === type)?.defaults ?? {}), ...props } });
    const middle =
      req.body.template === "contact"
        ? [fresh("contact", { heading: req.body.title }), fresh("map"), fresh("lead-form", { _bg: "tint" })]
        : [fresh("text", { heading: req.body.title, body: "" })];
    const blocks = src
      ? (src.blocks as unknown as Block[]).map((b) => ({ ...b, id: fresh(b.type).id }))
      : req.body.template === "landing"
        ? LANDING(s.name)
        : [...frame.filter((b) => b.type !== "footer"), ...middle, ...frame.filter((b) => b.type === "footer")];
    const page = await prisma.sitePage.create({ data: { siteId: s.id, title: req.body.title, path: req.body.path, blocks: blocks as any, sort: s.pages.length } });
    return reply.code(201).send(page);
  });

  r.patch(
    "/sites/:id/pages/:pageId",
    { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string(), pageId: z.string() }), body: z.object({ title: z.string().min(1).max(60).optional(), path: PathZ.optional(), blocks: BlocksZ.optional(), showInNav: z.boolean().optional(), sort: z.number().int().min(0).optional(), seoTitle: z.string().max(70).nullish(), seoDescription: z.string().max(170).nullish(), ogImage: z.string().max(500).nullish() }) } },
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
        posts: await recentPosts(req.ctx.workspaceId),
        site: settingsOf(s),
        mode: "preview",
        selectedId: req.body.selectedId,
        currentPath: page.path,
        ...(await shopCtx(req.ctx.workspaceId)),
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

  /** Visits per day and page, and what the website brought in. */
  r.get("/sites/:id/stats", { onRequest: [app.member()], schema: { tags: ["sites"], params: z.object({ id: z.string() }), querystring: z.object({ days: z.coerce.number().min(7).max(90).default(30) }) } }, async (req) => {
    const s = await siteFor(req.ctx.workspaceId, req.params.id);
    const since = new Date(Date.now() - req.query.days * 86400_000);
    const [visits, orders, leads] = await Promise.all([
      prisma.siteVisit.findMany({ where: { siteId: s.id, day: { gte: since } } }),
      prisma.order.aggregate({ where: { workspaceId: s.workspaceId, source: "STOREFRONT", deletedAt: null, createdAt: { gte: since } }, _count: true, _sum: { totalPaisa: true } }),
      prisma.lead.count({ where: { workspaceId: s.workspaceId, source: { startsWith: "Website" }, createdAt: { gte: since } } }),
    ]);
    const byDay = new Map<string, number>();
    const byPath = new Map<string, number>();
    for (const v of visits) {
      const d = v.day.toISOString().slice(0, 10);
      byDay.set(d, (byDay.get(d) ?? 0) + v.views);
      byPath.set(v.path, (byPath.get(v.path) ?? 0) + v.views);
    }
    const days = Array.from({ length: req.query.days }, (_, i) => new Date(Date.now() - (req.query.days - 1 - i) * 86400_000).toISOString().slice(0, 10)).map((d) => ({ day: d, views: byDay.get(d) ?? 0 }));
    const views = days.reduce((n, d) => n + d.views, 0);
    return { days, views, pages: [...byPath.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([path, n]) => ({ path, views: n })), orders: orders._count, salesPaisa: orders._sum.totalPaisa ?? 0, leads, conversion: views ? orders._count / views : 0 };
  });

  r.post("/sites/:id/pages/:pageId/duplicate", { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string(), pageId: z.string() }) } }, async (req, reply) => {
    const s = await siteFor(req.ctx.workspaceId, req.params.id);
    const page = s.pages.find((p) => p.id === req.params.pageId);
    if (!page) throw notFound("Page");
    let path = `${page.path === "/" ? "/home" : page.path}-copy`;
    for (let i = 2; s.pages.some((p) => p.path === path); i++) path = `${page.path === "/" ? "/home" : page.path}-copy-${i}`;
    const blocks = (page.blocks as unknown as Block[]).map((b, i) => ({ ...b, id: `b${Date.now().toString(36)}${i.toString(36)}${Math.random().toString(36).slice(2, 5)}` }));
    const copy = await prisma.sitePage.create({ data: { siteId: s.id, title: `${page.title} (copy)`.slice(0, 60), path, blocks: blocks as any, sort: s.pages.length, showInNav: false, seoTitle: page.seoTitle, seoDescription: page.seoDescription, ogImage: page.ogImage } });
    return reply.code(201).send(copy);
  });

  r.post("/sites/:id/unpublish", { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], params: z.object({ id: z.string() }) } }, async (req) => {
    const s = await siteFor(req.ctx.workspaceId, req.params.id);
    await prisma.site.update({ where: { id: s.id }, data: { publishedAt: null } });
    return view(await siteFor(req.ctx.workspaceId, s.id));
  });

  // Design import: a Dribbble/Behance link, any page or picture link, or an uploaded screenshot becomes a proposed
  // theme and page. Nothing is saved here: the builder shows the proposal and the user applies it to the draft.
  r.post(
    "/sites/:id/design-import",
    {
      onRequest: [app.member("ADMIN")],
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        tags: ["sites"],
        params: z.object({ id: z.string() }),
        body: z.object({
          url: z.string().url().max(2000).optional(),
          imageBase64: z.string().max(8_000_000).optional(),
          mediaType: z.string().max(40).optional(),
          palette: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).max(12).optional(),
          kind: z.enum(["store", "landing"]).default("store"),
          notes: z.string().max(800).optional(),
        }),
      },
    },
    async (req) => {
      await siteFor(req.ctx.workspaceId, req.params.id);
      const b = req.body;
      let image: { bytes: Buffer; mediaType: string } | null = null;
      let source: { title: string | null; imageUrl: string | null } = { title: null, imageUrl: null };
      if (b.imageBase64) {
        const data = b.imageBase64.replace(/^data:[^;]+;base64,/, "");
        const bytes = Buffer.from(data, "base64");
        if (!bytes.length) throw badRequest("The picture is empty");
        image = { bytes, mediaType: b.mediaType ?? "image/png" };
      } else if (b.url) {
        const got = await imageFromLink(b.url);
        image = { bytes: got.bytes, mediaType: got.mediaType };
        source = { title: got.title, imageUrl: got.imageUrl };
      } else if (!b.palette?.length) {
        throw badRequest("Give a link or upload a picture of the design");
      }
      const [ws, products] = await Promise.all([
        prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { name: true, place: true, currency: true } }),
        prisma.product.findMany({ where: { workspaceId: req.ctx.workspaceId, active: true }, orderBy: { createdAt: "desc" }, take: 15, select: { name: true, sku: true, pricePaisa: true } }),
      ]);
      const out = await designToPage({ shop: { name: ws.name, place: ws.place, currency: ws.currency, products }, kind: b.kind, notes: b.notes, palette: b.palette, image });
      return { ...out, source };
    },
  );

  /** A design picture from another site, served from here so the builder can read its colours. */
  r.get("/sites/design-image", { onRequest: [app.member("ADMIN")], schema: { tags: ["sites"], querystring: z.object({ url: z.string().url().max(2000) }) } }, async (req, reply) => {
    const img = await proxyImage(req.query.url);
    return reply.header("content-type", img.type).header("cache-control", "private, max-age=600").send(img.bytes);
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

/** One more view of a page today. Fire and forget: counting must never slow the page down. */
function countVisit(siteId: string, path: string) {
  const day = new Date(new Date().toISOString().slice(0, 10));
  prisma.siteVisit.upsert({ where: { siteId_path_day: { siteId, path, day } }, create: { siteId, path, day, views: 1 }, update: { views: { increment: 1 } } }).catch(() => {});
}

export async function storefrontRoutes(app: FastifyInstance) {
  const html = (reply: FastifyReply, code: number, body: string) => reply.code(code).type("text/html; charset=utf-8").header("cache-control", "public, max-age=30").send(body);

  async function serve(req: FastifyRequest<{ Params: { slug: string; "*"?: string } }>, reply: FastifyReply) {
    const site = await prisma.site.findUnique({ where: { slug: req.params.slug }, include: { pages: { orderBy: [{ sort: "asc" }, { path: "asc" }] }, workspace: { select: { currency: true } } } });
    if (!site) return html(reply, 404, renderNotFound("Not found", "There is no shop at this address."));
    if (!site.publishedAt) return html(reply, 404, renderNotFound(site.name, "This shop's website is coming soon."));
    const rest = (req.params["*"] ?? "").replace(/\/+$/, "");
    const path = `/${rest}`;
    const home = siteUrl(site);
    if (rest === "robots.txt") return reply.type("text/plain; charset=utf-8").send(`User-agent: *\nAllow: /\nSitemap: ${home}/sitemap.xml\n`);
    if (rest === "sitemap.xml") {
      const products = await prisma.product.findMany({ where: { workspaceId: site.workspaceId, active: true }, select: { sku: true }, orderBy: { name: "asc" }, take: 45_000 });
      const urls = [...site.pages.filter((p) => p.publishedBlocks).map((p) => `${home}${p.path === "/" ? "" : p.path}`), ...products.map((p) => `${home}/p/${encodeURIComponent(p.sku)}`)];
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${u.replace(/&/g, "&amp;")}</loc></url>`).join("\n")}\n</urlset>\n`;
      return reply.type("application/xml; charset=utf-8").header("cache-control", "public, max-age=3600").send(xml);
    }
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
      posts: await recentPosts(site.workspaceId),
      site: settingsOf(site),
      widgetKey: settingsOf(site).chatWidget ? await widgetKey(site.workspaceId) : null,
      ...(await shopCtx(site.workspaceId)),
    };
    countVisit(site.id, rest.startsWith("p/") ? "/p" : path);
    if (rest.startsWith("p/")) {
      const sku = decodeURIComponent(rest.slice(2));
      const product = ctx.products.find((p) => p.sku.toLowerCase() === sku.toLowerCase());
      const front = site.pages.find((p) => p.path === "/");
      if (!product) return html(reply, 404, renderNotFound(site.name, "That product is not available."));
      ctx.seo = { url: `${home}/p/${encodeURIComponent(product.sku)}` };
      return html(reply, 200, renderProductPage(product, ((front?.publishedBlocks ?? []) as unknown as Block[]), ctx));
    }
    const page = site.pages.find((p) => p.path === path && p.publishedBlocks);
    if (!page && path === "/inquiry") {
      const front = site.pages.find((p) => p.path === "/");
      ctx.seo = { url: `${home}/inquiry`, description: `Bulk orders, corporate gifts and custom work from ${site.name}.` };
      return html(reply, 200, renderInquiryPage(((front?.publishedBlocks ?? []) as unknown as Block[]), ctx));
    }
    if (!page) return html(reply, 404, renderNotFound(site.name, "Page not found."));
    ctx.seo = { title: page.seoTitle, description: page.seoDescription, image: page.ogImage, url: `${home}${path === "/" ? "" : path}` };
    return html(reply, 200, renderPage({ title: page.title, blocks: page.publishedBlocks as unknown as Block[] }, ctx));
  }
  app.get("/s/:slug", { schema: { hide: true } }, serve);
  app.get("/s/:slug/*", { schema: { hide: true } }, serve);
}

/** Checkout from the published website. Public; creates an order like one taken in chat. */
export async function storefrontApi(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /** "Call me back" form on the website: becomes a contact and a lead. */
  r.post(
    "/storefront/:slug/lead",
    {
      config: { rateLimit: { max: 6, timeWindow: "1 minute" } },
      schema: { tags: ["storefront"], params: z.object({ slug: z.string() }), body: z.object({ name: z.string().trim().min(1).max(80), phone: z.string().trim().min(6).max(20), message: z.string().max(500).optional(), page: z.string().max(200).optional() }) },
    },
    async (req, reply) => {
      const site = await prisma.site.findUnique({ where: { slug: req.params.slug } });
      if (!site || !site.publishedAt) throw notFound("Shop");
      const ws = site.workspaceId;
      const b = req.body;
      const contact = (await contactByPhone(ws, b.phone)) ?? (await prisma.contact.create({ data: { workspaceId: ws, name: b.name, phone: b.phone, source: "Website" } }));
      const { created } = await upsertLead({ workspaceId: ws, contactId: contact.id, channelType: "WEB", source: "Website form", note: [b.message, b.page ? `from ${b.page}` : ""].filter(Boolean).join(" · ").slice(0, 300) || undefined });
      await notify(ws, { type: "lead", title: `${created ? "New lead" : "Lead came back"} from the website: ${b.name}`, body: `${b.phone}${b.message ? ` · ${b.message.slice(0, 100)}` : ""}`, link: "/leads" });
      return reply.code(201).send({ ok: true });
    },
  );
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
          cartToken: z.string().max(60).optional(),
          utm: z.object({ source: z.string().max(60).optional(), campaign: z.string().max(200).optional(), id: z.string().max(100).optional() }).passthrough().optional(),
        }),
      },
    },
    async (req, reply) => {
      const site = await prisma.site.findUnique({ where: { slug: req.params.slug } });
      if (!site || !site.publishedAt) throw notFound("Shop");
      const b = req.body;
      const ws = site.workspaceId;
      // Price the cart without touching stock, for the minimum order rule.
      const prods = await prisma.product.findMany({ where: { workspaceId: ws, id: { in: b.items.map((i) => i.productId) } }, include: { variants: true } });
      const subtotal = b.items.reduce((n, i) => {
        const p = prods.find((x) => x.id === i.productId);
        const v = i.variantId ? p?.variants.find((x) => x.id === i.variantId) : null;
        return n + (v?.pricePaisa ?? p?.pricePaisa ?? 0) * i.quantity;
      }, 0);
      await checkoutGuard(ws, { phone: b.phone, email: b.email, ip: req.ip, subtotalPaisa: subtotal, payment: b.payment });
      const settings = await getSettings(ws);
      const src = (b.utm?.source ?? "").toLowerCase();
      const adProvider = /facebook|fb|instagram|ig|meta/.test(src) ? "meta" : /tiktok/.test(src) ? "tiktok" : /google|adwords|youtube/.test(src) ? "google" : src ? "other" : null;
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
        status: settings.checkout.newOrderStatus,
        customerCountry: b.country?.toUpperCase() ?? countryFromPhone(b.phone),
        eventNote: "Ordered on the website",
        cartToken: b.cartToken ?? null,
        ad: adProvider ? { provider: adProvider, campaignId: b.utm?.id || null, campaignName: b.utm?.campaign || null } : null,
      });
      if (b.cartToken) await prisma.abandonedCart.updateMany({ where: { workspaceId: ws, token: b.cartToken }, data: { status: "RECOVERED", orderId: order.id, lastActivityAt: new Date() } }).catch(() => {});
      await prisma.notification.create({ data: { workspaceId: ws, type: "order", title: `New website order #${order.number}`, body: `${b.name}, ${order.totalPaisa / 100}`, link: `/orders/${order.number}` } }).catch(() => {});
      return reply.code(201).send({ number: order.number, totalPaisa: order.totalPaisa, payUrl: b.payment === "ONLINE" ? payPageUrl(order.id) : null });
    },
  );

  /** A cart snapshot once the customer typed a phone number, for abandoned cart recovery. */
  r.post(
    "/storefront/:slug/cart",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        tags: ["storefront"],
        params: z.object({ slug: z.string() }),
        body: z.object({
          token: z.string().min(8).max(60),
          name: z.string().max(80).optional(),
          phone: z.string().min(6).max(20),
          email: z.string().email().max(120).optional(),
          address: z.string().max(300).optional(),
          items: z.array(z.object({ productId: z.string(), variantId: z.string().optional(), quantity: z.number().int().min(1).max(50) })).min(1).max(30),
        }),
      },
    },
    async (req) => {
      const site = await prisma.site.findUnique({ where: { slug: req.params.slug } });
      if (!site || !site.publishedAt) throw notFound("Shop");
      const ws = site.workspaceId;
      const b = req.body;
      const prods = await prisma.product.findMany({ where: { workspaceId: ws, id: { in: b.items.map((i) => i.productId) } }, include: { variants: true } });
      const items = b.items.flatMap((i) => {
        const p = prods.find((x) => x.id === i.productId);
        if (!p) return [];
        const v = i.variantId ? p.variants.find((x) => x.id === i.variantId) : undefined;
        return [{ productId: p.id, variantId: v?.id ?? null, sku: p.sku, name: v ? `${p.name} (${v.name})` : p.name, quantity: i.quantity, unitPricePaisa: v?.pricePaisa ?? p.pricePaisa }];
      });
      const subtotal = items.reduce((n, i) => n + i.quantity * i.unitPricePaisa, 0);
      const existing = await prisma.abandonedCart.findUnique({ where: { token: b.token } });
      if (existing && existing.workspaceId !== ws) throw badRequest("Bad cart");
      if (existing?.status === "RECOVERED") return { ok: true };
      await prisma.abandonedCart.upsert({
        where: { token: b.token },
        create: { workspaceId: ws, siteId: site.id, token: b.token, name: b.name, phone: b.phone, email: b.email, address: b.address, items: items as any, subtotalPaisa: subtotal },
        update: { name: b.name, phone: b.phone, email: b.email, address: b.address, items: items as any, subtotalPaisa: subtotal, lastActivityAt: new Date(), ...(existing?.status === "LOST" ? { status: "OPEN" } : {}) },
      });
      return { ok: true };
    },
  );

  /** Refill a cart from a recovery link. */
  r.get("/storefront/:slug/cart/:token", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["storefront"], params: z.object({ slug: z.string(), token: z.string().max(60) }) } }, async (req) => {
    const site = await prisma.site.findUnique({ where: { slug: req.params.slug } });
    const cart = await prisma.abandonedCart.findUnique({ where: { token: req.params.token } });
    if (!site || !cart || cart.workspaceId !== site.workspaceId || cart.status === "RECOVERED") throw notFound("Cart");
    return { items: cart.items, name: cart.name, phone: cart.phone, address: cart.address };
  });

  /** Inquiry form on the website: bulk orders, corporate gifts, custom work. */
  r.post(
    "/storefront/:slug/inquiry",
    {
      config: { rateLimit: { max: 6, timeWindow: "1 minute" } },
      schema: {
        tags: ["storefront"],
        params: z.object({ slug: z.string() }),
        body: z.object({
          type: z.enum(["customer", "corporate"]).default("customer"),
          name: z.string().trim().min(1).max(100),
          company: z.string().trim().max(120).optional(),
          phone: z.string().trim().min(6).max(30),
          email: z.string().trim().email().max(120).optional(),
          products: z.string().trim().max(500).optional(),
          quantity: z.number().int().min(1).max(10_000_000).optional(),
          budget: z.number().min(0).max(1e10).optional(),
          neededBy: z.coerce.date().optional(),
          message: z.string().trim().min(2).max(3000),
          page: z.string().max(200).optional(),
        }),
      },
    },
    async (req, reply) => {
      const site = await prisma.site.findUnique({ where: { slug: req.params.slug } });
      if (!site || !site.publishedAt) throw notFound("Shop");
      const b = req.body;
      const inq = await createInquiry(site.workspaceId, { type: b.type, name: b.name, company: b.company, phone: b.phone, email: b.email, products: b.products, quantity: b.quantity, budgetPaisa: b.budget === undefined ? undefined : Math.round(b.budget * 100), neededBy: b.neededBy, message: b.message, source: "website", details: b.page ? { page: b.page } : {} });
      await notify(site.workspaceId, { type: "inquiry", title: `New ${b.type === "corporate" ? "corporate " : ""}inquiry #${inq.number}: ${b.company || b.name}`, body: `${b.products ?? b.message.slice(0, 100)}${b.quantity ? ` · ${b.quantity} pcs` : ""}`, link: "/inquiries" });
      return reply.code(201).send({ number: inq.number });
    },
  );

  /** A product review from the website. Held for checking unless the shop publishes reviews straight away. */
  r.post(
    "/storefront/:slug/review",
    {
      config: { rateLimit: { max: 5, timeWindow: "1 minute" } },
      schema: { tags: ["storefront"], params: z.object({ slug: z.string() }), body: z.object({ productId: z.string(), name: z.string().trim().min(1).max(80), phone: z.string().trim().max(20).optional(), rating: z.number().int().min(1).max(5), text: z.string().trim().max(1000).optional() }) },
    },
    async (req, reply) => {
      const site = await prisma.site.findUnique({ where: { slug: req.params.slug } });
      if (!site || !site.publishedAt) throw notFound("Shop");
      const ws = site.workspaceId;
      const { reviews } = await getSettings(ws);
      if (!reviews.enabled) throw badRequest("Reviews are turned off");
      const b = req.body;
      const product = await prisma.product.findFirst({ where: { id: b.productId, workspaceId: ws, active: true } });
      if (!product) throw notFound("Product");
      // "Bought it": the phone has a delivered order with this product.
      const key = phoneKey(b.phone);
      const mine = key.length >= 7 ? await orderIdsWithPhone(ws, key) : [];
      const bought = mine.length ? await prisma.order.findFirst({ where: { workspaceId: ws, deletedAt: null, status: "DELIVERED", id: { in: mine }, items: { some: { productId: product.id } } }, select: { id: true } }) : null;
      if (reviews.verifiedOnly && !bought) throw badRequest("Only customers who received this product can review it. Use the phone number you ordered with.");
      const review = await prisma.review.create({ data: { workspaceId: ws, productId: product.id, orderId: bought?.id ?? null, name: b.name, phone: b.phone || null, rating: b.rating, text: b.text || null, verified: !!bought, status: reviews.autoApprove ? "APPROVED" : "PENDING" } });
      if (!reviews.autoApprove) await notify(ws, { type: "review", title: `New ${b.rating}-star review on ${product.name}`, body: b.text?.slice(0, 120), link: "/reviews" });
      return reply.code(201).send({ status: review.status });
    },
  );
}
