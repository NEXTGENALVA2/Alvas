/**
 * Getting data in and out.
 *
 * Import: orders from another online shop (a WooCommerce or Shopify export, or any CSV with similar columns).
 * Columns are recognised by name, rows of the same order are grouped, products are matched by SKU, and each
 * imported order remembers its original number so importing the same file twice adds nothing.
 *
 * Export: customers, orders, order items, products with stock per outlet, inquiries and refunds as CSV files
 * Excel opens (UTF-8 with a byte order mark, so Bangla shows correctly), and a full JSON backup.
 */
import { prisma } from "../lib/prisma.ts";
import { badRequest } from "../lib/errors.ts";
import { contactByPhone } from "./calls.ts";
import { defaultLocation, ensureLevels, move } from "./stock.ts";
import type { OrderStatus, PaymentMode, PaymentStatus } from "../generated/prisma/enums.ts";

// ---------- CSV ----------

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

const cell = (v: unknown) => {
  if (v == null) return "";
  const s = v instanceof Date ? v.toISOString() : String(v);
  // Formula injection guard for spreadsheet apps.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (head: string[], rows: unknown[][]) => "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

// ---------- order import ----------

const ALIASES: Record<string, string[]> = {
  ref: ["order number", "order id", "order no", "order_number", "order", "name", "id", "order #", "number"],
  date: ["order date", "created at", "date", "date created", "created", "order_date", "paid at"],
  status: ["order status", "status", "fulfillment status", "fulfilment status"],
  financial: ["financial status", "payment status"],
  cancelledAt: ["cancelled at", "canceled at"],
  firstName: ["billing first name", "first name", "shipping first name"],
  lastName: ["billing last name", "last name", "shipping last name"],
  name: ["customer", "customer name", "billing name", "shipping name", "full name", "name (billing)", "billing full name"],
  phone: ["billing phone", "phone", "shipping phone", "customer phone", "mobile", "phone (billing)"],
  email: ["billing email", "email", "customer email", "email (billing)"],
  address1: ["shipping address 1", "shipping address1", "address", "shipping address", "billing address 1", "billing address1", "address 1", "street"],
  address2: ["shipping address 2", "shipping address2", "billing address 2", "address 2"],
  city: ["shipping city", "city", "billing city", "district"],
  sku: ["sku", "lineitem sku", "item sku", "product sku"],
  item: ["item name", "lineitem name", "product name", "item", "product", "line item"],
  qty: ["quantity", "qty", "lineitem quantity", "item quantity"],
  price: ["item cost", "item price", "lineitem price", "unit price", "price", "unit_price"],
  shipping: ["order shipping", "shipping", "shipping total", "shipping cost", "delivery charge", "delivery_charge", "shipping amount"],
  discount: ["cart discount", "discount amount", "discount total", "discount", "order discount"],
  total: ["order total", "total", "grand total", "order total amount"],
  payment: ["payment method title", "payment method", "payment gateway", "gateway", "payment"],
  note: ["customer note", "notes", "note", "customer provided note"],
};

export type ImportFormat = "auto" | "woocommerce" | "shopify" | "generic";

function detect(head: string[]): Exclude<ImportFormat, "auto"> {
  if (head.includes("lineitem name") || head.includes("lineitem quantity")) return "shopify";
  if (head.includes("order status") || head.includes("billing first name") || head.includes("order shipping")) return "woocommerce";
  return "generic";
}

const money = (v: string | undefined) => {
  if (!v) return 0;
  const n = Number(String(v).replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

function mapStatus(raw: { status?: string; financial?: string; cancelledAt?: string }, format: string): OrderStatus {
  const s = (raw.status ?? "").toLowerCase().replace(/^wc-/, "");
  const f = (raw.financial ?? "").toLowerCase();
  if (raw.cancelledAt) return "CANCELLED";
  if (format === "shopify") {
    if (f.includes("refund")) return "RETURNED";
    if (s === "fulfilled") return "DELIVERED";
    if (s === "partial") return "IN_TRANSIT";
    return f === "paid" ? "CONFIRMED" : "UNPROCESSED";
  }
  const table: [RegExp, OrderStatus][] = [
    [/unprocess|^new$/, "UNPROCESSED"],
    [/pending|awaiting/, "PENDING"],
    [/hold/, "ON_HOLD"],
    [/processing|confirm/, "CONFIRMED"],
    [/pack/, "PACKING"],
    [/courier|pickup|booked/, "PICKUP_BOOKED"],
    [/ship|transit|dispatch/, "IN_TRANSIT"],
    [/complete|deliver|fulfil/, "DELIVERED"],
    [/return|refund/, "RETURNED"],
    [/cancel|fail|trash/, "CANCELLED"],
  ];
  return table.find(([re]) => re.test(s))?.[1] ?? "UNPROCESSED";
}

function mapPayment(p: string): PaymentMode {
  const s = p.toLowerCase();
  if (/cash on delivery|cod/.test(s)) return "COD";
  if (/bkash/.test(s)) return "BKASH";
  if (/nagad/.test(s)) return "NAGAD";
  if (/card|stripe|visa|master/.test(s)) return "CARD";
  if (!s) return "COD";
  return "ONLINE";
}

export interface ImportResult {
  format: string;
  orders: number;
  created: number;
  skipped: { ref: string; reason: string }[];
  errors: { ref: string; error: string }[];
  unmatchedSkus: string[];
  preview?: { ref: string; customer: string; phone: string; items: string; totalPaisa: number; status: string; date: string }[];
}

export async function importOrders(workspaceId: string, input: { csv: string; format: ImportFormat; takeStock: boolean; dryRun: boolean; actorId: string }): Promise<ImportResult> {
  const table = parseCsv(input.csv);
  if (table.length < 2) throw badRequest("The file has no rows under the header");
  const head = table[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, " "));
  const format = input.format === "auto" ? detect(head) : input.format;
  const col: Record<string, number> = {};
  for (const [k, names] of Object.entries(ALIASES)) {
    const i = names.map((n) => head.indexOf(n)).find((x) => x >= 0);
    if (i !== undefined) col[k] = i;
  }
  if (col.ref === undefined) throw badRequest("Could not find the order number column (Order Number, Order ID or Name)");
  if (col.item === undefined && col.sku === undefined) throw badRequest("Could not find the item columns (Item Name, Lineitem name, Product or SKU)");
  const get = (r: string[], k: string) => (col[k] === undefined ? "" : (r[col[k]] ?? "").trim());

  // Group the rows of each order (Shopify and many WooCommerce exports put one item per row).
  const groups = new Map<string, string[][]>();
  for (const r of table.slice(1)) {
    const ref = get(r, "ref");
    if (!ref) continue;
    (groups.get(ref) ?? groups.set(ref, []).get(ref)!).push(r);
  }
  const products = await prisma.product.findMany({ where: { workspaceId }, include: { variants: true } });
  const bySku = new Map<string, { productId: string; variantId: string | null; costPaisa: number }>();
  for (const p of products) {
    bySku.set(p.sku.toLowerCase(), { productId: p.id, variantId: null, costPaisa: p.costPaisa });
    for (const v of p.variants) if (v.sku) bySku.set(v.sku.toLowerCase(), { productId: p.id, variantId: v.id, costPaisa: v.costPaisa ?? p.costPaisa });
  }
  const refs = [...groups.keys()];
  const already = new Set((await prisma.order.findMany({ where: { workspaceId, externalRef: { in: refs } }, select: { externalRef: true } })).map((o) => o.externalRef));

  const result: ImportResult = { format, orders: groups.size, created: 0, skipped: [], errors: [], unmatchedSkus: [], preview: input.dryRun ? [] : undefined };
  const unmatched = new Set<string>();
  const loc = input.takeStock && !input.dryRun ? await defaultLocation(prisma, workspaceId) : null;

  for (const [ref, rows] of groups) {
    if (already.has(ref)) {
      result.skipped.push({ ref, reason: "Already imported" });
      continue;
    }
    try {
      const first = rows.find((r) => get(r, "phone") || get(r, "name") || get(r, "firstName")) ?? rows[0];
      const name = get(first, "name") || [get(first, "firstName"), get(first, "lastName")].filter(Boolean).join(" ") || "Imported customer";
      const phone = get(first, "phone") || null;
      const address = [get(first, "address1"), get(first, "address2"), get(first, "city")].filter(Boolean).join(", ") || "No address in the import";
      const lines = rows
        .map((r) => {
          const sku = get(r, "sku");
          const hit = sku ? bySku.get(sku.toLowerCase()) : undefined;
          if (sku && !hit) unmatched.add(sku);
          const qty = Math.max(1, Math.round(Number(get(r, "qty")) || 1));
          return { name: get(r, "item") || sku || "Item", quantity: qty, unitPricePaisa: money(get(r, "price")), productId: hit?.productId ?? null, variantId: hit?.variantId ?? null, unitCostPaisa: hit?.costPaisa ?? 0 };
        })
        .filter((l) => l.name);
      if (!lines.length) throw new Error("No items");
      const subtotal = lines.reduce((t, l) => t + l.quantity * l.unitPricePaisa, 0);
      const delivery = money(get(first, "shipping"));
      const discount = Math.abs(money(get(first, "discount")));
      const totalCol = money(get(first, "total"));
      const total = totalCol || subtotal + delivery - discount;
      const status = mapStatus({ status: get(first, "status"), financial: get(first, "financial"), cancelledAt: get(first, "cancelledAt") }, format);
      const paymentMode = mapPayment(get(first, "payment"));
      const fin = get(first, "financial").toLowerCase();
      const paid = status === "DELIVERED" || fin === "paid" || (paymentMode !== "COD" && /complete|processing/.test(get(first, "status").toLowerCase()));
      const paymentStatus: PaymentStatus = fin.includes("refund") ? "REFUNDED" : paid ? "PAID" : "UNPAID";
      const parsedDate = new Date(get(first, "date"));
      const createdAt = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
      if (input.dryRun) {
        if (result.preview!.length < 20) result.preview!.push({ ref, customer: name, phone: phone ?? "", items: lines.map((l) => `${l.quantity} × ${l.name}`).join(", "), totalPaisa: total, status, date: createdAt.toISOString() });
        result.created++;
        continue;
      }
      const contact = (phone ? await contactByPhone(workspaceId, phone) : null) ?? (await prisma.contact.create({ data: { workspaceId, name, phone, email: get(first, "email") || null, address, source: "Imported" } }));
      await prisma.$transaction(async (tx) => {
        const last = await tx.order.findFirst({ where: { workspaceId }, orderBy: { number: "desc" }, select: { number: true } });
        const order = await tx.order.create({
          data: {
            workspaceId, number: (last?.number ?? 1000) + 1, contactId: contact.id, status, source: "STOREFRONT", origin: "website", paymentMode, paymentStatus,
            paidPaisa: paymentStatus === "PAID" ? total : 0, discountPaisa: discount, customerName: name, phone, address, subtotalPaisa: subtotal, deliveryChargePaisa: delivery, totalPaisa: total,
            createdByType: "HUMAN", createdById: input.actorId, note: get(first, "note") || null, externalRef: ref, locationId: loc?.id ?? null, createdAt,
            items: { create: lines },
            events: { create: { status, note: `Imported from ${format === "generic" ? "a CSV file" : format === "woocommerce" ? "WooCommerce" : "Shopify"}, order ${ref}`, actorType: "HUMAN", actorId: input.actorId, createdAt } },
          },
        });
        if (loc && !["CANCELLED", "RETURNED"].includes(status)) {
          for (const l of lines) {
            if (!l.productId) continue;
            await ensureLevels(tx, workspaceId, l.productId, l.variantId ?? "");
            const lvl = await tx.stockLevel.findUnique({ where: { locationId_productId_variantKey: { locationId: loc.id, productId: l.productId, variantKey: l.variantId ?? "" } } });
            const take = Math.min(l.quantity, lvl?.quantity ?? 0);
            if (take > 0) await move(tx, { workspaceId, productId: l.productId, variantId: l.variantId, locationId: loc.id, change: -take, kind: "sale", reason: `Imported order ${ref}`, orderId: order.id, actorId: input.actorId });
          }
        }
        if (!["CANCELLED", "RETURNED"].includes(status)) await tx.contact.update({ where: { id: contact.id }, data: { lifetimePaisa: { increment: total } } });
      });
      result.created++;
    } catch (err: any) {
      result.errors.push({ ref, error: String(err?.message ?? err).slice(0, 200) });
    }
  }
  result.unmatchedSkus = [...unmatched].slice(0, 50);
  return result;
}

// ---------- export ----------

export const EXPORTS = ["orders", "order-items", "customers", "products", "inquiries", "refunds", "stock-moves"] as const;
export type ExportKind = (typeof EXPORTS)[number];

const money2 = (p: number) => (p / 100).toFixed(2);

export async function exportCsv(workspaceId: string, kind: ExportKind, range: { from?: Date; to?: Date; costs?: boolean }): Promise<string> {
  /** Cost columns, only for people who may see cost and profit. */
  const cost = <T,>(v: T): T[] => (range.costs ? [v] : []);
  const createdAt = range.from || range.to ? { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lte: range.to } : {}) } : undefined;
  if (kind === "orders" || kind === "order-items") {
    const orders = await prisma.order.findMany({ where: { workspaceId, deletedAt: null, ...(createdAt ? { createdAt } : {}) }, include: { items: true }, orderBy: { number: "asc" } });
    const locs = await prisma.location.findMany({ where: { workspaceId }, select: { id: true, name: true } });
    if (kind === "order-items") {
      return toCsv(
        ["order_number", "date", "status", "customer", "phone", "sku_product_id", "item", "quantity", "unit_price", ...cost("unit_cost"), "line_total"],
        orders.flatMap((o) => o.items.map((i) => [o.number, o.createdAt, o.status, o.customerName, o.phone, i.productId ?? "", i.name, i.quantity, money2(i.unitPricePaisa), ...cost(money2(i.unitCostPaisa)), money2(i.unitPricePaisa * i.quantity)])),
      );
    }
    return toCsv(
      ["order_number", "date", "status", "source", "came_in_by", "customer", "phone", "address", "items", "subtotal", "delivery_charge", "discount", "vat", "total", "paid", "due", "payment_mode", "payment_status", "courier", "tracking", "courier_fee", "outlet", "ad_platform", "ad_campaign", "hold_reason", "follow_up", "imported_ref", "note"],
      orders.map((o) => [
        o.number, o.createdAt, o.status, o.source, o.origin ?? "", o.customerName, o.phone ?? "", o.address, o.items.map((i) => `${i.quantity} x ${i.name}`).join("; "),
        money2(o.subtotalPaisa), money2(o.deliveryChargePaisa), money2(o.discountPaisa), money2(o.taxPaisa), money2(o.totalPaisa), money2(o.paidPaisa), money2(Math.max(0, o.totalPaisa - o.paidPaisa)),
        o.paymentMode, o.paymentStatus, o.courierProvider ?? "", o.trackingCode ?? "", money2(o.courierFeePaisa), locs.find((l) => l.id === o.locationId)?.name ?? "", o.adProvider ?? "", o.adCampaignName ?? o.adCampaignId ?? "",
        o.holdReason ?? "", o.followUpAt ?? "", o.externalRef ?? "", o.note ?? "",
      ]),
    );
  }
  if (kind === "customers") {
    const rows = await prisma.contact.findMany({ where: { workspaceId, deletedAt: null, ...(createdAt ? { createdAt } : {}) }, include: { _count: { select: { orders: true } } }, orderBy: { createdAt: "asc" } });
    const stats = await prisma.order.groupBy({ by: ["contactId", "status"], where: { workspaceId, deletedAt: null }, _count: true });
    const n = (id: string, s: string) => stats.find((x) => x.contactId === id && x.status === s)?._count ?? 0;
    const lists = await prisma.customerList.findMany({ where: { workspaceId, kind: "phone" } });
    return toCsv(
      ["name", "phone", "email", "address", "city", "source", "tags", "first_contact", "orders", "delivered", "returned", "cancelled", "lifetime_value", "list"],
      rows.map((c) => {
        const key = (c.phone ?? "").replace(/\D/g, "").slice(-10);
        return [c.name, c.phone ?? "", c.email ?? "", c.address ?? "", c.city ?? "", c.source ?? "", c.tags.join("; "), c.firstContactAt, c._count.orders, n(c.id, "DELIVERED"), n(c.id, "RETURNED"), n(c.id, "CANCELLED"), money2(c.lifetimePaisa), key ? (lists.find((l) => l.value === key)?.list ?? "") : ""];
      }),
    );
  }
  if (kind === "products") {
    const [rows, locs] = await Promise.all([
      prisma.product.findMany({ where: { workspaceId }, include: { variants: true, stockLevels: true }, orderBy: { name: "asc" } }),
      prisma.location.findMany({ where: { workspaceId }, orderBy: [{ isDefault: "desc" }, { sort: "asc" }] }),
    ]);
    // Same columns the product import reads, so the file can be edited and imported back.
    return toCsv(
      ["sku", "name", "price", ...cost("cost"), "barcode", "stock", ...locs.map((l) => `stock: ${l.name}`), "active", "description", ...cost("cost_breakdown")],
      rows.flatMap((p) => [
        [p.sku, p.name, money2(p.pricePaisa), ...cost(money2(p.costPaisa)), p.barcode ?? "", p.stock, ...locs.map((l) => p.stockLevels.find((s) => s.locationId === l.id && s.variantKey === "")?.quantity ?? ""), p.active ? "yes" : "no", p.description ?? "", ...cost(Array.isArray(p.costBreakdown) ? (p.costBreakdown as any[]).map((x) => `${x.label}: ${money2(x.amountPaisa)}`).join("; ") : "")],
        ...p.variants.map((v) => [v.sku ?? `${p.sku}-${v.name}`, `${p.name} (${v.name})`, money2(v.pricePaisa ?? p.pricePaisa), ...cost(money2(v.costPaisa ?? p.costPaisa)), v.barcode ?? "", v.stock, ...locs.map((l) => p.stockLevels.find((s) => s.locationId === l.id && s.variantKey === v.id)?.quantity ?? ""), p.active ? "yes" : "no", "option", ...cost("")]),
      ]),
    );
  }
  if (kind === "inquiries") {
    const rows = await prisma.inquiry.findMany({ where: { workspaceId, ...(createdAt ? { createdAt } : {}) }, orderBy: { number: "asc" } });
    return toCsv(["number", "date", "type", "status", "name", "company", "phone", "email", "products", "quantity", "budget", "needed_by", "quote", "source", "message", "notes"], rows.map((i) => [i.number, i.createdAt, i.type, i.status, i.name, i.company ?? "", i.phone ?? "", i.email ?? "", i.products ?? "", i.quantity ?? "", i.budgetPaisa != null ? money2(i.budgetPaisa) : "", i.neededBy ?? "", i.quoteAmountPaisa != null ? money2(i.quoteAmountPaisa) : "", i.source, i.message, i.notes ?? ""]));
  }
  if (kind === "refunds") {
    const rows = await prisma.refund.findMany({ where: { workspaceId, ...(createdAt ? { createdAt } : {}) }, include: { order: { select: { number: true, customerName: true, phone: true } } }, orderBy: { createdAt: "asc" } });
    return toCsv(["date", "order_number", "customer", "phone", "amount", "reason", "status", "method", "reference", "paid_at"], rows.map((r) => [r.createdAt, r.order?.number ?? "", r.order?.customerName ?? "", r.order?.phone ?? "", money2(r.amountPaisa), r.reason, r.status, r.method ?? "", r.reference ?? "", r.paidAt ?? ""]));
  }
  const moves = await prisma.stockMove.findMany({ where: { workspaceId, ...(createdAt ? { createdAt } : {}) }, orderBy: { createdAt: "asc" }, take: 50_000 });
  const [prods, locs] = await Promise.all([prisma.product.findMany({ where: { workspaceId }, select: { id: true, sku: true, name: true } }), prisma.location.findMany({ where: { workspaceId }, select: { id: true, name: true } })]);
  return toCsv(["date", "sku", "product", "outlet", "kind", "change", "reason"], moves.map((m) => { const p = prods.find((x) => x.id === m.productId); return [m.createdAt, p?.sku ?? "", p?.name ?? "", locs.find((l) => l.id === m.locationId)?.name ?? "", m.kind, m.change, m.reason ?? ""]; }));
}

