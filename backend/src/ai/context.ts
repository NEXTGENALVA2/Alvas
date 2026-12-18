import { prisma } from "../lib/prisma.ts";
import type { ReplyContext, CatalogItem } from "./types.ts";
import { searchKnowledge } from "./knowledge.ts";

export async function loadSettings(workspaceId: string) {
  return prisma.aiSettings.upsert({ where: { workspaceId }, create: { workspaceId }, update: {} });
}

export async function loadCatalog(workspaceId: string): Promise<CatalogItem[]> {
  const products = await prisma.product.findMany({ where: { workspaceId, active: true }, include: { variants: true }, orderBy: { name: "asc" }, take: 200 });
  return products.map((p) => ({ sku: p.sku, name: p.name, pricePaisa: p.pricePaisa, stock: p.stock, variants: p.variants.map((v) => ({ name: v.name, pricePaisa: v.pricePaisa, stock: v.stock })) }));
}

export async function loadZones(workspaceId: string) {
  const zones = await prisma.deliveryZone.findMany({ where: { workspaceId }, orderBy: { chargePaisa: "asc" } });
  return zones.map((z) => ({ name: z.name, chargePaisa: z.chargePaisa, days: z.days, keywords: z.keywords }));
}

const hhmm = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ");

/** Everything the AI may know for one conversation: last 20 messages, contact, orders, catalog, zones, matching knowledge. */
export async function buildReplyContext(conversationId: string): Promise<{ ctx: ReplyContext; workspaceId: string; contactId: string } | null> {
  const conv = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { channel: true, contact: true, workspace: true, messages: { orderBy: { createdAt: "desc" }, take: 20, where: { deletedAt: null } } },
  });
  if (!conv) return null;
  const workspaceId = conv.workspaceId;
  // A voice message counts as its transcript, when it has one.
  const said = (m: { text: string | null; meta: unknown }) => m.text || ((m.meta as any)?.transcript?.text ? `(voice message) ${(m.meta as any).transcript.text}` : null);
  const messages = [...conv.messages].reverse().map((m) => ({ ...m, text: said(m) })).filter((m) => m.text && !(m.meta as any)?.draft);
  const lastCustomer = [...messages].reverse().find((m) => m.senderType === "CUSTOMER");
  const referral = messages.map((m) => (m.meta as any)?.referral).find(Boolean);

  const [settings, catalog, zones, orders, knowledge] = await Promise.all([
    loadSettings(workspaceId),
    loadCatalog(workspaceId),
    loadZones(workspaceId),
    prisma.order.findMany({ where: { workspaceId, contactId: conv.contactId, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 5, include: { items: true } }),
    searchKnowledge(workspaceId, lastCustomer?.text ?? ""),
  ]);

  const ctx: ReplyContext = {
    business: { name: conv.workspace.name, place: conv.workspace.place },
    settings,
    channel: conv.channel.type,
    contact: { name: conv.contact.name, phone: conv.contact.phone, address: conv.contact.address, city: conv.contact.city, ordersCount: orders.length },
    recentOrders: orders.map((o) => ({ number: o.number, status: o.status, trackingCode: o.trackingCode, courier: o.courierProvider, totalPaisa: o.totalPaisa, items: o.items.map((i) => `${i.quantity} x ${i.name}`).join(", ") })),
    catalog,
    zones,
    knowledge,
    transcript: messages.map((m) => ({
      from: m.senderType === "CUSTOMER" ? "customer" : m.senderType === "AI" ? "ai" : m.senderType === "HUMAN" ? "human" : "system",
      text: m.text!,
      at: hhmm(m.createdAt),
    })),
    adContext: referral?.adTitle ?? null,
  };
  return { ctx, workspaceId, contactId: conv.contactId };
}
