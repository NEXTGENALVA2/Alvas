import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { formatTaka } from "../lib/money.ts";
import type { ActorType } from "../generated/prisma/enums.ts";
import { getOrder, serializeOrder } from "./orders.ts";
import { addTags } from "./tags.ts";

/** Why a chat is attached to an order. "placed" is the chat the order was taken in. */
export const LINK_REASONS = {
  placed: "Order placed in this chat",
  cancel: "Wants to cancel",
  change: "Wants to change or exchange",
  delivery: "Asking about delivery",
  payment: "About payment",
  complaint: "Complaint",
  other: "Other",
} as const;
export type LinkReason = keyof typeof LINK_REASONS;
export const REASON_KEYS = Object.keys(LINK_REASONS) as [LinkReason, ...LinkReason[]];

/** Tag put on the chat for reasons the team should be able to filter by. */
const REASON_TAG: Partial<Record<LinkReason, string>> = { cancel: "Cancel request", change: "Exchange request", complaint: "Complaint" };

/** Where an order came from, as the Orders list shows it. */
export const VIA = { chat: "Chat", comment: "Comment", phone: "Phone call", website: "Website", pos: "Shop counter", manual: "Added by hand" } as const;
export type Via = keyof typeof VIA;
export function orderVia(o: { origin: string | null; source: string; conversationId: string | null; channelType: string | null }): Via {
  if (o.origin && o.origin in VIA) return o.origin as Via;
  if (o.source === "POS") return "pos";
  if (o.source === "STOREFRONT") return "website";
  if (o.conversationId || o.channelType) return "chat";
  return "manual";
}

/** Last 10 digits, so 01712345678, +8801712345678 and 880 1712-345678 compare equal. */
export const phoneKey = (p: string | null | undefined) => {
  const d = String(p ?? "").replace(/[০-৯]/g, (c) => String("০১২৩৪৫৬৭৮৯".indexOf(c))).replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
};

const convInclude = { channel: true, contact: true } as const;
const convView = (c: { id: string; contact: { id: string; name: string; phone: string | null }; channel: { id: string; type: string; name: string }; lastMessageAt: Date; lastMessagePreview: string | null; label: string; tags: string[] }) => ({
  id: c.id,
  name: c.contact.name,
  contactId: c.contact.id,
  phone: c.contact.phone,
  channel: c.channel.type,
  channelId: c.channel.id,
  page: c.channel.name,
  label: c.label,
  tags: c.tags,
  lastMessageAt: c.lastMessageAt,
  lastMessagePreview: c.lastMessagePreview,
});

const orderView = (o: { id: string; number: number; status: string; totalPaisa: number; paidPaisa: number; customerName: string; phone: string | null; createdAt: Date; origin: string | null; source: string; conversationId: string | null; channelType: string | null; items: { name: string; quantity: number }[] }) => ({
  id: o.id,
  number: o.number,
  status: o.status,
  totalPaisa: o.totalPaisa,
  duePaisa: Math.max(0, o.totalPaisa - o.paidPaisa),
  customerName: o.customerName,
  phone: o.phone,
  createdAt: o.createdAt,
  via: orderVia(o),
  items: o.items.map((i) => `${i.name}${i.quantity > 1 ? ` x${i.quantity}` : ""}`).join(", "),
});

/**
 * Attach a chat to an order, from either side. Records it on the order timeline, drops the order card into the chat,
 * tags the chat for cancel / exchange / complaint, and fills in the customer's phone if the chat did not have it.
 */
export async function linkOrder(workspaceId: string, orderId: string, conversationId: string, reason: LinkReason, actor: { type: ActorType; id?: string | null }, note?: string) {
  const order = await prisma.order.findFirst({ where: { id: orderId, workspaceId, deletedAt: null } });
  if (!order) throw notFound("Order");
  const conv = await prisma.conversation.findFirst({ where: { id: conversationId, workspaceId }, include: convInclude });
  if (!conv) throw notFound("Conversation");
  const existing = await prisma.orderLink.findUnique({ where: { orderId_conversationId: { orderId, conversationId } } });

  await prisma.$transaction(async (tx) => {
    await tx.orderLink.upsert({
      where: { orderId_conversationId: { orderId, conversationId } },
      create: { workspaceId, orderId, conversationId, reason, note, linkedById: actor.id ?? null, linkedByType: actor.type },
      update: { reason, note },
    });
    // The first chat attached becomes the order's main chat (where payment links and updates go).
    // "origin" is fixed first so a website order keeps saying it came from the website.
    if (!order.conversationId) {
      await tx.order.update({ where: { id: order.id }, data: { conversationId: conv.id, origin: orderVia(order), channelType: order.channelType ?? (order.source === "ONLINE" ? conv.channel.type : undefined) } });
    }
    if (!existing) {
      await tx.orderEvent.create({ data: { orderId: order.id, status: order.status, actorType: actor.type, actorId: actor.id ?? null, note: `${conv.channel.type === "WEB" ? "Website chat" : conv.channel.name} chat with ${conv.contact.name} attached: ${LINK_REASONS[reason].toLowerCase()}${note ? `. ${note}` : ""}` } });
    }
    const convData: { label?: "ORDER" } = {};
    if (reason === "placed" && conv.label !== "ORDER") convData.label = "ORDER";
    if (Object.keys(convData).length) await tx.conversation.update({ where: { id: conv.id }, data: convData });
    if (!conv.contact.phone && order.phone) await tx.contact.update({ where: { id: conv.contact.id }, data: { phone: order.phone } });
  });

  const tag = REASON_TAG[reason];
  if (tag) await addTags(workspaceId, conv.id, [tag]);

  if (!existing) {
    const msg = await prisma.message.create({
      data: {
        workspaceId,
        conversationId: conv.id,
        direction: "OUT",
        senderType: "SYSTEM",
        type: "ORDER_CARD",
        text: `Order #${order.number} attached: ${LINK_REASONS[reason]}, ${formatTaka(order.totalPaisa)}`,
        orderId: order.id,
        deliveryStatus: "SENT",
        meta: { linkReason: reason },
      },
    });
    emitToWorkspace(workspaceId, "message.created", { conversationId: conv.id, message: msg });
  }
  const full = await getOrder(workspaceId, order.id);
  emitToWorkspace(workspaceId, "order.updated", serializeOrder(full));
  return { order: serializeOrder(full), created: !existing };
}

