import { prisma } from "../lib/prisma.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { phoneKey } from "../integrations/common.ts";
import type { Call, CallStatus, Contact } from "../generated/prisma/client.ts";

/** Same number written differently (01711..., +8801711..., 8801711-...) finds the same customer. */
export async function contactByPhone(workspaceId: string, phone: string) {
  const key = phoneKey(phone);
  if (key.length < 8) return null;
  const [hit] = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Contact" WHERE "workspaceId" = ${workspaceId} AND "deletedAt" IS NULL
      AND right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = ${key}
    ORDER BY "updatedAt" DESC LIMIT 1`;
  return hit ? prisma.contact.findUnique({ where: { id: hit.id } }) : null;
}

/** Twilio client identities allow letters, digits and underscores. */
export const agentIdentity = (userId: string) => `agent_${userId.replace(/-/g, "")}`;
export const userIdFromIdentity = (identity: string) => {
  const hex = identity.replace(/^client:/, "").replace(/^agent_/, "");
  return /^[0-9a-f]{32}$/.test(hex) ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` : null;
};

export function serializeCall(c: Call & { contact?: Contact | null }) {
  return {
    id: c.id,
    provider: c.provider,
    direction: c.direction,
    status: c.status,
    from: c.fromNumber,
    to: c.toNumber,
    contact: c.contact ? { id: c.contact.id, name: c.contact.name, phone: c.contact.phone, address: c.contact.address, lifetimePaisa: c.contact.lifetimePaisa } : null,
    agentId: c.agentId,
    startedAt: c.startedAt,
    answeredAt: c.answeredAt,
    endedAt: c.endedAt,
    durationSec: c.durationSec,
    recordingUrl: c.recordingUrl,
    note: c.note,
    outcome: c.outcome,
    auto: c.auto,
    purpose: c.purpose,
    orderId: c.orderId,
    digits: c.digits,
    attempt: c.attempt,
  };
}

const FINAL: CallStatus[] = ["COMPLETED", "MISSED", "BUSY", "NO_ANSWER", "FAILED"];

/** Move a call to a new status, filling answered / ended times and the duration. Never reopens a finished call. */
export async function updateCallStatus(callId: string, status: CallStatus, extra: { durationSec?: number; recordingUrl?: string; agentId?: string | null } = {}) {
  const c = await prisma.call.findUnique({ where: { id: callId } });
  if (!c) return null;
  const now = new Date();
  const finished = FINAL.includes(c.status);
  const data: Record<string, unknown> = {};
  if (extra.recordingUrl) data.recordingUrl = extra.recordingUrl;
  if (!finished) {
    // An answered call that ends is completed, a ringing call that ends was missed.
    const next = status === "COMPLETED" && !c.answeredAt ? "MISSED" : status;
    data.status = next;
    if (next === "IN_PROGRESS" && !c.answeredAt) data.answeredAt = now;
    if (FINAL.includes(next)) {
      data.endedAt = now;
      data.durationSec = extra.durationSec ?? (c.answeredAt ? Math.round((now.getTime() - c.answeredAt.getTime()) / 1000) : 0);
    }
    if (extra.agentId !== undefined && !c.agentId) data.agentId = extra.agentId;
  } else if (extra.durationSec && !c.durationSec) data.durationSec = extra.durationSec;
  if (!Object.keys(data).length) return prisma.call.findUnique({ where: { id: callId }, include: { contact: true } });
  const updated = await prisma.call.update({ where: { id: callId }, data, include: { contact: true } });
  emitToWorkspace(updated.workspaceId, "call.updated", serializeCall(updated));
  return updated;
}

/** A call reached the shop: log it, find who it is, and ring the agents' screens. */
export async function logIncoming(input: { workspaceId: string; integrationId: string | null; provider: string; externalId: string | null; from: string; to: string }) {
  const contact = await contactByPhone(input.workspaceId, input.from);
  const call = await prisma.call.create({
    data: { workspaceId: input.workspaceId, integrationId: input.integrationId, provider: input.provider, externalId: input.externalId, direction: "IN", status: "RINGING", fromNumber: input.from, toNumber: input.to, contactId: contact?.id ?? null },
    include: { contact: true },
  });
  const [orders, conversation] = contact
    ? await Promise.all([
        prisma.order.findMany({ where: { workspaceId: input.workspaceId, contactId: contact.id, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 3, select: { id: true, number: true, status: true, totalPaisa: true, createdAt: true } }),
        prisma.conversation.findFirst({ where: { workspaceId: input.workspaceId, contactId: contact.id }, orderBy: { lastMessageAt: "desc" }, select: { id: true } }),
      ])
    : [[], null];
  emitToWorkspace(input.workspaceId, "call.incoming", { ...serializeCall(call), recentOrders: orders, conversationId: conversation?.id ?? null });
  return call;
}
