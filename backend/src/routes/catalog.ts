import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";
import { decryptJson, encryptJson } from "../lib/crypto.ts";
import { cleanCredentials, describeProvider, getProvider, listProviders, servesCountry } from "../couriers/index.ts";
import { audit } from "../lib/audit.ts";
import { env } from "../config/env.ts";
import { deliveryZoneFor } from "../services/orders.ts";
import { IdParam } from "./_shared.ts";

const ProductBody = z.object({
  sku: z.string().min(1).max(64),
  name: z.string().min(1),
  description: z.string().optional(),
  priceTaka: z.number().min(0),
  costTaka: z.number().min(0).optional().describe("What you paid per unit, for profit and loss"),
  barcode: z.string().max(64).nullish(),
  stock: z.number().int().min(0).default(0),
  images: z.array(z.string().url()).default([]),
  active: z.boolean().default(true),
  variants: z.array(z.object({ name: z.string().min(1), sku: z.string().optional(), barcode: z.string().max(64).optional(), priceTaka: z.number().min(0).optional(), costTaka: z.number().min(0).optional(), stock: z.number().int().min(0).default(0) })).optional(),
});

/** Edit: every field optional and no defaults (Zod 4 applies .default() even inside .partial(), which would reset stock). */
const ProductPatch = z.object({
  sku: z.string().min(1).max(64),
  name: z.string().min(1),
  description: z.string().nullish(),
  priceTaka: z.number().min(0),
  costTaka: z.number().min(0),
  barcode: z.string().max(64).nullish(),
  stock: z.number().int().min(0),
  images: z.array(z.string().url()),
  active: z.boolean(),
}).partial();

const product = (p: any) => ({ ...p, lowStock: p.stock > 0 && p.stock <= 5 });

