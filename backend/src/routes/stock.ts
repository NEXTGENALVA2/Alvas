/** Outlets and warehouses, stock at each, transfers between them, and the stock history. */
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { audit } from "../lib/audit.ts";
import { ensureLevels, locationOrDefault, matrix, move, transfer } from "../services/stock.ts";
import { IdParam } from "./_shared.ts";

const LocationBody = z.object({
  name: z.string().trim().min(2).max(60),
  type: z.enum(["outlet", "warehouse"]).default("outlet"),
  address: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(30).optional(),
  isDefault: z.boolean().default(false),
});
const LocationPatch = z.object({ name: z.string().trim().min(2).max(60), type: z.enum(["outlet", "warehouse"]), address: z.string().trim().max(200).nullable(), phone: z.string().trim().max(30).nullable(), isDefault: z.boolean(), active: z.boolean(), sort: z.number().int() }).partial();

const KIND_LABEL: Record<string, string> = { in: "Received", out: "Taken out", sale: "Sold", return: "Returned", cancel: "Order cancelled", transfer_in: "Moved in", transfer_out: "Moved out", adjust: "Count corrected", exchange: "Exchange" };

export default async function stockRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/locations", { onRequest: [app.member()], schema: { tags: ["stock"] } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const [rows, sums] = await Promise.all([
      prisma.location.findMany({ where: { workspaceId: ws }, orderBy: [{ isDefault: "desc" }, { sort: "asc" }, { createdAt: "asc" }] }),
      prisma.stockLevel.groupBy({ by: ["locationId"], where: { workspaceId: ws }, _sum: { quantity: true } }),
    ]);
    // Worth at cost: units × cost price, per outlet.
    const levels = await prisma.stockLevel.findMany({ where: { workspaceId: ws, quantity: { gt: 0 } }, include: { product: { select: { costPaisa: true, variants: { select: { id: true, costPaisa: true } } } } } });
    const worth: Record<string, number> = {};
    for (const l of levels) {
      const cost = l.variantKey ? (l.product.variants.find((v) => v.id === l.variantKey)?.costPaisa ?? l.product.costPaisa) : l.product.costPaisa;
      worth[l.locationId] = (worth[l.locationId] ?? 0) + l.quantity * cost;
    }
    return rows.map((l) => ({ ...l, units: sums.find((s) => s.locationId === l.id)?._sum.quantity ?? 0, worthPaisa: worth[l.id] ?? 0 }));
  });

  r.post("/locations", { onRequest: [app.member("ADMIN")], schema: { tags: ["stock"], body: LocationBody } }, async (req, reply) => {
    const ws = req.ctx.workspaceId;
    const count = await prisma.location.count({ where: { workspaceId: ws } });
    // The first outlet takes over the stock of products that were never split.
    if (count === 0) {
      const loc = await prisma.location.create({ data: { workspaceId: ws, ...req.body, isDefault: true } });
      return reply.code(201).send(loc);
    }
    const loc = await prisma.$transaction(async (tx) => {
      if (req.body.isDefault) await tx.location.updateMany({ where: { workspaceId: ws }, data: { isDefault: false } });
      return tx.location.create({ data: { workspaceId: ws, ...req.body, sort: count } });
    });
    await audit(ws, req.ctx.userId, "location.create", "Location", loc.id, req.body);
    return reply.code(201).send(loc);
  });

  r.patch("/locations/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["stock"], params: IdParam, body: LocationPatch } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const loc = await prisma.location.findFirst({ where: { id: req.params.id, workspaceId: ws } });
    if (!loc) throw notFound("Outlet");
    if (req.body.isDefault === false && loc.isDefault) throw badRequest("Make another outlet the default instead");
    if (req.body.active === false && loc.isDefault) throw badRequest("The default outlet can't be closed. Make another one the default first.");
    return prisma.$transaction(async (tx) => {
      if (req.body.isDefault) await tx.location.updateMany({ where: { workspaceId: ws }, data: { isDefault: false } });
      return tx.location.update({ where: { id: loc.id }, data: req.body });
    });
  });

  r.delete("/locations/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["stock"], params: IdParam } }, async (req) => {
    const loc = await prisma.location.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!loc) throw notFound("Outlet");
    if (loc.isDefault) throw badRequest("The default outlet can't be deleted");
    const units = (await prisma.stockLevel.aggregate({ where: { locationId: loc.id }, _sum: { quantity: true } }))._sum.quantity ?? 0;
    if (units > 0) throw badRequest(`${loc.name} still has ${units} units. Move them to another outlet first.`);
    await prisma.location.delete({ where: { id: loc.id } });
    return { ok: true };
  });

  r.get("/stock/matrix", { onRequest: [app.member()], schema: { tags: ["stock"] } }, async (req) => matrix(req.ctx.workspaceId));

  r.post(
    "/stock/transfer",
    { onRequest: [app.member("AGENT")], schema: { tags: ["stock"], body: z.object({ productId: z.string(), variantId: z.string().nullish(), from: z.string(), to: z.string(), quantity: z.number().int().min(1), note: z.string().max(200).optional() }) } },
    async (req) => {
      const p = await prisma.product.findFirst({ where: { id: req.body.productId, workspaceId: req.ctx.workspaceId } });
      if (!p) throw notFound("Product");
      await transfer(req.ctx.workspaceId, { ...req.body, actorId: req.ctx.userId });
      await audit(req.ctx.workspaceId, req.ctx.userId, "stock.transfer", "Product", p.id, req.body);
      return { ok: true };
    },
  );

  /** Set or change stock at one outlet: `change` adds or removes, `count` sets the counted number. */
  r.post(
    "/stock/adjust",
    {
      onRequest: [app.member("AGENT")],
      schema: { tags: ["stock"], body: z.object({ productId: z.string(), variantId: z.string().nullish(), locationId: z.string(), change: z.number().int().optional(), count: z.number().int().min(0).optional(), reason: z.string().max(200).optional() }) },
    },
    async (req) => {
      const ws = req.ctx.workspaceId;
      const b = req.body;
      if (b.change === undefined && b.count === undefined) throw badRequest("Send change or count");
      const p = await prisma.product.findFirst({ where: { id: b.productId, workspaceId: ws }, include: { variants: true } });
      if (!p) throw notFound("Product");
      if (b.variantId && !p.variants.some((v) => v.id === b.variantId)) throw notFound("Variant");
      await prisma.$transaction(async (tx) => {
        const loc = await locationOrDefault(tx, ws, b.locationId);
        await ensureLevels(tx, ws, p.id, b.variantId ?? "");
        let change = b.change ?? 0;
        if (b.count !== undefined) {
          const lvl = await tx.stockLevel.findUnique({ where: { locationId_productId_variantKey: { locationId: loc.id, productId: p.id, variantKey: b.variantId ?? "" } } });
          change = b.count - (lvl?.quantity ?? 0);
        }
        if (change) await move(tx, { workspaceId: ws, productId: p.id, variantId: b.variantId, locationId: loc.id, change, kind: b.count !== undefined ? "adjust" : change > 0 ? "in" : "out", reason: b.reason ?? (b.count !== undefined ? "Counted" : undefined), actorId: req.ctx.userId });
      });
      return { ok: true };
    },
  );

  r.get(
    "/stock/moves",
    { onRequest: [app.member()], schema: { tags: ["stock"], querystring: z.object({ productId: z.string().optional(), locationId: z.string().optional(), limit: z.coerce.number().min(1).max(500).default(100) }) } },
    async (req) => {
      const ws = req.ctx.workspaceId;
      const rows = await prisma.stockMove.findMany({
        where: { workspaceId: ws, ...(req.query.productId ? { productId: req.query.productId } : {}), ...(req.query.locationId ? { locationId: req.query.locationId } : {}) },
        orderBy: { createdAt: "desc" },
        take: req.query.limit,
      });
      const [products, locations, orders, users] = await Promise.all([
        prisma.product.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.productId))] } }, select: { id: true, name: true, variants: { select: { id: true, name: true } } } }),
        prisma.location.findMany({ where: { workspaceId: ws }, select: { id: true, name: true } }),
        prisma.order.findMany({ where: { id: { in: rows.map((r) => r.orderId).filter((x): x is string => !!x) } }, select: { id: true, number: true } }),
        prisma.user.findMany({ where: { id: { in: rows.map((r) => r.actorId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
      ]);
      return rows.map((m) => {
        const p = products.find((x) => x.id === m.productId);
        const v = m.variantId ? p?.variants.find((x) => x.id === m.variantId) : null;
        return {
          id: m.id, at: m.createdAt, kind: m.kind, label: KIND_LABEL[m.kind] ?? m.kind, change: m.change, reason: m.reason,
          product: p ? (v ? `${p.name} (${v.name})` : p.name) : "Deleted product", location: locations.find((l) => l.id === m.locationId)?.name ?? null,
          orderNumber: orders.find((o) => o.id === m.orderId)?.number ?? null, by: users.find((u) => u.id === m.actorId)?.name ?? null,
        };
      });
    },
  );
}
