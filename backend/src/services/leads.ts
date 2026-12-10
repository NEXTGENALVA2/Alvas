import { prisma } from "../lib/prisma.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import type { ChannelType } from "../generated/prisma/enums.ts";

/** Adds a lead unless this contact already has an open one; then it updates the note. */
export async function upsertLead(input: {
  workspaceId: string;
  contactId: string;
  conversationId?: string | null;
  channelType?: ChannelType | null;
  source?: string | null;
  note?: string | null;
  ownerId?: string | null;
}) {
  const open = await prisma.lead.findFirst({
    where: { workspaceId: input.workspaceId, contactId: input.contactId, stage: { in: ["NEW", "CONTACTED", "QUALIFIED"] } },
  });
  const lead = open
    ? await prisma.lead.update({ where: { id: open.id }, data: { note: input.note ?? open.note } })
    : await prisma.lead.create({
        data: {
          workspaceId: input.workspaceId,
          contactId: input.contactId,
          conversationId: input.conversationId,
          channelType: input.channelType ?? undefined,
          source: input.source,
          note: input.note,
          ownerId: input.ownerId ?? null,
        },
      });
  if (input.conversationId) {
    await prisma.conversation.updateMany({ where: { id: input.conversationId, label: "CUSTOMER" }, data: { label: "LEAD" } });
  }
  emitToWorkspace(input.workspaceId, "lead.updated", lead);
  return { lead, created: !open };
}
