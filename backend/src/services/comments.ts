import { prisma } from "../lib/prisma.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { enqueue } from "../lib/queue.ts";
import { notFound, badRequest } from "../lib/errors.ts";
import { detectLang } from "../lib/lang.ts";
import { adapterFor } from "../channels/index.ts";
import type { InboundComment } from "../channels/types.ts";
import type { CommentDecision } from "../ai/types.ts";
import { upsertLead } from "./leads.ts";
import { runCommentAutomation } from "./automation.ts";
import { classifyComment, filterSettings, type FilterResult, type FilterSettings } from "./commentFilter.ts";
import { phoneKey } from "./orderLinks.ts";

export async function ingestComment(ev: InboundComment) {
  const channel = await prisma.channel.findUnique({ where: { type_externalId: { type: ev.channelType, externalId: ev.channelExternalId } } });
  if (!channel || channel.status === "DISCONNECTED") return null;
  const post = await prisma.post.upsert({
    where: { channelId_externalId: { channelId: channel.id, externalId: ev.post.externalId } },
    create: { workspaceId: channel.workspaceId, channelId: channel.id, externalId: ev.post.externalId, title: ev.post.title ?? "Post" },
    update: {},
  });
  const existing = await prisma.comment.findUnique({ where: { postId_externalId: { postId: post.id, externalId: ev.comment.externalId } } });
  if (existing) return existing;

  const identity = await prisma.contactIdentity.findUnique({ where: { channelType_externalUserId: { channelType: ev.channelType, externalUserId: ev.comment.authorId } } });
  const comment = await prisma.comment.create({
    data: {
      workspaceId: channel.workspaceId,
      postId: post.id,
      contactId: identity?.contactId,
      externalId: ev.comment.externalId,
      parentId: ev.comment.parentId,
      authorName: ev.comment.authorName,
      text: ev.comment.text,
      lang: detectLang(ev.comment.text),
      createdAt: new Date(ev.timestamp),
    },
  });
  emitToWorkspace(channel.workspaceId, "comment.created", comment);
  // 1. The filter hides what must not stay public, sends complaints to a person, and labels the rest.
  const cfg = await filterSettings(channel.workspaceId);
  const verdict = classifyComment(comment.text, cfg);
  const stopped = await applyFilter(comment.id, verdict, cfg).catch((e) => {
    console.warn("[comments] filter failed", e?.message ?? e);
    return false;
  });
  if (stopped) return comment;
  // 2. A matching comment rule (price → DM) answers next; 3. the AI only sees what no rule handled.
  const handled = await runCommentAutomation(comment.id).catch((e) => {
    console.warn("[automation] comment rules failed", e?.message ?? e);
    return false;
  });
  if (!handled) await enqueue("comments", { commentId: comment.id });
  return comment;
}

/**
 * Act on the filter's verdict. A phone number becomes a lead (and gets a private message if the comment is hidden).
 * Returns true when the comment is dealt with and rules and the AI should not see it.
 */
export async function applyFilter(commentId: string, f: FilterResult, cfg: FilterSettings) {
  const c = await commentWithChannel(commentId);
  if (!c) return true;
  const channel = c.post.channel;
  const adapter = adapterFor(channel);
  const data: Record<string, unknown> = { category: f.category, filterReason: f.reason };
  if (f.action === "hide") {
    await adapter.hideComment?.(channel, c.externalId, true);
    data.state = "HIDDEN";
  } else if (f.action === "review") data.state = "REVIEW";
  else if (f.action === "skip") Object.assign(data, { state: "REPLIED", repliedBy: "SYSTEM", repliedAt: new Date() });

  if (f.phone && cfg.phoneToLead) {
    let contactId = c.contactId;
    const key = phoneKey(f.phone);
    if (!contactId && key) contactId = (await prisma.contact.findFirst({ where: { workspaceId: c.workspaceId, deletedAt: null, phone: { endsWith: key } } }))?.id ?? null;
    if (!contactId) contactId = (await prisma.contact.create({ data: { workspaceId: c.workspaceId, name: c.authorName, phone: f.phone, source: `Comment on ${c.post.title}` } })).id;
    else await prisma.contact.updateMany({ where: { id: contactId, phone: null }, data: { phone: f.phone } });
    data.contactId = contactId;
    await upsertLead({ workspaceId: c.workspaceId, contactId, channelType: channel.type, source: `Comment on ${c.post.title}`, note: c.text.slice(0, 200) });
    if (f.action === "hide" && cfg.phoneDm.trim()) {
      const first = c.authorName.split(/\s+/)[0];
      await adapter.privateReply?.(channel, c.externalId, cfg.phoneDm.replaceAll("{name}", first)).catch((e) => console.warn("[comments] private reply failed", e.message));
    }
  }
  const updated = await prisma.comment.update({ where: { id: c.id }, data });
  emitToWorkspace(c.workspaceId, "comment.updated", updated);
  return f.action !== "pass";
}

