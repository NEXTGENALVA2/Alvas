/**
 * Business settings (checkout, reviews, print, automatic calls, transcription), block and allow lists,
 * product reviews, inquiries and abandoned carts: the admin side. The public side is in routes/sites.ts.
 */
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";
import { audit } from "../lib/audit.ts";
import { DEFAULTS, PRINT_SIZES, SECTIONS, getSettings, saveSection, type SectionKey } from "../services/settings.ts";
import { customerRisk, normalizeValue } from "../services/checkout.ts";
import { contactsWithPhones } from "../services/phones.ts";
import { SIZE_LABELS } from "../services/print.ts";
import { formatMoney } from "../lib/money.ts";
import { env } from "../config/env.ts";
import { IdParam } from "./_shared.ts";

export const INQUIRY_STATUSES = ["NEW", "IN_PROGRESS", "QUOTED", "WON", "LOST"] as const;

export default async function shopRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  // ---------- settings ----------
  r.get("/settings", { onRequest: [app.member()], schema: { tags: ["settings"] } }, async (req) => ({
    ...(await getSettings(req.ctx.workspaceId)),
    meta: { printSizes: PRINT_SIZES.map((k) => ({ key: k, label: SIZE_LABELS[k] })), defaults: DEFAULTS },
  }));

  r.patch(
    "/settings/:section",
    { onRequest: [app.member("ADMIN")], schema: { tags: ["settings"], params: z.object({ section: z.enum(Object.keys(SECTIONS) as [SectionKey, ...SectionKey[]]) }), body: z.record(z.string(), z.unknown()) } },
    async (req) => {
      const key = req.params.section;
      const parsed = SECTIONS[key].partial().safeParse(req.body);
      if (!parsed.success) throw badRequest("Some settings are not valid", parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
      const next = await saveSection(req.ctx.workspaceId, key, parsed.data as any);
      await audit(req.ctx.workspaceId, req.ctx.userId, "settings.update", "Workspace", req.ctx.workspaceId, { section: key });
      return next[key];
    },
  );

  // ---------- block and allow lists ----------
  r.get("/lists", { onRequest: [app.member()], schema: { tags: ["checkout"], querystring: z.object({ list: z.enum(["block", "allow"]).optional(), q: z.string().optional() }) } }, async (req) => {
    const rows = await prisma.customerList.findMany({
      where: { workspaceId: req.ctx.workspaceId, ...(req.query.list ? { list: req.query.list } : {}), ...(req.query.q ? { OR: [{ value: { contains: req.query.q.toLowerCase() } }, { reason: { contains: req.query.q, mode: "insensitive" } }] } : {}) },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    // Names for phone entries, from the customer list.
    const phones = rows.filter((r) => r.kind === "phone").map((r) => r.value);
    const contacts = await contactsWithPhones(req.ctx.workspaceId, phones);
    return rows.map((r) => ({ ...r, name: r.kind === "phone" ? (contacts.find((c) => c.key === r.value)?.name ?? null) : null }));
  });

  r.post(
    "/lists",
    { onRequest: [app.member("AGENT")], schema: { tags: ["checkout"], body: z.object({ list: z.enum(["block", "allow"]), kind: z.enum(["phone", "email", "ip"]).default("phone"), value: z.string().trim().min(3).max(120), reason: z.string().trim().max(200).optional() }) } },
    async (req, reply) => {
      const b = req.body;
      const value = normalizeValue(b.kind, b.value);
      if (b.kind === "phone" && value.length < 7) throw badRequest("That phone number looks too short");
      const existing = await prisma.customerList.findUnique({ where: { workspaceId_kind_value: { workspaceId: req.ctx.workspaceId, kind: b.kind, value } } });
      if (existing && existing.list === b.list) throw conflict("Already on this list");
      // A number is on one list at a time: adding to the other list moves it.
      const row = existing
        ? await prisma.customerList.update({ where: { id: existing.id }, data: { list: b.list, reason: b.reason ?? null, createdById: req.ctx.userId } })
        : await prisma.customerList.create({ data: { workspaceId: req.ctx.workspaceId, list: b.list, kind: b.kind, value, reason: b.reason ?? null, createdById: req.ctx.userId } });
      await audit(req.ctx.workspaceId, req.ctx.userId, `list.${b.list}`, "CustomerList", row.id, { kind: b.kind, value });
      return reply.code(201).send(row);
    },
  );

  r.delete("/lists/:id", { onRequest: [app.member("AGENT")], schema: { tags: ["checkout"], params: IdParam } }, async (req) => {
    const res = await prisma.customerList.deleteMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!res.count) throw notFound("Entry");
    return { ok: true };
  });

  /** Order history and list status for one phone, shown on orders before confirming a COD parcel. */
  r.get("/lists/check", { onRequest: [app.member()], schema: { tags: ["checkout"], querystring: z.object({ phone: z.string().min(3) }) } }, async (req) => (await customerRisk(req.ctx.workspaceId, req.query.phone)) ?? { phone: req.query.phone, orders: 0 });

  // ---------- reviews ----------
  r.get("/reviews", { onRequest: [app.member()], schema: { tags: ["reviews"], querystring: z.object({ status: z.enum(["PENDING", "APPROVED", "HIDDEN"]).optional(), productId: z.string().optional() }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const [rows, counts] = await Promise.all([
      prisma.review.findMany({ where: { workspaceId: ws, ...(req.query.status ? { status: req.query.status } : {}), ...(req.query.productId ? { productId: req.query.productId } : {}) }, include: { product: { select: { name: true, sku: true } } }, orderBy: { createdAt: "desc" }, take: 300 }),
      prisma.review.groupBy({ by: ["status"], where: { workspaceId: ws }, _count: true, _avg: { rating: true } }),
    ]);
    const approved = counts.find((c) => c.status === "APPROVED");
    return {
      items: rows.map((x) => ({ ...x, productName: x.product.name, sku: x.product.sku, product: undefined })),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      average: approved?._avg.rating ? Math.round(approved._avg.rating * 10) / 10 : null,
    };
  });

  r.post(
    "/reviews",
    { onRequest: [app.member("AGENT")], schema: { tags: ["reviews"], body: z.object({ productId: z.string(), name: z.string().trim().min(1).max(80), rating: z.number().int().min(1).max(5), text: z.string().trim().max(1000).optional(), orderId: z.string().optional() }) } },
    async (req, reply) => {
      const p = await prisma.product.findFirst({ where: { id: req.body.productId, workspaceId: req.ctx.workspaceId } });
      if (!p) throw notFound("Product");
      return reply.code(201).send(await prisma.review.create({ data: { workspaceId: req.ctx.workspaceId, ...req.body, status: "APPROVED", verified: !!req.body.orderId } }));
    },
  );

  r.patch(
    "/reviews/:id",
    { onRequest: [app.member("AGENT")], schema: { tags: ["reviews"], params: IdParam, body: z.object({ status: z.enum(["PENDING", "APPROVED", "HIDDEN"]).optional(), reply: z.string().trim().max(1000).nullable().optional() }) } },
    async (req) => {
      const res = await prisma.review.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, data: req.body });
      if (!res.count) throw notFound("Review");
      return prisma.review.findUniqueOrThrow({ where: { id: req.params.id } });
    },
  );

  r.delete("/reviews/:id", { onRequest: [app.member("AGENT")], schema: { tags: ["reviews"], params: IdParam } }, async (req) => {
    const res = await prisma.review.deleteMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!res.count) throw notFound("Review");
    return { ok: true };
  });

  // ---------- inquiries ----------
  r.get(
    "/inquiries",
    { onRequest: [app.member()], schema: { tags: ["inquiries"], querystring: z.object({ status: z.enum(INQUIRY_STATUSES).optional(), type: z.enum(["customer", "corporate"]).optional(), q: z.string().optional() }) } },
    async (req) => {
      const ws = req.ctx.workspaceId;
      const q = req.query.q;
      const [rows, counts, users] = await Promise.all([
        prisma.inquiry.findMany({
          where: {
            workspaceId: ws,
            ...(req.query.status ? { status: req.query.status } : {}),
            ...(req.query.type ? { type: req.query.type } : {}),
            ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { company: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { products: { contains: q, mode: "insensitive" } }, { message: { contains: q, mode: "insensitive" } }] } : {}),
          },
          orderBy: { createdAt: "desc" },
          take: 300,
        }),
        prisma.inquiry.groupBy({ by: ["status"], where: { workspaceId: ws }, _count: true }),
        prisma.membership.findMany({ where: { workspaceId: ws }, include: { user: { select: { id: true, name: true } } } }),
      ]);
      return {
        items: rows.map((i) => ({ ...i, assignee: users.find((u) => u.userId === i.assigneeId)?.user.name ?? null })),
        counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
        statuses: INQUIRY_STATUSES,
      };
    },
  );

  const InquiryBody = z.object({
    type: z.enum(["customer", "corporate"]).default("customer"),
    name: z.string().trim().min(1).max(100),
    company: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(30).optional(),
    email: z.string().trim().email().optional(),
    products: z.string().trim().max(500).optional(),
    quantity: z.number().int().min(1).optional(),
    budgetTaka: z.number().min(0).optional(),
    neededBy: z.coerce.date().optional(),
    message: z.string().trim().min(2).max(3000),
    source: z.enum(["website", "chat", "phone", "manual", "email"]).default("manual"),
  });

  r.post("/inquiries", { onRequest: [app.member("AGENT")], schema: { tags: ["inquiries"], body: InquiryBody } }, async (req, reply) => {
    const { budgetTaka, ...b } = req.body;
    const inq = await createInquiry(req.ctx.workspaceId, { ...b, budgetPaisa: budgetTaka === undefined ? undefined : Math.round(budgetTaka * 100) });
    return reply.code(201).send(inq);
  });

  r.patch(
    "/inquiries/:id",
    {
      onRequest: [app.member("AGENT")],
      schema: {
        tags: ["inquiries"],
        params: IdParam,
        body: z.object({ status: z.enum(INQUIRY_STATUSES), assigneeId: z.string().nullable(), notes: z.string().max(3000).nullable(), quoteTaka: z.number().min(0).nullable(), type: z.enum(["customer", "corporate"]) }).partial(),
      },
    },
    async (req) => {
      const { quoteTaka, ...rest } = req.body;
      const res = await prisma.inquiry.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, data: { ...rest, ...(quoteTaka === undefined ? {} : { quoteAmountPaisa: quoteTaka === null ? null : Math.round(quoteTaka * 100) }) } });
      if (!res.count) throw notFound("Inquiry");
      return prisma.inquiry.findUniqueOrThrow({ where: { id: req.params.id } });
    },
  );

  r.delete("/inquiries/:id", { onRequest: [app.member("AGENT")], schema: { tags: ["inquiries"], params: IdParam } }, async (req) => {
    const res = await prisma.inquiry.deleteMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!res.count) throw notFound("Inquiry");
    return { ok: true };
  });

  // ---------- abandoned carts ----------
  r.get("/carts", { onRequest: [app.member()], schema: { tags: ["carts"], querystring: z.object({ status: z.enum(["OPEN", "REMINDED", "RECOVERED", "LOST"]).optional() }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    // A cart counts as abandoned once nothing happened for 30 minutes.
    const idle = new Date(Date.now() - 30 * 60_000);
    const [rows, counts, sums, site] = await Promise.all([
      prisma.abandonedCart.findMany({ where: { workspaceId: ws, ...(req.query.status ? { status: req.query.status } : {}), OR: [{ status: { not: "OPEN" } }, { lastActivityAt: { lt: idle } }] }, orderBy: { lastActivityAt: "desc" }, take: 300 }),
      prisma.abandonedCart.groupBy({ by: ["status"], where: { workspaceId: ws, OR: [{ status: { not: "OPEN" } }, { lastActivityAt: { lt: idle } }] }, _count: true }),
      prisma.abandonedCart.groupBy({ by: ["status"], where: { workspaceId: ws }, _sum: { subtotalPaisa: true } }),
      prisma.site.findFirst({ where: { workspaceId: ws, publishedAt: { not: null } }, select: { slug: true } }),
    ]);
    const orders = await prisma.order.findMany({ where: { id: { in: rows.map((c) => c.orderId).filter((x): x is string => !!x) } }, select: { id: true, number: true } });
    return {
      items: rows.map((c) => ({ ...c, orderNumber: orders.find((o) => o.id === c.orderId)?.number ?? null, recoverUrl: site ? `/s/${site.slug}?cart=${c.token}` : null })),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      value: Object.fromEntries(sums.map((s) => [s.status, s._sum.subtotalPaisa ?? 0])),
    };
  });

  /** The text to send a customer who left a cart: their items and a link that refills the cart. */
  r.post("/carts/:id/remind", { onRequest: [app.member("AGENT")], schema: { tags: ["carts"], params: IdParam } }, async (req) => {
    const cart = await prisma.abandonedCart.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!cart) throw notFound("Cart");
    const [ws, site] = await Promise.all([prisma.workspace.findUniqueOrThrow({ where: { id: cart.workspaceId } }), cart.siteId ? prisma.site.findUnique({ where: { id: cart.siteId } }) : null]);
    const items = (cart.items as any[]).map((i) => `${i.quantity} × ${i.name}`).join(", ");
    const url = site ? `${env.PUBLIC_URL.replace(/\/$/, "")}/s/${site.slug}?cart=${cart.token}` : null;
    const first = (cart.name ?? "").split(/\s+/)[0];
    const message = `${first ? `Hi ${first}, ` : "Hi, "}you left ${items} (${formatMoney(cart.subtotalPaisa, ws.currency)}) in your cart at ${ws.name}.${url ? ` Finish your order here: ${url}` : ""} Reply if you have any questions.`;
    await prisma.abandonedCart.update({ where: { id: cart.id }, data: { status: cart.status === "RECOVERED" ? cart.status : "REMINDED", remindedAt: new Date() } });
    return { message, phone: cart.phone, url, whatsapp: cart.phone ? `https://wa.me/${cart.phone.replace(/\D/g, "").replace(/^0/, "880")}?text=${encodeURIComponent(message)}` : null };
  });

  r.patch("/carts/:id", { onRequest: [app.member("AGENT")], schema: { tags: ["carts"], params: IdParam, body: z.object({ status: z.enum(["OPEN", "REMINDED", "RECOVERED", "LOST"]) }) } }, async (req) => {
    const res = await prisma.abandonedCart.updateMany({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, data: { status: req.body.status } });
    if (!res.count) throw notFound("Cart");
    return prisma.abandonedCart.findUniqueOrThrow({ where: { id: req.params.id } });
  });
}

