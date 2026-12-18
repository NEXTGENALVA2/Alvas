import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";
import { decryptJson, encryptJson } from "../lib/crypto.ts";
import { cleanCredentials, describeProvider, getProvider, listProviders, servesCountry } from "../couriers/index.ts";
import { audit } from "../lib/audit.ts";
import { env } from "../config/env.ts";
import { deliveryZoneFor } from "../services/orders.ts";
import { defaultLocation, ensureLevels, locationOrDefault, move } from "../services/stock.ts";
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
  /** What making or buying one unit cost, line by line. When given, the cost price is their total. */
  costBreakdown: z.array(z.object({ label: z.string().trim().min(1).max(60), amountTaka: z.number().min(0) })).max(30).optional(),
  /** Opening stock at each outlet. When given, stock is their total. */
  stockByLocation: z.array(z.object({ locationId: z.string(), quantity: z.number().int().min(0) })).optional(),
});

const breakdown = (rows?: { label: string; amountTaka: number }[]) => (rows?.length ? rows.map((r) => ({ label: r.label, amountPaisa: Math.round(r.amountTaka * 100) })) : null);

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
  costBreakdown: z.array(z.object({ label: z.string().trim().min(1).max(60), amountTaka: z.number().min(0) })).max(30).nullable(),
}).partial();