export async function unlinkOrder(workspaceId: string, orderId: string, conversationId: string, actor: { type: ActorType; id?: string | null }) {
  const link = await prisma.orderLink.findFirst({ where: { workspaceId, orderId, conversationId }, include: { order: true, conversation: { include: convInclude } } });
  if (!link) throw notFound("That chat is not attached to this order");
  await prisma.$transaction(async (tx) => {
    await tx.orderLink.delete({ where: { id: link.id } });
    if (link.order.conversationId === conversationId) {
      const next = await tx.orderLink.findFirst({ where: { orderId }, orderBy: { createdAt: "asc" } });
      await tx.order.update({ where: { id: orderId }, data: { conversationId: next?.conversationId ?? null, origin: orderVia(link.order) } });
    }
    await tx.orderEvent.create({ data: { orderId, status: link.order.status, actorType: actor.type, actorId: actor.id ?? null, note: `Chat with ${link.conversation.contact.name} detached` } });
  });
  const full = await getOrder(workspaceId, orderId);
  emitToWorkspace(workspaceId, "order.updated", serializeOrder(full));
  return { order: serializeOrder(full) };
}

/** Orders attached to a chat, and orders that probably belong to this customer but are not attached yet. */
export async function ordersForConversation(workspaceId: string, conversationId: string) {
  const conv = await prisma.conversation.findFirst({ where: { id: conversationId, workspaceId }, include: convInclude });
  if (!conv) throw notFound("Conversation");
  const links = await prisma.orderLink.findMany({ where: { workspaceId, conversationId }, include: { order: { include: { items: true } } }, orderBy: { createdAt: "desc" } });
  const linkedIds = links.map((l) => l.orderId);
  const key = phoneKey(conv.contact.phone);
  const since = new Date(Date.now() - 120 * 86400_000);
  const candidates = await prisma.order.findMany({
    where: { workspaceId, deletedAt: null, id: { notIn: linkedIds }, createdAt: { gte: since }, OR: [{ contactId: conv.contactId }, ...(key ? [{ phone: { endsWith: key } }] : [])] },
    include: { items: true },
    orderBy: { createdAt: "desc" },
    take: 6,
  });
  return {
    linked: links.filter((l) => !l.order.deletedAt).map((l) => ({ ...orderView(l.order), reason: l.reason, reasonLabel: LINK_REASONS[l.reason as LinkReason] ?? l.reason, note: l.note, linkedAt: l.createdAt })),
    suggested: candidates.map((o) => ({ ...orderView(o), why: o.contactId === conv.contactId ? "Same customer" : "Same phone number" })),
  };
}

/** Chats attached to an order, and chats with the same customer or phone that could be attached. */
export async function chatsForOrder(workspaceId: string, orderId: string) {
  const order = await prisma.order.findFirst({ where: { id: orderId, workspaceId, deletedAt: null } });
  if (!order) throw notFound("Order");
  const links = await prisma.orderLink.findMany({ where: { workspaceId, orderId }, include: { conversation: { include: convInclude } }, orderBy: { createdAt: "asc" } });
  const key = phoneKey(order.phone);
  const candidates = await prisma.conversation.findMany({
    where: { workspaceId, id: { notIn: links.map((l) => l.conversationId) }, contact: { deletedAt: null }, OR: [{ contactId: order.contactId }, ...(key ? [{ contact: { phone: { endsWith: key } } }] : [])] },
    include: convInclude,
    orderBy: { lastMessageAt: "desc" },
    take: 6,
  });
  return {
    via: orderVia(order),
    linked: links.map((l) => ({ ...convView(l.conversation), reason: l.reason, reasonLabel: LINK_REASONS[l.reason as LinkReason] ?? l.reason, note: l.note, linkedAt: l.createdAt, main: order.conversationId === l.conversationId })),
    suggested: candidates.map((c) => ({ ...convView(c), why: c.contactId === order.contactId ? "Same customer" : "Same phone number" })),
  };
}

export function assertReason(r: string): LinkReason {
  if (!(r in LINK_REASONS)) throw badRequest("Unknown reason");
  return r as LinkReason;
}
