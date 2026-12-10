import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";
import { encryptJson } from "../lib/crypto.ts";
import { audit } from "../lib/audit.ts";
import { env } from "../config/env.ts";
import { deliveryZoneFor } from "../services/orders.ts";
import { IdParam } from "./_shared.ts";

const ProductBody = z.object({
  sku: z.string().min(1).max(64),
  name: z.string().min(1),
  description: z.string().optional(),
  priceTaka: z.number().min(0),
  stock: z.number().int().min(0).default(0),
  images: z.array(z.string().url()).default([]),
  active: z.boolean().default(true),
  variants: z.array(z.object({ name: z.string().min(1), sku: z.string().optional(), priceTaka: z.number().min(0).optional(), stock: z.number().int().min(0).default(0) })).optional(),
});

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
        stock: b.stock,
        images: b.images,
        active: b.active,
        variants: b.variants ? { create: b.variants.map((v) => ({ name: v.name, sku: v.sku, stock: v.stock, pricePaisa: v.priceTaka === undefined ? null : Math.round(v.priceTaka * 100) })) } : undefined,
      },
      include: { variants: true },
    });
    return reply.code(201).send(product(p));
  });

  r.patch("/products/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["catalog"], params: IdParam, body: ProductBody.partial().omit({ variants: true }) } }, async (req) => {
    const { priceTaka, ...rest } = req.body;
    const res = await prisma.product.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, data: { ...rest, ...(priceTaka === undefined ? {} : { pricePaisa: Math.round(priceTaka * 100) }) } });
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
  r.get("/couriers", { onRequest: [app.member()], schema: { tags: ["store"] } }, async (req) => {
    const rows = await prisma.courierAccount.findMany({ where: { workspaceId: req.ctx.workspaceId } });
    return rows.map((c) => ({ id: c.id, provider: c.provider, active: c.active, webhookUrl: `${env.PUBLIC_URL.replace(/\/$/, "")}/api/v1/webhooks/courier/${c.provider.toLowerCase()}/${c.id}`, createdAt: c.createdAt }));
  });

  r.put(
    "/couriers/:provider",
    {
      onRequest: [app.member("ADMIN")],
      schema: { tags: ["store"], params: z.object({ provider: z.enum(["STEADFAST", "PATHAO", "REDX"]) }), body: z.object({ apiKey: z.string().min(4), secretKey: z.string().min(4), webhookToken: z.string().min(8).optional(), active: z.boolean().default(true) }) },
    },
    async (req) => {
      const { active, ...creds } = req.body;
      const acct = await prisma.courierAccount.upsert({
        where: { workspaceId_provider: { workspaceId: req.ctx.workspaceId, provider: req.params.provider } },
        create: { workspaceId: req.ctx.workspaceId, provider: req.params.provider, credentialsEnc: encryptJson(creds), active },
        update: { credentialsEnc: encryptJson(creds), active },
      });
      await audit(req.ctx.workspaceId, req.ctx.userId, "courier.connect", "CourierAccount", acct.id, { provider: acct.provider });
      return { id: acct.id, provider: acct.provider, active: acct.active, webhookUrl: `${env.PUBLIC_URL.replace(/\/$/, "")}/api/v1/webhooks/courier/${acct.provider.toLowerCase()}/${acct.id}` };
    },
  );

  r.delete("/couriers/:provider", { onRequest: [app.member("ADMIN")], schema: { tags: ["store"], params: z.object({ provider: z.enum(["STEADFAST", "PATHAO", "REDX"]) }) } }, async (req) => {
    await prisma.courierAccount.deleteMany({ where: { workspaceId: req.ctx.workspaceId, provider: req.params.provider } });
    return { ok: true };
  });
}
