/**
 * Stock at each outlet and warehouse.
 *
 * StockLevel holds the count per location for a product ("" variant key) or one of its options (variant id).
 * Product.stock and ProductVariant.stock stay the totals across all locations, so every older screen and the
 * oversell guard keep working. Every change writes a StockMove, which is also how a cancelled order puts
 * stock back where it came from.
 */
import { prisma } from "../lib/prisma.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";
import type { Prisma } from "../generated/prisma/client.ts";

type Tx = Prisma.TransactionClient;
type Db = Tx | typeof prisma;

export async function defaultLocation(db: Db, workspaceId: string) {
  const found = await db.location.findFirst({ where: { workspaceId, active: true }, orderBy: [{ isDefault: "desc" }, { sort: "asc" }, { createdAt: "asc" }] });
  if (found) return found;
  return db.location.create({ data: { workspaceId, name: "Main store", type: "outlet", isDefault: true } });
}

export async function locationOrDefault(db: Db, workspaceId: string, locationId?: string | null) {
  if (!locationId) return defaultLocation(db, workspaceId);
  const l = await db.location.findFirst({ where: { id: locationId, workspaceId } });
  if (!l) throw notFound("Outlet");
  return l;
}

/**
 * Products made before outlets existed have totals but no per-location rows: put their whole stock in the
 * default location the first time they are touched. Same for an option added later. Call this before
 * changing a total, because it copies the current total.
 */
export async function ensureLevels(db: Db, workspaceId: string, productId: string, variantKey?: string | null) {
  const rows = await db.stockLevel.findMany({ where: { productId }, select: { variantKey: true } });
  if (rows.length && (variantKey == null || rows.some((r) => r.variantKey === variantKey))) return;
  const p = await db.product.findFirst({ where: { id: productId, workspaceId }, include: { variants: true } });
  if (!p) return;
  const loc = await defaultLocation(db, workspaceId);
  const have = new Set(rows.map((r) => r.variantKey));
  const want = [{ key: "", qty: p.stock }, ...p.variants.map((v) => ({ key: v.id, qty: v.stock }))].filter((x) => !have.has(x.key));
  if (!want.length) return;
  await db.stockLevel.createMany({ data: want.map((x) => ({ workspaceId, locationId: loc.id, productId, variantKey: x.key, quantity: x.qty })), skipDuplicates: true });
}

export interface MoveInput {
  workspaceId: string;
  productId: string;
  variantId?: string | null;
  locationId: string;
  change: number;
  kind: string;
  reason?: string | null;
  orderId?: string | null;
  actorId?: string | null;
  /** Also change the product or variant total. False when the caller already did (the atomic sale guard). */
  touchTotal?: boolean;
}

/** Change stock at one location. Refuses to go below zero there. */
export async function move(db: Db, m: MoveInput) {
  if (!m.change) return;
  await ensureLevels(db, m.workspaceId, m.productId, m.variantId ?? "");
  const variantKey = m.variantId ?? "";
  const where = { locationId_productId_variantKey: { locationId: m.locationId, productId: m.productId, variantKey } };
  if (m.change < 0) {
    const res = await db.stockLevel.updateMany({ where: { locationId: m.locationId, productId: m.productId, variantKey, quantity: { gte: -m.change } }, data: { quantity: { increment: m.change } } });
    if (!res.count) {
      const have = await db.stockLevel.findUnique({ where });
      const loc = await db.location.findUnique({ where: { id: m.locationId }, select: { name: true } });
      throw conflict(`Only ${have?.quantity ?? 0} at ${loc?.name ?? "this outlet"}`);
    }
  } else {
    await db.stockLevel.upsert({ where, create: { workspaceId: m.workspaceId, locationId: m.locationId, productId: m.productId, variantKey, quantity: m.change }, update: { quantity: { increment: m.change } } });
  }
  if (m.touchTotal !== false) {
    if (m.variantId) await db.productVariant.update({ where: { id: m.variantId }, data: { stock: { increment: m.change } } });
    else await db.product.update({ where: { id: m.productId }, data: { stock: { increment: m.change } } });
  }
  await db.stockMove.create({ data: { workspaceId: m.workspaceId, productId: m.productId, variantId: m.variantId ?? null, locationId: m.locationId, kind: m.kind, change: m.change, reason: m.reason ?? null, orderId: m.orderId ?? null, actorId: m.actorId ?? null } });
}

/**
 * Take sold units out of the locations for an order. Starts at `preferred`; if it is short and `strict` is false
 * (online orders), the rest comes from the other locations, default first. The total was already taken atomically.
 */
export async function takeForSale(tx: Tx, workspaceId: string, line: { productId: string; variantId?: string | null; quantity: number }, preferred: string, strict: boolean | "record", orderId: string | null, actorId?: string | null) {
  const variantKey = line.variantId ?? "";
  const levels = await tx.stockLevel.findMany({ where: { productId: line.productId, variantKey, quantity: { gt: 0 } }, include: { location: true } });
  const ordered = [...levels].sort((a, b) => (a.locationId === preferred ? -1 : b.locationId === preferred ? 1 : 0) || Number(b.location.isDefault) - Number(a.location.isDefault) || a.location.sort - b.location.sort);
  let left = line.quantity;
  for (const l of ordered) {
    if (left <= 0) break;
    if (strict && l.locationId !== preferred) break;
    const take = Math.min(left, l.quantity);
    await move(tx, { workspaceId, productId: line.productId, variantId: line.variantId, locationId: l.locationId, change: -take, kind: "sale", orderId, actorId, touchTotal: false });
    left -= take;
  }
  if (left > 0) {
    if (strict === true) {
      const here = levels.find((l) => l.locationId === preferred)?.quantity ?? 0;
      const loc = await tx.location.findUnique({ where: { id: preferred }, select: { name: true } });
      throw conflict(`Only ${here} at ${loc?.name ?? "this outlet"}. Move stock here first.`);
    }
    // Totals said there was enough but the locations disagree (old data): record it against the preferred location.
    await tx.stockLevel.upsert({
      where: { locationId_productId_variantKey: { locationId: preferred, productId: line.productId, variantKey } },
      create: { workspaceId, locationId: preferred, productId: line.productId, variantKey, quantity: 0 },
      update: {},
    });
    await tx.stockMove.create({ data: { workspaceId, productId: line.productId, variantId: line.variantId ?? null, locationId: preferred, kind: "sale", change: -left, reason: "Sold more than the outlet counts showed", orderId, actorId: actorId ?? null } });
  }
}