/** Everything the business entered, as one JSON file. Keys, passwords and tokens are left out. */
export async function backup(workspaceId: string) {
  const w = { where: { workspaceId } };
  const [workspace, contacts, orders, products, locations, stockLevels, inquiries, reviews, lists, refunds, exchanges, expenses, recurringCosts, employees, deliveryZones, rules, tags] = await Promise.all([
    prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { name: true, place: true, country: true, currency: true, timezone: true, settings: true, createdAt: true } }),
    prisma.contact.findMany({ where: { workspaceId, deletedAt: null } }),
    prisma.order.findMany({ where: { workspaceId, deletedAt: null }, include: { items: true, events: true, payments: { select: { method: true, status: true, amountPaisa: true, currency: true, transactionId: true, paidAt: true, createdAt: true } } } }),
    prisma.product.findMany({ ...w, include: { variants: true } }),
    prisma.location.findMany(w),
    prisma.stockLevel.findMany(w),
    prisma.inquiry.findMany(w),
    prisma.review.findMany(w),
    prisma.customerList.findMany(w),
    prisma.refund.findMany(w),
    prisma.exchange.findMany(w),
    prisma.expense.findMany(w),
    prisma.recurringCost.findMany(w),
    prisma.employee.findMany({ ...w, select: { name: true, phone: true, email: true, title: true, department: true, joinedAt: true, leftAt: true, active: true, salaryType: true, baseSalaryPaisa: true, allowancePaisa: true, commissionPerOrderPaisa: true } }),
    prisma.deliveryZone.findMany(w),
    prisma.automationRule.findMany(w),
    prisma.conversationTag.findMany(w),
  ]);
  return { exportedAt: new Date().toISOString(), note: "Money fields ending in Paisa are in the minor unit of the shop currency (1/100).", workspace, contacts, orders, products, locations, stockLevels, inquiries, reviews, blockAndAllowLists: lists, refunds, exchanges, expenses, recurringCosts, employees, deliveryZones, automationRules: rules, tags };
}