/** Run the filter again over recent comments that are still waiting, after the settings change. */
export async function refilterRecent(workspaceId: string) {
  const cfg = await filterSettings(workspaceId);
  const rows = await prisma.comment.findMany({ where: { workspaceId, state: { in: ["NEW", "REVIEW"] }, createdAt: { gte: new Date(Date.now() - 14 * 86400_000) } }, select: { id: true, text: true }, take: 500 });
  let hidden = 0;
  for (const r of rows) {
    const f = classifyComment(r.text, cfg);
    if (f.action === "hide" || f.action === "skip") {
      await applyFilter(r.id, f, cfg);
      if (f.action === "hide") hidden++;
    }
  }
  return { checked: rows.length, hidden };
}

const commentWithChannel = (id: string, workspaceId?: string) =>
  prisma.comment.findFirst({ where: { id, ...(workspaceId ? { workspaceId } : {}) }, include: { post: { include: { channel: true } } } });

export async function handleCommentDecision(commentId: string, d: CommentDecision, autoHide: boolean) {
  const c = await commentWithChannel(commentId);
  if (!c) return;
  const channel = c.post.channel;
  const adapter = adapterFor(channel);
  let data: Record<string, unknown> = { category: d.category, confidence: d.confidence, lang: d.language };

  if (d.action === "hide" && autoHide && d.confidence >= 0.8) {
    await adapter.hideComment?.(channel, c.externalId, true);
    data.state = "HIDDEN";
  } else if (d.action === "reply" && d.publicReply.trim()) {
    await adapter.replyToComment?.(channel, c.externalId, d.publicReply.trim());
    if (d.sendDm && d.dmText.trim()) await adapter.privateReply?.(channel, c.externalId, d.dmText.trim()).catch((e) => console.warn("[comments] private reply failed", e.message));
    data = { ...data, state: "REPLIED", reply: d.publicReply.trim(), repliedBy: "AI", repliedAt: new Date() };
  } else {
    data.state = "REVIEW";
  }
  const updated = await prisma.comment.update({ where: { id: c.id }, data });
  emitToWorkspace(c.workspaceId, "comment.updated", updated);
  return updated;
}

/** Actions from the Comments screen. */
export async function commentAction(workspaceId: string, id: string, action: "reply" | "hide" | "unhide" | "delete" | "ai" | "lead", text?: string) {
  const c = await commentWithChannel(id, workspaceId);
  if (!c) throw notFound("Comment");
  const channel = c.post.channel;
  const adapter = adapterFor(channel);
  let updated;
  switch (action) {
    case "reply":
      if (!text?.trim()) throw badRequest("Write a reply first");
      await adapter.replyToComment?.(channel, c.externalId, text.trim());
      updated = await prisma.comment.update({ where: { id }, data: { state: "REPLIED", reply: text.trim(), repliedBy: "HUMAN", repliedAt: new Date() } });
      break;
    case "hide":
      await adapter.hideComment?.(channel, c.externalId, true);
      updated = await prisma.comment.update({ where: { id }, data: { state: "HIDDEN" } });
      break;
    case "unhide":
      await adapter.hideComment?.(channel, c.externalId, false);
      updated = await prisma.comment.update({ where: { id }, data: { state: c.reply ? "REPLIED" : "REVIEW", filterReason: null } });
      break;
    case "delete":
      await adapter.deleteComment?.(channel, c.externalId);
      updated = await prisma.comment.update({ where: { id }, data: { state: "DELETED" } });
      break;
    case "ai":
      await prisma.comment.update({ where: { id }, data: { state: "NEW" } });
      await enqueue("comments", { commentId: id });
      return { queued: true };
    case "lead": {
      let contactId = c.contactId;
      if (!contactId) {
        const contact = await prisma.contact.create({ data: { workspaceId, name: c.authorName, source: `Comment on ${c.post.title}` } });
        contactId = contact.id;
        await prisma.comment.update({ where: { id }, data: { contactId } });
      }
      const { lead } = await upsertLead({ workspaceId, contactId, channelType: channel.type, source: `Comment on ${c.post.title}`, note: c.text.slice(0, 200) });
      return { lead };
    }
  }
  emitToWorkspace(workspaceId, "comment.updated", updated);
  return updated;
}