/** Put an order's units back where they were taken from (cancel, return). */
export async function restockOrder(tx: Tx, workspaceId: string, orderId: string, kind: "return" | "cancel", actorId?: string | null) {
  const moves = await tx.stockMove.findMany({ where: { workspaceId, orderId, kind: { in: ["sale", "return", "cancel"] } } });
  const items = await tx.orderItem.findMany({ where: { orderId } });
  // Net units still out per product, variant and location.
  const net = new Map<string, { productId: string; variantId: string | null; locationId: string | null; qty: number }>();
  for (const m of moves) {
    const k = `${m.productId}|${m.variantId ?? ""}|${m.locationId ?? ""}`;
    const row = net.get(k) ?? { productId: m.productId, variantId: m.variantId, locationId: m.locationId, qty: 0 };
    row.qty += -m.change;
    net.set(k, row);
  }
  const back = [...net.values()].filter((r) => r.qty > 0);
  if (back.length) {
    for (const r of back) {
      const loc = r.locationId ?? (await defaultLocation(tx, workspaceId)).id;
      await move(tx, { workspaceId, productId: r.productId, variantId: r.variantId, locationId: loc, change: r.qty, kind, reason: kind === "return" ? "Parcel returned" : "Order cancelled", orderId, actorId });
    }
    return;
  }
  if (moves.length) return; // everything already back
  // Orders from before outlets existed: return to the default location.
  const loc = await defaultLocation(tx, workspaceId);
  for (const it of items) {
    if (!it.productId) continue;
    await move(tx, { workspaceId, productId: it.productId, variantId: it.variantId, locationId: loc.id, change: it.quantity, kind, reason: kind === "return" ? "Parcel returned" : "Order cancelled", orderId, actorId });
  }
}

/** Move units from one location to another. */
export async function transfer(workspaceId: string, input: { productId: string; variantId?: string | null; from: string; to: string; quantity: number; note?: string; actorId?: string | null }) {
  if (input.from === input.to) throw badRequest("Pick two different outlets");
  if (input.quantity < 1) throw badRequest("Move at least 1");
  return prisma.$transaction(async (tx) => {
    const [a, b] = await Promise.all([locationOrDefault(tx, workspaceId, input.from), locationOrDefault(tx, workspaceId, input.to)]);
    await move(tx, { workspaceId, productId: input.productId, variantId: input.variantId, locationId: a.id, change: -input.quantity, kind: "transfer_out", reason: `To ${b.name}${input.note ? `: ${input.note}` : ""}`, actorId: input.actorId, touchTotal: false });
    await move(tx, { workspaceId, productId: input.productId, variantId: input.variantId, locationId: b.id, change: input.quantity, kind: "transfer_in", reason: `From ${a.name}${input.note ? `: ${input.note}` : ""}`, actorId: input.actorId, touchTotal: false });
    return { ok: true };
  });
}

/** Stock of every product at every location, for the stock matrix. */
export async function matrix(workspaceId: string) {
  const [locations, products] = await Promise.all([
    prisma.location.findMany({ where: { workspaceId }, orderBy: [{ isDefault: "desc" }, { sort: "asc" }, { createdAt: "asc" }] }),
    prisma.product.findMany({ where: { workspaceId }, include: { variants: true, stockLevels: true }, orderBy: { name: "asc" } }),
  ]);
  const def = locations.find((l) => l.isDefault) ?? locations[0];
  const rows = products.flatMap((p) => {
    const levelsFor = (key: string, total: number) => {
      const map: Record<string, number> = {};
      const ls = p.stockLevels.filter((l) => l.variantKey === key);
      // Not split yet: show the whole total at the default location.
      if (!p.stockLevels.length && def) map[def.id] = total;
      for (const l of ls) map[l.locationId] = l.quantity;
      return map;
    };
    const base = { productId: p.id, sku: p.sku, active: p.active, costPaisa: p.costPaisa, pricePaisa: p.pricePaisa };
    const rowsForP = [{ ...base, variantId: null as string | null, name: p.name, total: p.stock, levels: levelsFor("", p.stock) }];
    for (const v of p.variants) rowsForP.push({ ...base, variantId: v.id, name: `${p.name} (${v.name})`, total: v.stock, levels: levelsFor(v.id, v.stock), costPaisa: v.costPaisa ?? p.costPaisa, pricePaisa: v.pricePaisa ?? p.pricePaisa });
    // A product sold only by its options has nothing on the product line itself.
    return p.variants.length ? rowsForP.filter((r, i) => i > 0 || r.total !== 0) : rowsForP;
  });
  return { locations, rows };
}
