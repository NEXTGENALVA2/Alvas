import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { orderInclude, serializeOrder } from "../services/orders.ts";

const DAYS = { today: 1, "7d": 7, "30d": 30 } as const;

function rangeFor(period: keyof typeof DAYS, tz: string) {
  // Start of "today" in the workspace's timezone, then go back N-1 days.
  const now = new Date();
  const local = new Date(now.toLocaleString("en-US", { timeZone: tz }));
  const offset = now.getTime() - local.getTime();
  local.setHours(0, 0, 0, 0);
  const start = new Date(local.getTime() + offset - (DAYS[period] - 1) * 86400_000);
  return { start, end: now };
}

export default async function dashboardRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get("/dashboard", { onRequest: [app.member()], schema: { tags: ["dashboard"], querystring: z.object({ period: z.enum(["today", "7d", "30d"]).default("7d") }) } }, async (req) => {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: req.ctx.workspaceId } });
    const { start, end } = rangeFor(req.query.period, ws.timezone);

    const perDay = await prisma.$queryRaw<{ day: string; ai: bigint; human: bigint }[]>`
      SELECT to_char(date_trunc('day', "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${ws.timezone}), 'YYYY-MM-DD') AS day,
             count(*) FILTER (WHERE "senderType" = 'AI') AS ai,
             count(*) FILTER (WHERE "senderType" = 'HUMAN') AS human
      FROM "Message"
      WHERE "workspaceId" = ${ws.id} AND "direction" = 'OUT' AND "createdAt" >= ${start} AND "createdAt" <= ${end}
        AND "deletedAt" IS NULL AND "deliveryStatus" <> 'FAILED'
      GROUP BY 1 ORDER BY 1`;
    const [lat] = await prisma.$queryRaw<{ median: number | null }[]>`
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY "aiLatencyMs") AS median
      FROM "Message" WHERE "workspaceId" = ${ws.id} AND "senderType" = 'AI' AND "aiLatencyMs" IS NOT NULL AND "createdAt" >= ${start}`;

    const orderWhere = { workspaceId: ws.id, deletedAt: null, createdAt: { gte: start }, conversationId: { not: null } };
    const [ordersFromChat, value, received, latest] = await Promise.all([
      prisma.order.count({ where: orderWhere }),
      prisma.order.aggregate({ where: { ...orderWhere, status: { notIn: ["RETURNED", "CANCELLED"] } }, _sum: { totalPaisa: true } }),
      prisma.message.count({ where: { workspaceId: ws.id, senderType: "CUSTOMER", createdAt: { gte: start } } }),
      prisma.order.findMany({ where: { workspaceId: ws.id, deletedAt: null }, include: orderInclude, orderBy: { createdAt: "desc" }, take: 4 }),
    ]);

    // Fill missing days with zeros so the chart has one bar per day.
    const byDay = new Map(perDay.map((d) => [d.day, d]));
    const series = Array.from({ length: DAYS[req.query.period] }, (_, i) => {
      const d = new Date(start.getTime() + i * 86400_000 + 12 * 3600_000);
      const key = d.toLocaleDateString("en-CA", { timeZone: ws.timezone });
      const row = byDay.get(key);
      return { day: key, weekday: d.toLocaleDateString("en-US", { weekday: "short", timeZone: ws.timezone }), ai: Number(row?.ai ?? 0), human: Number(row?.human ?? 0) };
    });
    const ai = series.reduce((n, d) => n + d.ai, 0);
    const human = series.reduce((n, d) => n + d.human, 0);
    return {
      period: req.query.period,
      from: start,
      aiShare: ai + human ? Math.round((ai / (ai + human)) * 100) : 0,
      aiReplies: ai,
      humanReplies: human,
      customerMessages: received,
      medianAiReplySeconds: lat?.median ? Math.round(lat.median / 100) / 10 : null,
      ordersFromChat,
      orderValuePaisa: value._sum.totalPaisa ?? 0,
      series,
      latestOrders: latest.map(serializeOrder),
    };
  });

  /** Orders as CSV for Excel / Google Sheets. */
  r.get("/reports/orders.csv", { onRequest: [app.member()], schema: { tags: ["reports"], querystring: z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }) } }, async (req, reply) => {
    const rows = await prisma.order.findMany({
      where: { workspaceId: req.ctx.workspaceId, deletedAt: null, createdAt: { gte: req.query.from, lte: req.query.to } },
      include: { items: true },
      orderBy: { createdAt: "desc" },
      take: 10000,
    });
    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      "number,created,customer,phone,address,items,subtotal,delivery,total,payment,status,courier,tracking,created_by",
      ...rows.map((o) =>
        [o.number, o.createdAt.toISOString(), o.customerName, o.phone, o.address, o.items.map((i) => `${i.quantity} x ${i.name}`).join("; "), o.subtotalPaisa / 100, o.deliveryChargePaisa / 100, o.totalPaisa / 100, o.paymentMode, o.status, o.courierProvider, o.trackingCode, o.createdByType]
          .map(q)
          .join(","),
      ),
    ];
    return reply.header("content-disposition", 'attachment; filename="orders.csv"').type("text/csv; charset=utf-8").send("﻿" + lines.join("\n"));
  });

  /** Ctrl+K palette: customers, orders, conversations. */
  r.get("/search", { onRequest: [app.member()], schema: { tags: ["dashboard"], querystring: z.object({ q: z.string().min(1) }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const q = req.query.q;
    const num = /^\d+$/.test(q) ? Number(q) : null;
    const [contacts, orders, conversations] = await Promise.all([
      prisma.contact.findMany({ where: { workspaceId: ws, deletedAt: null, OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] }, take: 5 }),
      prisma.order.findMany({ where: { workspaceId: ws, deletedAt: null, OR: [...(num ? [{ number: num }] : []), { customerName: { contains: q, mode: "insensitive" } }, { trackingCode: { contains: q } }] }, take: 5 }),
      prisma.conversation.findMany({ where: { workspaceId: ws, OR: [{ contact: { name: { contains: q, mode: "insensitive" } } }, { lastMessagePreview: { contains: q, mode: "insensitive" } }] }, include: { contact: true, channel: true }, take: 5 }),
    ]);
    return {
      contacts: contacts.map((c) => ({ id: c.id, label: c.name, hint: c.phone })),
      orders: orders.map((o) => ({ id: o.id, label: `Order ${o.number}, ${o.customerName}`, hint: o.status })),
      conversations: conversations.map((c) => ({ id: c.id, label: c.contact.name, hint: c.channel.type })),
    };
  });

  // ---- notifications ----
  r.get("/notifications", { onRequest: [app.member()], schema: { tags: ["notifications"], querystring: z.object({ unread: z.enum(["true", "false"]).optional() }) } }, async (req) => {
    const where = { workspaceId: req.ctx.workspaceId, OR: [{ userId: null }, { userId: req.ctx.userId }], ...(req.query.unread === "true" ? { readAt: null } : {}) };
    const [items, unread] = await Promise.all([
      prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.notification.count({ where: { ...where, readAt: null } }),
    ]);
    return { items, unread };
  });

  r.post("/notifications/read", { onRequest: [app.member()], schema: { tags: ["notifications"], body: z.object({ ids: z.array(z.string()).optional() }) } }, async (req) => {
    const res = await prisma.notification.updateMany({
      where: { workspaceId: req.ctx.workspaceId, OR: [{ userId: null }, { userId: req.ctx.userId }], readAt: null, ...(req.body.ids ? { id: { in: req.body.ids } } : {}) },
      data: { readAt: new Date() },
    });
    return { updated: res.count };
  });
}