export async function createInquiry(
  workspaceId: string,
  b: { type?: string; name: string; company?: string; phone?: string; email?: string; products?: string; quantity?: number; budgetPaisa?: number; neededBy?: Date; message: string; source?: string; details?: Record<string, unknown> },
) {
  // Link to the customer record when the phone is known; create one for a new customer.
  let contactId: string | null = null;
  if (b.phone) {
    const [c] = await contactsWithPhones(workspaceId, [b.phone]);
    contactId = c?.id ?? (await prisma.contact.create({ data: { workspaceId, name: b.company ? `${b.name} (${b.company})` : b.name, phone: b.phone, email: b.email, source: "Inquiry" } })).id;
  }
  // Numbers are per business; retry once if two arrive at the same moment.
  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await prisma.inquiry.findFirst({ where: { workspaceId }, orderBy: { number: "desc" }, select: { number: true } });
    try {
      return await prisma.inquiry.create({
        data: {
          workspaceId,
          number: (last?.number ?? 100) + 1,
          type: b.type ?? "customer",
          name: b.name,
          company: b.company,
          phone: b.phone,
          email: b.email,
          products: b.products,
          quantity: b.quantity,
          budgetPaisa: b.budgetPaisa,
          neededBy: b.neededBy,
          message: b.message,
          source: b.source ?? "manual",
          details: (b.details ?? {}) as any,
          contactId,
        },
      });
    } catch (e: any) {
      if (e.code !== "P2002" || attempt === 2) throw e;
    }
  }
  throw new Error("unreachable");
}