export default async function catalogRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  // ---- products ----
  r.get("/products", { onRequest: [app.member()], schema: { tags: ["catalog"], querystring: z.object({ q: z.string().optional(), active: z.enum(["true", "false"]).optional() }) } }, async (req) => {
    const rows = await prisma.product.findMany({
      where: {
        workspaceId: req.ctx.workspaceId,
        ...(req.query.active ? { active: req.query.active === "true" } : {}),
        ...(req.query.q ? { OR: [{ name: { contains: req.query.q, mode: "insensitive" } }, { sku: { contains: req.query.q, mode: "insensitive" } }] } : {}),
      },
      include: { variants: true },
      orderBy: { name: "asc" },
    });
    return rows.map(product);
  });

  r.post("/products", { onRequest: [app.member("ADMIN")], schema: { tags: ["catalog"], body: ProductBody } }, async (req, reply) => {
    const b = req.body;
    if (await prisma.product.findUnique({ where: { workspaceId_sku: { workspaceId: req.ctx.workspaceId, sku: b.sku } } })) throw conflict(`SKU ${b.sku} already exists`);
    const p = await prisma.product.create({
      data: {
        workspaceId: req.ctx.workspaceId,
        sku: b.sku,
        name: b.name,
        description: b.description,
        pricePaisa: Math.round(b.priceTaka * 100),
        costPaisa: Math.round((b.costTaka ?? 0) * 100),
        barcode: b.barcode || null,
        stock: b.stock,
        images: b.images,
        active: b.active,
        variants: b.variants ? { create: b.variants.map((v) => ({ name: v.name, sku: v.sku, barcode: v.barcode, stock: v.stock, pricePaisa: v.priceTaka === undefined ? null : Math.round(v.priceTaka * 100), costPaisa: v.costTaka === undefined ? null : Math.round(v.costTaka * 100) })) } : undefined,
      },
      include: { variants: true },
    });
    return reply.code(201).send(product(p));
  });

  r.patch("/products/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["catalog"], params: IdParam, body: ProductPatch } }, async (req) => {
    const { priceTaka, costTaka, ...rest } = req.body;
    const res = await prisma.product.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, data: { ...rest, ...(priceTaka === undefined ? {} : { pricePaisa: Math.round(priceTaka * 100) }), ...(costTaka === undefined ? {} : { costPaisa: Math.round(costTaka * 100) }) } });
    if (!res.count) throw notFound("Product");
    return product(await prisma.product.findUniqueOrThrow({ where: { id: req.params.id }, include: { variants: true } }));
  });

  r.delete("/products/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["catalog"], params: IdParam } }, async (req) => {
    // Archive instead of delete so old orders keep their product link.
    const res = await prisma.product.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, data: { active: false } });
    if (!res.count) throw notFound("Product");
    return { ok: true };
  });

  r.post(
    "/products/:id/variants",
    { onRequest: [app.member("ADMIN")], schema: { tags: ["catalog"], params: IdParam, body: z.object({ name: z.string().min(1), sku: z.string().optional(), priceTaka: z.number().min(0).optional(), stock: z.number().int().min(0).default(0) }) } },
    async (req, reply) => {
      const p = await prisma.product.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
      if (!p) throw notFound("Product");
      const v = await prisma.productVariant.create({ data: { productId: p.id, name: req.body.name, sku: req.body.sku, stock: req.body.stock, pricePaisa: req.body.priceTaka === undefined ? null : Math.round(req.body.priceTaka * 100) } });
      return reply.code(201).send(v);
    },
  );

  /** Stock adjustment: +5 received, -1 damaged. */
  r.post(
    "/products/:id/stock",
    { onRequest: [app.member("AGENT")], schema: { tags: ["catalog"], params: IdParam, body: z.object({ change: z.number().int(), variantId: z.string().optional(), reason: z.string().optional() }) } },
    async (req) => {
      const p = await prisma.product.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, include: { variants: true } });
      if (!p) throw notFound("Product");
      const current = req.body.variantId ? p.variants.find((v) => v.id === req.body.variantId)?.stock : p.stock;
      if (current === undefined) throw notFound("Variant");
      if (current + req.body.change < 0) throw badRequest(`Stock can't go below zero (now ${current})`);
      if (req.body.variantId) await prisma.productVariant.update({ where: { id: req.body.variantId }, data: { stock: { increment: req.body.change } } });
      else await prisma.product.update({ where: { id: p.id }, data: { stock: { increment: req.body.change } } });
      await audit(req.ctx.workspaceId, req.ctx.userId, "stock.adjust", "Product", p.id, req.body);
      return product(await prisma.product.findUniqueOrThrow({ where: { id: p.id }, include: { variants: true } }));
    },
  );

  /** CSV import: header row sku,name,price,stock[,description]. Existing SKUs are updated. */
  r.post("/products/import", { onRequest: [app.member("ADMIN")], schema: { tags: ["catalog"], body: z.object({ csv: z.string().min(1) }) } }, async (req) => {
    const lines = req.body.csv.trim().split(/\r?\n/);
    const head = lines.shift()!.toLowerCase().split(",").map((h) => h.trim());
    const idx = (k: string) => head.indexOf(k);
    if (idx("sku") < 0 || idx("name") < 0 || idx("price") < 0) throw badRequest("The CSV needs sku, name and price columns");
    let created = 0,
      updated = 0;
    const errors: string[] = [];
    for (const [n, line] of lines.entries()) {
      const cols = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim()) ?? [];
      const sku = cols[idx("sku")],
        name = cols[idx("name")],
        price = Number(cols[idx("price")]);
      if (!sku || !name || Number.isNaN(price)) {
        errors.push(`Row ${n + 2}: missing sku, name or price`);
        continue;
      }
      const stock = idx("stock") >= 0 ? Number(cols[idx("stock")]) || 0 : 0;
      const description = idx("description") >= 0 ? cols[idx("description")] : undefined;
      const existing = await prisma.product.findUnique({ where: { workspaceId_sku: { workspaceId: req.ctx.workspaceId, sku } } });
      await prisma.product.upsert({
        where: { workspaceId_sku: { workspaceId: req.ctx.workspaceId, sku } },
        create: { workspaceId: req.ctx.workspaceId, sku, name, pricePaisa: Math.round(price * 100), stock, description },
        update: { name, pricePaisa: Math.round(price * 100), stock, description },
      });
      existing ? updated++ : created++;
    }
    return { created, updated, errors };
  });

  // ---- delivery zones ----
  const ZoneBody = z.object({ name: z.string().min(1), chargeTaka: z.number().min(0), days: z.string().optional(), keywords: z.array(z.string()).default([]), isDefault: z.boolean().default(false) });
  const zone = (z: any) => ({ ...z, chargeTaka: z.chargePaisa / 100 });

  r.get("/delivery-zones", { onRequest: [app.member()], schema: { tags: ["store"] } }, async (req) => (await prisma.deliveryZone.findMany({ where: { workspaceId: req.ctx.workspaceId }, orderBy: { chargePaisa: "asc" } })).map(zone));

  r.post("/delivery-zones", { onRequest: [app.member("ADMIN")], schema: { tags: ["store"], body: ZoneBody } }, async (req, reply) => {
    const { chargeTaka, ...rest } = req.body;
    if (rest.isDefault) await prisma.deliveryZone.updateMany({ where: { workspaceId: req.ctx.workspaceId }, data: { isDefault: false } });
    return reply.code(201).send(zone(await prisma.deliveryZone.create({ data: { ...rest, workspaceId: req.ctx.workspaceId, chargePaisa: Math.round(chargeTaka * 100) } })));
  });

  r.patch("/delivery-zones/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["store"], params: IdParam, body: ZoneBody.partial() } }, async (req) => {
    const { chargeTaka, ...rest } = req.body;
    if (rest.isDefault) await prisma.deliveryZone.updateMany({ where: { workspaceId: req.ctx.workspaceId }, data: { isDefault: false } });
    const res = await prisma.deliveryZone.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, data: { ...rest, ...(chargeTaka === undefined ? {} : { chargePaisa: Math.round(chargeTaka * 100) }) } });
    if (!res.count) throw notFound("Delivery zone");
    return zone(await prisma.deliveryZone.findUniqueOrThrow({ where: { id: req.params.id } }));
  });

  r.delete("/delivery-zones/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["store"], params: IdParam } }, async (req) => {
    const res = await prisma.deliveryZone.deleteMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!res.count) throw notFound("Delivery zone");
    return { ok: true };
  });

  r.get("/delivery-charge", { onRequest: [app.member()], schema: { tags: ["store"], querystring: z.object({ address: z.string() }) } }, async (req) => {
    const z = await deliveryZoneFor(req.ctx.workspaceId, req.query.address);
    return z ? zone(z) : null;
  });

  // ---- courier accounts ----
  // Couriers are pluggable providers (src/couriers). A shop sees the ones that serve its country.
  const courierView = (c: { id: string; provider: string; active: boolean; isDefault: boolean; credentialsEnc: string; createdAt: Date }) => {
    const p = getProvider(c.provider);
    const creds = decryptJson<Record<string, string>>(c.credentialsEnc);
    return {
      id: c.id,
      provider: p.key,
      name: p.name,
      active: c.active,
      isDefault: c.isDefault,
      // Secret values never go back to the browser; only whether each field is filled in.
      credentials: Object.fromEntries(p.credentials.map((f) => [f.key, f.secret ? (creds[f.key] ? "set" : null) : (creds[f.key] ?? null)])),
      webhookUrl: p.parseWebhook ? `${env.PUBLIC_URL.replace(/\/$/, "")}/api/v1/webhooks/courier/${p.key}/${c.id}` : null,
      createdAt: c.createdAt,
    };
  };

  r.get("/couriers/providers", { onRequest: [app.member()], schema: { tags: ["store"], querystring: z.object({ country: z.string().length(2).optional(), all: z.coerce.boolean().optional() }) } }, async (req) => {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId }, select: { country: true } });
    return listProviders(req.query.all ? undefined : (req.query.country ?? ws.country)).map(describeProvider);
  });

  r.get("/couriers", { onRequest: [app.member()], schema: { tags: ["store"] } }, async (req) => {
    const rows = await prisma.courierAccount.findMany({ where: { workspaceId: req.ctx.workspaceId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
    return rows.map(courierView);
  });

  r.put(
    "/couriers/:provider",
    {
      onRequest: [app.member("ADMIN")],
      schema: {
        tags: ["store"],
        params: z.object({ provider: z.string().min(1) }),
        body: z.object({
          credentials: z.record(z.string(), z.string()).default({}).describe("Fields listed by GET /couriers/providers. Leave a secret out to keep the saved one."),
          active: z.boolean().default(true),
          isDefault: z.boolean().optional(),
        }),
      },
    },
    async (req) => {
      const ws = req.ctx.workspaceId;
      const p = getProvider(req.params.provider);
      const country = (await prisma.workspace.findUniqueOrThrow({ where: { id: ws }, select: { country: true } })).country;
      if (!servesCountry(p, country)) throw badRequest(`${p.name} does not ship from ${country}`);
      const existing = await prisma.courierAccount.findUnique({ where: { workspaceId_provider: { workspaceId: ws, provider: p.key } } });
      // Keep saved values for fields the form left empty, so editing one field doesn't wipe the secrets.
      const merged = { ...(existing ? decryptJson<Record<string, string>>(existing.credentialsEnc) : {}), ...Object.fromEntries(Object.entries(req.body.credentials).filter(([, v]) => v !== "")) };
      const creds = cleanCredentials(p, merged);
      const others = await prisma.courierAccount.count({ where: { workspaceId: ws, provider: { not: p.key } } });
      const isDefault = req.body.isDefault ?? (existing ? existing.isDefault : others === 0);
      const acct = await prisma.$transaction(async (tx) => {
        if (isDefault) await tx.courierAccount.updateMany({ where: { workspaceId: ws, provider: { not: p.key } }, data: { isDefault: false } });
        return tx.courierAccount.upsert({
          where: { workspaceId_provider: { workspaceId: ws, provider: p.key } },
          create: { workspaceId: ws, provider: p.key, credentialsEnc: encryptJson(creds), active: req.body.active, isDefault },
          update: { credentialsEnc: encryptJson(creds), active: req.body.active, isDefault },
        });
      });
      await audit(ws, req.ctx.userId, "courier.connect", "CourierAccount", acct.id, { provider: acct.provider, isDefault });
      return courierView(acct);
    },
  );

  r.delete("/couriers/:provider", { onRequest: [app.member("ADMIN")], schema: { tags: ["store"], params: z.object({ provider: z.string().min(1) }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const key = req.params.provider.toLowerCase();
    const gone = await prisma.courierAccount.findUnique({ where: { workspaceId_provider: { workspaceId: ws, provider: key } } });
    if (!gone) throw notFound("Courier account");
    await prisma.courierAccount.delete({ where: { id: gone.id } });
    if (gone.isDefault) {
      const next = await prisma.courierAccount.findFirst({ where: { workspaceId: ws, active: true }, orderBy: { createdAt: "asc" } });
      if (next) await prisma.courierAccount.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    await audit(ws, req.ctx.userId, "courier.disconnect", "CourierAccount", gone.id, { provider: key });
    return { ok: true };
  });
}