/** Product with its count at each outlet ({ locationId: quantity }) for the product itself and each option. */
const product = (p: any) => {
  const { stockLevels, ...rest } = p;
  const levels: Record<string, number> = {};
  const variantLevels: Record<string, Record<string, number>> = {};
  for (const l of stockLevels ?? []) {
    if (!l.variantKey) levels[l.locationId] = l.quantity;
    else (variantLevels[l.variantKey] ??= {})[l.locationId] = l.quantity;
  }
  return { ...rest, levels, variants: (rest.variants ?? []).map((v: any) => ({ ...v, levels: variantLevels[v.id] ?? {} })), lowStock: p.stock > 0 && p.stock <= 5 };
};
const withLevels = { variants: true, stockLevels: true } as const;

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
      include: withLevels,
      orderBy: { name: "asc" },
    });
    return rows.map(product);
  });

  r.post("/products", { onRequest: [app.member("ADMIN")], schema: { tags: ["catalog"], body: ProductBody } }, async (req, reply) => {
    const b = req.body;
    const ws = req.ctx.workspaceId;
    if (await prisma.product.findUnique({ where: { workspaceId_sku: { workspaceId: ws, sku: b.sku } } })) throw conflict(`SKU ${b.sku} already exists`);
    const parts = breakdown(b.costBreakdown);
    const cost = parts ? parts.reduce((n, x) => n + x.amountPaisa, 0) : Math.round((b.costTaka ?? 0) * 100);
    const perLoc = (b.stockByLocation ?? []).filter((x) => x.quantity > 0);
    const id = await prisma.$transaction(async (tx) => {
      const locs = perLoc.length ? await tx.location.findMany({ where: { workspaceId: ws, id: { in: perLoc.map((x) => x.locationId) } } }) : [];
      if (locs.length !== new Set(perLoc.map((x) => x.locationId)).size) throw badRequest("One of the outlets was not found");
      const p = await tx.product.create({
        data: {
          workspaceId: ws,
          sku: b.sku,
          name: b.name,
          description: b.description,
          pricePaisa: Math.round(b.priceTaka * 100),
          costPaisa: cost,
          costBreakdown: parts ?? undefined,
          barcode: b.barcode || null,
          // The total grows below as each outlet's stock is put in.
          stock: 0,
          images: b.images,
          active: b.active,
          variants: b.variants ? { create: b.variants.map((v) => ({ name: v.name, sku: v.sku, barcode: v.barcode, stock: 0, pricePaisa: v.priceTaka === undefined ? null : Math.round(v.priceTaka * 100), costPaisa: v.costTaka === undefined ? null : Math.round(v.costTaka * 100) })) } : undefined,
        },
        include: { variants: true },
      });
      await ensureLevels(tx, ws, p.id);
      const def = await defaultLocation(tx, ws);
      const opening = perLoc.length ? perLoc : b.stock > 0 ? [{ locationId: def.id, quantity: b.stock }] : [];
      for (const x of opening) await move(tx, { workspaceId: ws, productId: p.id, locationId: x.locationId, change: x.quantity, kind: "in", reason: "Opening stock", actorId: req.ctx.userId });
      for (const [i, v] of p.variants.entries()) {
        const qty = b.variants?.[i]?.stock ?? 0;
        if (qty > 0) await move(tx, { workspaceId: ws, productId: p.id, variantId: v.id, locationId: def.id, change: qty, kind: "in", reason: "Opening stock", actorId: req.ctx.userId });
      }
      return p.id;
    });
    return reply.code(201).send(product(await prisma.product.findUniqueOrThrow({ where: { id }, include: withLevels })));
  });

  r.patch("/products/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["catalog"], params: IdParam, body: ProductPatch } }, async (req) => {
    const { priceTaka, costTaka, costBreakdown, stock, ...rest } = req.body;
    const ws = req.ctx.workspaceId;
    const current = await prisma.product.findFirst({ where: { id: req.params.id, workspaceId: ws } });
    if (!current) throw notFound("Product");
    const parts = costBreakdown === undefined ? undefined : breakdown(costBreakdown ?? undefined);
    const cost = parts ? parts.reduce((n, x) => n + x.amountPaisa, 0) : costTaka === undefined ? undefined : Math.round(costTaka * 100);
    await prisma.product.update({
      where: { id: current.id },
      data: {
        ...rest,
        ...(priceTaka === undefined ? {} : { pricePaisa: Math.round(priceTaka * 100) }),
        ...(cost === undefined ? {} : { costPaisa: cost }),
        ...(parts === undefined ? {} : { costBreakdown: parts ?? Prisma.DbNull }),
      },
    });
    // A new total typed straight in is a count correction at the default outlet.
    if (stock !== undefined && stock !== current.stock) {
      await prisma.$transaction(async (tx) => {
        await ensureLevels(tx, ws, current.id, "");
        const def = await defaultLocation(tx, ws);
        await move(tx, { workspaceId: ws, productId: current.id, locationId: def.id, change: stock - current.stock, kind: "adjust", reason: "Total corrected", actorId: req.ctx.userId });
      });
    }
    return product(await prisma.product.findUniqueOrThrow({ where: { id: req.params.id }, include: withLevels }));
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
      const ws = req.ctx.workspaceId;
      const v = await prisma.$transaction(async (tx) => {
        await ensureLevels(tx, ws, p.id);
        const v = await tx.productVariant.create({ data: { productId: p.id, name: req.body.name, sku: req.body.sku, stock: 0, pricePaisa: req.body.priceTaka === undefined ? null : Math.round(req.body.priceTaka * 100) } });
        const def = await defaultLocation(tx, ws);
        await tx.stockLevel.create({ data: { workspaceId: ws, locationId: def.id, productId: p.id, variantKey: v.id, quantity: 0 } });
        if (req.body.stock > 0) await move(tx, { workspaceId: ws, productId: p.id, variantId: v.id, locationId: def.id, change: req.body.stock, kind: "in", reason: "Opening stock", actorId: req.ctx.userId });
        return tx.productVariant.findUniqueOrThrow({ where: { id: v.id } });
      });
      return reply.code(201).send(v);
    },
  );

  /** Stock adjustment at one outlet: +5 received, -1 damaged. Without an outlet, the default one. */
  r.post(
    "/products/:id/stock",
    { onRequest: [app.member("AGENT")], schema: { tags: ["catalog"], params: IdParam, body: z.object({ change: z.number().int(), variantId: z.string().optional(), locationId: z.string().optional(), reason: z.string().optional() }) } },
    async (req) => {
      const ws = req.ctx.workspaceId;
      const p = await prisma.product.findFirst({ where: { id: req.params.id, workspaceId: ws }, include: { variants: true } });
      if (!p) throw notFound("Product");
      if (req.body.variantId && !p.variants.some((v) => v.id === req.body.variantId)) throw notFound("Variant");
      if (!req.body.change) throw badRequest("Type how many came in (+10) or went out (-2)");
      await prisma.$transaction(async (tx) => {
        const loc = await locationOrDefault(tx, ws, req.body.locationId);
        await move(tx, { workspaceId: ws, productId: p.id, variantId: req.body.variantId, locationId: loc.id, change: req.body.change, kind: req.body.change > 0 ? "in" : "out", reason: req.body.reason, actorId: req.ctx.userId });
      });
      await audit(ws, req.ctx.userId, "stock.adjust", "Product", p.id, req.body);
      return product(await prisma.product.findUniqueOrThrow({ where: { id: p.id }, include: withLevels }));
    },
  );

  /**
   * CSV import: header row sku,name,price and any of stock, cost, barcode, description, and one "stock: <outlet name>"
   * column per outlet. Existing SKUs are updated; a new stock number is a count correction.
   */
  r.post("/products/import", { onRequest: [app.member("ADMIN")], schema: { tags: ["catalog"], body: z.object({ csv: z.string().min(1) }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const lines = req.body.csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
    const rawHead = lines.shift()!.split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
    const head = rawHead.map((h) => h.toLowerCase());
    const idx = (k: string) => head.indexOf(k);
    if (idx("sku") < 0 || idx("name") < 0 || idx("price") < 0) throw badRequest("The CSV needs sku, name and price columns");
    const locations = await prisma.location.findMany({ where: { workspaceId: ws } });
    const locCols = head.map((h, i) => ({ i, m: h.match(/^stock\s*[:@-]\s*(.+)$/) })).filter((x) => x.m).map((x) => ({ i: x.i, loc: locations.find((l) => l.name.toLowerCase() === x.m![1].trim()) , name: rawHead[x.i] }));
    const unknown = locCols.filter((c) => !c.loc).map((c) => c.name);
    if (unknown.length) throw badRequest(`No outlet called ${unknown.join(", ")}. Add it in Outlets first, or rename the column.`);
    let created = 0,
      updated = 0;
    const errors: string[] = [];
    for (const [n, line] of lines.entries()) {
      if (!line.trim()) continue;
      const cols = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim()) ?? [];
      const sku = cols[idx("sku")],
        name = cols[idx("name")],
        price = Number(cols[idx("price")]);
      if (!sku || !name || Number.isNaN(price)) {
        errors.push(`Row ${n + 2}: missing sku, name or price`);
        continue;
      }
      const num = (k: string) => (idx(k) >= 0 && cols[idx(k)] !== "" && cols[idx(k)] !== undefined ? Number(cols[idx(k)]) : undefined);
      const description = idx("description") >= 0 ? cols[idx("description")] || undefined : undefined;
      const barcode = idx("barcode") >= 0 ? cols[idx("barcode")] || undefined : undefined;
      const cost = num("cost");
      try {
        await prisma.$transaction(async (tx) => {
          const existing = await tx.product.findUnique({ where: { workspaceId_sku: { workspaceId: ws, sku } } });
          const data = { name, pricePaisa: Math.round(price * 100), description, ...(barcode ? { barcode } : {}), ...(cost !== undefined && !Number.isNaN(cost) ? { costPaisa: Math.round(cost * 100) } : {}) };
          const p = existing ? await tx.product.update({ where: { id: existing.id }, data }) : await tx.product.create({ data: { workspaceId: ws, sku, stock: 0, ...data } });
          await ensureLevels(tx, ws, p.id, "");
          // Per-outlet columns set each outlet's count; a plain stock column sets the default outlet.
          const filled = locCols.filter((c) => cols[c.i] !== undefined && cols[c.i] !== "" && !Number.isNaN(Number(cols[c.i])));
          const plain = num("stock");
          const targets = locCols.length ? filled.map((c) => ({ loc: c.loc!, qty: Number(cols[c.i]) })) : plain !== undefined && !Number.isNaN(plain) ? [{ loc: await defaultLocation(tx, ws), qty: plain }] : [];
          for (const t of targets) {
            const lvl = await tx.stockLevel.findUnique({ where: { locationId_productId_variantKey: { locationId: t.loc.id, productId: p.id, variantKey: "" } } });
            const diff = Math.max(0, Math.round(t.qty)) - (lvl?.quantity ?? 0);
            if (diff) await move(tx, { workspaceId: ws, productId: p.id, locationId: t.loc.id, change: diff, kind: existing ? "adjust" : "in", reason: existing ? "CSV import, counted" : "Opening stock (CSV)", actorId: req.ctx.userId });
          }
          existing ? updated++ : created++;
        });
      } catch (e: any) {
        errors.push(`Row ${n + 2}: ${e.message}`);
      }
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
