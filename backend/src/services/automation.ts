import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { emitToWorkspace } from "../lib/realtime.ts";
import { notify } from "../lib/notify.ts";
import { formatMoney } from "../lib/money.ts";
import { adapterFor } from "../channels/index.ts";
import { queueReply, systemNote } from "./inbox.ts";
import { upsertLead } from "./leads.ts";
import type { AutomationRule, Channel, Contact, Conversation, Message } from "../generated/prisma/client.ts";

/**
 * Automation: rules that run without the AI and cost no credits.
 * When something happens (a message, a comment, a new chat, a message outside business hours, an order changing status)
 * the enabled rules for that trigger are checked in order and their actions run.
 */

export const TRIGGERS = ["message", "comment", "new_conversation", "outside_hours", "order_status"] as const;
export type Trigger = (typeof TRIGGERS)[number];
export const ACTION_TYPES = ["reply", "comment_reply", "private_reply", "hide_comment", "tag", "handoff", "pause_ai", "notify", "lead"] as const;
export const ORDER_STATUSES = ["UNPROCESSED", "PENDING", "ON_HOLD", "CONFIRMED", "PACKING", "PICKUP_BOOKED", "IN_TRANSIT", "DELIVERED", "RETURNED", "CANCELLED"] as const;

export const ActionZ = z.object({ type: z.enum(ACTION_TYPES), text: z.string().max(1000).optional(), tag: z.string().max(40).optional() });
export type Action = z.infer<typeof ActionZ>;
export const ConfigZ = z
  .object({
    statuses: z.array(z.enum(ORDER_STATUSES)).optional(),
    days: z.array(z.number().int().min(0).max(6)).optional(),
    from: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    to: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    cooldownHours: z.number().min(0).max(720).optional(),
  })
  .default({});
export type RuleConfig = z.infer<typeof ConfigZ>;

/** Old rules (keywords + replyText/addTag/handoff) still work: their columns become actions. */
export function actionsOf(rule: Pick<AutomationRule, "actions" | "replyText" | "addTag" | "handoff">): Action[] {
  const list = Array.isArray(rule.actions) ? (rule.actions as Action[]) : [];
  if (list.length) return list;
  const legacy: Action[] = [];
  if (rule.addTag) legacy.push({ type: "tag", tag: rule.addTag });
  if (rule.handoff) legacy.push({ type: "handoff" });
  if (rule.replyText) legacy.push({ type: "reply", text: rule.replyText });
  return legacy;
}
const configOf = (rule: Pick<AutomationRule, "config">): RuleConfig => ((rule.config && typeof rule.config === "object" ? rule.config : {}) as RuleConfig);

/** Keyword test. No keywords means "every message / comment". */
export function keywordsMatch(rule: Pick<AutomationRule, "keywords" | "match">, text: string) {
  const words = rule.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (!words.length) return true;
  const t = text.toLowerCase().trim();
  if (rule.match === "exact") return words.includes(t);
  if (rule.match === "all") return words.every((w) => t.includes(w));
  return words.some((w) => t.includes(w));
}

/** Local time in the shop's timezone: weekday (0 = Sunday) and minutes since midnight. */
function localNow(tz: string, at = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { day, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}
const toMin = (hhmm = "00:00") => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** True when the shop is open by the rule's business hours (defaults: every day 10:00 to 22:00). */
export function isOpen(config: RuleConfig, tz: string, at = new Date()) {
  const { day, minutes } = localNow(tz, at);
  const days = config.days?.length ? config.days : [0, 1, 2, 3, 4, 5, 6];
  const from = toMin(config.from ?? "10:00");
  const to = toMin(config.to ?? "22:00");
  if (!days.includes(day)) return false;
  return from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to; // overnight hours
}

/** Fill {name}, {order}, {tracking}... in a reply. Unknown names are left as they are. */
export function render(text: string, vars: Record<string, string | number | null | undefined>) {
  return text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null || vars[k] === "" ? (k in vars ? "" : m) : String(vars[k])));
}
export const VARIABLES = [
  { key: "name", label: "Customer's name" },
  { key: "first_name", label: "First name" },
  { key: "shop", label: "Your shop's name" },
  { key: "order", label: "Order number (order triggers)" },
  { key: "total", label: "Order total" },
  { key: "due", label: "Amount still to pay" },
  { key: "courier", label: "Courier name" },
  { key: "tracking", label: "Tracking code" },
  { key: "status", label: "Order status, in words" },
];
const STATUS_WORDS: Record<string, string> = {
  UNPROCESSED: "received",
  PENDING: "received",
  ON_HOLD: "on hold",
  CONFIRMED: "confirmed",
  PACKING: "being packed",
  PICKUP_BOOKED: "packed and booked with the courier",
  IN_TRANSIT: "on the way",
  DELIVERED: "delivered",
  RETURNED: "returned",
  CANCELLED: "cancelled",
};

async function cooledDown(rule: AutomationRule, key: { conversationId?: string | null; orderId?: string | null; commentId?: string | null }, hours: number) {
  if (!hours) return true;
  const recent = await prisma.automationRun.findFirst({
    where: { ruleId: rule.id, ok: true, ...(key.conversationId ? { conversationId: key.conversationId } : {}), ...(key.orderId ? { orderId: key.orderId } : {}), createdAt: { gt: new Date(Date.now() - hours * 3600_000) } },
    select: { id: true },
  });
  return !recent;
}

async function logRun(rule: AutomationRule, run: { trigger: string; subject: string; conversationId?: string | null; orderId?: string | null; commentId?: string | null; ok?: boolean; detail?: string }) {
  const row = await prisma.automationRun.create({ data: { workspaceId: rule.workspaceId, ruleId: rule.id, trigger: run.trigger, subject: run.subject.slice(0, 120), conversationId: run.conversationId ?? null, orderId: run.orderId ?? null, commentId: run.commentId ?? null, ok: run.ok ?? true, detail: run.detail?.slice(0, 300) } });
  if (run.ok !== false) await prisma.automationRule.update({ where: { id: rule.id }, data: { runCount: { increment: 1 }, lastRunAt: new Date() } });
  emitToWorkspace(rule.workspaceId, "automation.ran", { ...row, ruleName: rule.name });
  return row;
}

const rulesFor = (workspaceId: string, triggers: Trigger[]) => prisma.automationRule.findMany({ where: { workspaceId, enabled: true, trigger: { in: triggers } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
const onChannel = (rule: AutomationRule, channelType: string) => !rule.channels.length || rule.channels.includes(channelType);

// ---------------------------------------------------------------- conversations

type ConvCtx = Conversation & { contact: Contact; channel: Channel };

async function runConversationActions(rule: AutomationRule, conv: ConvCtx, idem: string, vars: Record<string, string | number | null | undefined>) {
  const done: string[] = [];
  let stop = false;
  for (const a of actionsOf(rule)) {
    switch (a.type) {
      case "reply": {
        const text = render(a.text ?? "", vars).trim();
        if (!text) break;
        await queueReply({ workspaceId: conv.workspaceId, conversationId: conv.id, text, senderType: "AI", idempotencyKey: `${idem}-${done.length}`, meta: { automation: rule.id, rule: rule.name } });
        done.push("replied");
        stop = true;
        break;
      }
      case "tag":
        if (a.tag && !conv.tags.includes(a.tag)) {
          await prisma.conversation.update({ where: { id: conv.id }, data: { tags: { push: a.tag } } });
          conv.tags.push(a.tag);
        }
        done.push(`tagged ${a.tag}`);
        break;
      case "handoff":
      case "pause_ai": {
        const handoff = a.type === "handoff";
        await prisma.conversation.update({ where: { id: conv.id }, data: { aiActive: false, ...(handoff ? { awaitingHuman: true, handoffReason: a.text || `rule "${rule.name}"` } : {}) } });
        emitToWorkspace(conv.workspaceId, "conversation.updated", { id: conv.id, aiActive: false, ...(handoff ? { awaitingHuman: true } : {}) });
        if (handoff) {
          await systemNote(conv.workspaceId, conv.id, `Automation "${rule.name}" handed this chat to a person.`);
          await notify(conv.workspaceId, { type: "handoff", title: `${conv.contact.name} needs a person`, body: a.text || `Rule "${rule.name}"`, link: `/messages/${conv.id}` });
        }
        done.push(handoff ? "handed to a person" : "paused the AI");
        stop = true;
        break;
      }
      case "notify":
        await notify(conv.workspaceId, { type: "automation", title: render(a.text || `${rule.name}: ${conv.contact.name}`, vars), link: `/messages/${conv.id}` });
        done.push("notified the team");
        break;
      case "lead": {
        const { created } = await upsertLead({ workspaceId: conv.workspaceId, contactId: conv.contactId, conversationId: conv.id, channelType: conv.channel.type, source: `Automation: ${rule.name}`, note: a.text ? render(a.text, vars) : undefined });
        done.push(created ? "added a lead" : "updated the lead");
        break;
      }
      default:
        break; // comment-only actions do nothing in a chat
    }
  }
  return { done, stop: stop && rule.stopAi };
}

const contactVars = (contact: Contact, shop: string) => ({ name: contact.name, first_name: contact.name.split(/\s+/)[0], shop, phone: contact.phone });

/**
 * A customer message arrived. Runs welcome, away and keyword rules.
 * Returns stopAi: true when a rule answered or handed the chat over, so the AI does not also reply.
 */
export async function runMessageAutomation(input: { conversationId: string; message: Pick<Message, "id" | "text">; isNew: boolean }) {
  const conv = await prisma.conversation.findUnique({ where: { id: input.conversationId }, include: { contact: true, channel: true, workspace: { select: { name: true, timezone: true } } } });
  if (!conv) return { stopAi: false, fired: [] as string[] };
  const triggers: Trigger[] = ["message", "outside_hours", ...(input.isNew ? (["new_conversation"] as Trigger[]) : [])];
  const rules = (await rulesFor(conv.workspaceId, triggers)).filter((r) => onChannel(r, conv.channel.type));
  const text = input.message.text ?? "";
  const vars = contactVars(conv.contact, conv.workspace.name);
  let stopAi = false;
  const fired: string[] = [];
  let keywordDone = false;
  for (const rule of rules) {
    const cfg = configOf(rule);
    if (rule.trigger === "new_conversation" && !keywordsMatch({ ...rule, keywords: [] }, text)) continue;
    if (rule.trigger === "outside_hours") {
      if (isOpen(cfg, conv.workspace.timezone)) continue;
      if (!(await cooledDown(rule, { conversationId: conv.id }, cfg.cooldownHours ?? 12))) continue;
    }
    if (rule.trigger === "message") {
      if (keywordDone || !text || !keywordsMatch(rule, text)) continue;
      if (!(await cooledDown(rule, { conversationId: conv.id }, cfg.cooldownHours ?? 0))) continue;
      keywordDone = true; // first matching keyword rule wins, like before
    }
    try {
      const res = await runConversationActions(rule, conv, `auto-${rule.id}-${input.message.id}`, vars);
      stopAi ||= res.stop;
      fired.push(rule.name);
      await logRun(rule, { trigger: rule.trigger, subject: conv.contact.name, conversationId: conv.id, detail: res.done.join(", ") || "matched" });
    } catch (err: any) {
      await logRun(rule, { trigger: rule.trigger, subject: conv.contact.name, conversationId: conv.id, ok: false, detail: String(err?.message ?? err) });
    }
  }
  return { stopAi, fired };
}

// ---------------------------------------------------------------- comments

/** A new comment. The first matching comment rule replies, DMs or hides it; then the AI is skipped for it. */
export async function runCommentAutomation(commentId: string) {
  const c = await prisma.comment.findUnique({ where: { id: commentId }, include: { post: { include: { channel: true } }, workspace: { select: { name: true } } } });
  if (!c || c.state !== "NEW") return false;
  const rules = (await rulesFor(c.workspaceId, ["comment"])).filter((r) => onChannel(r, c.post.channel.type) && keywordsMatch(r, c.text));
  const rule = rules[0];
  if (!rule) return false;
  const vars = { name: c.authorName, first_name: c.authorName.split(/\s+/)[0], shop: c.workspace.name, post: c.post.title };
  const channel = c.post.channel;
  const adapter = adapterFor(channel);
  const done: string[] = [];
  const data: Record<string, unknown> = { category: `Rule: ${rule.name}`.slice(0, 60) };
  try {
    for (const a of actionsOf(rule)) {
      if (a.type === "comment_reply" || a.type === "reply") {
        const text = render(a.text ?? "", vars).trim();
        if (!text) continue;
        await adapter.replyToComment?.(channel, c.externalId, text);
        Object.assign(data, { state: "REPLIED", reply: text, repliedBy: "AI", repliedAt: new Date() });
        done.push("replied publicly");
      } else if (a.type === "private_reply") {
        const text = render(a.text ?? "", vars).trim();
        if (!text) continue;
        await adapter.privateReply?.(channel, c.externalId, text);
        if (!data.state) Object.assign(data, { state: "REPLIED", reply: `(message sent) ${text}`, repliedBy: "AI", repliedAt: new Date() });
        done.push("sent a private message");
      } else if (a.type === "hide_comment") {
        await adapter.hideComment?.(channel, c.externalId, true);
        data.state = "HIDDEN";
        done.push("hid the comment");
      } else if (a.type === "notify") {
        await notify(c.workspaceId, { type: "automation", title: render(a.text || `${rule.name}: comment from {name}`, vars), body: c.text.slice(0, 120), link: "/comments" });
        done.push("notified the team");
      } else if (a.type === "lead") {
        let contactId = c.contactId;
        if (!contactId) {
          contactId = (await prisma.contact.create({ data: { workspaceId: c.workspaceId, name: c.authorName, source: `Comment on ${c.post.title}` } })).id;
          data.contactId = contactId;
        }
        await upsertLead({ workspaceId: c.workspaceId, contactId, channelType: channel.type, source: `Comment on ${c.post.title}`, note: c.text.slice(0, 200) });
        done.push("added a lead");
      }
    }
    if (!data.state) data.state = "REVIEW";
    const updated = await prisma.comment.update({ where: { id: c.id }, data });
    emitToWorkspace(c.workspaceId, "comment.updated", updated);
    await logRun(rule, { trigger: "comment", subject: `${c.authorName}: ${c.text}`, commentId: c.id, detail: done.join(", ") || "matched" });
    return rule.stopAi;
  } catch (err: any) {
    await logRun(rule, { trigger: "comment", subject: `${c.authorName}: ${c.text}`, commentId: c.id, ok: false, detail: String(err?.message ?? err) });
    return false;
  }
}

// ---------------------------------------------------------------- orders

/** An order reached a status. Messages the customer in their chat ("your parcel is on the way, tracking ..."). */
export async function runOrderAutomation(workspaceId: string, orderId: string, status: string) {
  const rules = (await rulesFor(workspaceId, ["order_status"])).filter((r) => (configOf(r).statuses ?? []).includes(status as any));
  if (!rules.length) return;
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { contact: true, workspace: { select: { name: true, currency: true } } } });
  if (!order) return;
  const conv =
    (order.conversationId && (await prisma.conversation.findUnique({ where: { id: order.conversationId }, include: { contact: true, channel: true } }))) ||
    (await prisma.conversation.findFirst({ where: { workspaceId, contactId: order.contactId }, orderBy: { lastMessageAt: "desc" }, include: { contact: true, channel: true } }));
  const cur = order.workspace.currency;
  const vars = {
    ...contactVars(order.contact, order.workspace.name),
    name: order.customerName,
    first_name: order.customerName.split(/\s+/)[0],
    order: `#${order.number}`,
    total: formatMoney(order.totalPaisa, cur),
    due: formatMoney(Math.max(0, order.totalPaisa - order.paidPaisa), cur),
    courier: order.courierProvider ? order.courierProvider.replace(/^\w/, (x) => x.toUpperCase()) : "",
    tracking: order.trackingCode ?? "",
    status: STATUS_WORDS[status] ?? status.toLowerCase(),
  };
  for (const rule of rules) {
    const subject = `Order #${order.number}, ${order.customerName}`;
    try {
      if (!(await cooledDown(rule, { orderId }, 1))) continue; // the same status twice in an hour (webhook + sync) messages once
      const acts = actionsOf(rule);
      const needsChat = acts.some((a) => a.type === "reply" || a.type === "tag" || a.type === "handoff" || a.type === "pause_ai");
      if (needsChat && !conv && !acts.some((a) => a.type === "notify")) {
        await logRun(rule, { trigger: "order_status", subject, orderId, ok: false, detail: `No chat with this customer to message (order came from ${order.source.toLowerCase()})` });
        continue;
      }
      const done: string[] = [];
      if (conv) {
        const res = await runConversationActions(rule, conv, `auto-${rule.id}-${order.id}-${status}`, vars);
        done.push(...res.done);
      } else {
        for (const a of acts.filter((x) => x.type === "notify")) {
          await notify(workspaceId, { type: "automation", title: render(a.text || `${rule.name}: {order}`, vars), link: `/orders/${order.number}` });
          done.push("notified the team");
        }
      }
      await logRun(rule, { trigger: "order_status", subject, orderId, conversationId: conv?.id, detail: `${status.toLowerCase().replace("_", " ")}: ${done.join(", ") || "matched"}` });
    } catch (err: any) {
      await logRun(rule, { trigger: "order_status", subject, orderId, ok: false, detail: String(err?.message ?? err) });
    }
  }
}

/** Fire and forget: an automation problem must never fail the order change that caused it. */
export function afterOrderChange(workspaceId: string, orderId: string, status: string) {
  runOrderAutomation(workspaceId, orderId, status).catch((e) => console.warn("[automation] order rules failed", e?.message ?? e));
}

// ---------------------------------------------------------------- test bench

/** What would happen, without doing it. Used by the "Try it" box on the Automation screen. */
export async function dryRun(workspaceId: string, input: { trigger: Trigger; text?: string; channel?: string; status?: string; isNew?: boolean; at?: Date }) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { name: true, timezone: true, currency: true } });
  const triggers: Trigger[] = input.trigger === "message" ? ["message", "outside_hours", ...(input.isNew ? (["new_conversation"] as Trigger[]) : [])] : [input.trigger];
  const rules = (await rulesFor(workspaceId, triggers)).filter((r) => !input.channel || onChannel(r, input.channel));
  const vars = { name: "Nusrat Jahan", first_name: "Nusrat", shop: ws.name, order: "#1052", total: formatMoney(245000, ws.currency), due: formatMoney(245000, ws.currency), courier: "Steadfast", tracking: "SF123456", status: STATUS_WORDS[input.status ?? "IN_TRANSIT"] ?? "" };
  const text = input.text ?? "";
  const out: { ruleId: string; name: string; trigger: string; why: string; actions: Action[] }[] = [];
  let keywordDone = false;
  for (const r of rules) {
    const cfg = configOf(r);
    let why = "";
    if (r.trigger === "new_conversation") why = "first message from a new customer";
    else if (r.trigger === "outside_hours") {
      if (isOpen(cfg, ws.timezone, input.at)) continue;
      why = `outside business hours (${cfg.from ?? "10:00"} to ${cfg.to ?? "22:00"})`;
    } else if (r.trigger === "order_status") {
      if (!(cfg.statuses ?? []).includes(input.status as any)) continue;
      why = `order became ${STATUS_WORDS[input.status!] ?? input.status}`;
    } else {
      if (r.trigger === "message" && keywordDone) continue;
      if (!keywordsMatch(r, text)) continue;
      if (r.trigger === "message") keywordDone = true;
      why = r.keywords.length ? `matched “${r.keywords.find((k) => text.toLowerCase().includes(k.toLowerCase())) ?? r.keywords.join(", ")}”` : "runs on every one";
      if (r.trigger === "comment") {
        out.push({ ruleId: r.id, name: r.name, trigger: r.trigger, why, actions: actionsOf(r).map((a) => ({ ...a, text: a.text ? render(a.text, vars) : a.text })) });
        break; // first comment rule wins
      }
    }
    out.push({ ruleId: r.id, name: r.name, trigger: r.trigger, why, actions: actionsOf(r).map((a) => ({ ...a, text: a.text ? render(a.text, vars) : a.text })) });
  }
  const aiAnswers = input.trigger === "message" && !out.some((o) => rules.find((r) => r.id === o.ruleId)?.stopAi && o.actions.some((a) => ["reply", "handoff", "pause_ai"].includes(a.type)));
  return { fired: out, aiAnswers };
}

/** Ready-made rules for the template gallery. */
export const RULE_TEMPLATES: { key: string; name: string; description: string; rule: { name: string; trigger: Trigger; match?: string; keywords?: string[]; config?: RuleConfig; actions: Action[]; stopAi?: boolean } }[] = [
  {
    key: "welcome",
    name: "Welcome new customers",
    description: "Greets anyone who messages for the first time. The AI still answers their question.",
    rule: { name: "Welcome message", trigger: "new_conversation", stopAi: false, actions: [{ type: "reply", text: "Assalamu alaikum {first_name}! Welcome to {shop}. How can we help you today?" }] },
  },
  {
    key: "away",
    name: "Away message after hours",
    description: "Tells customers when you will be back if they write after closing time. Once every 12 hours per chat.",
    rule: { name: "Away message", trigger: "outside_hours", stopAi: false, config: { days: [0, 1, 2, 3, 4, 5, 6], from: "10:00", to: "22:00", cooldownHours: 12 }, actions: [{ type: "reply", text: "Thanks for your message! Our team is back at 10am. You can still order here, we will confirm in the morning." }] },
  },
  {
    key: "price",
    name: "Comment “price?” → send details by message",
    description: "Replies to price questions under your posts and sends the details privately, the usual way pages sell in Bangladesh.",
    rule: { name: "Price in inbox", trigger: "comment", keywords: ["price", "dam", "koto", "দাম", "কত", "pp"], actions: [{ type: "comment_reply", text: "Inbox checked {first_name} 💌" }, { type: "private_reply", text: "Hi {first_name}! Thanks for asking. Here are the price and details. Reply with your address to order, cash on delivery." }, { type: "lead" }] },
  },
  {
    key: "spam",
    name: "Hide spam and link comments",
    description: "Hides comments that push links or other pages.",
    rule: { name: "Hide spam", trigger: "comment", keywords: ["http", "www.", "join my", "earn money", "follow back"], actions: [{ type: "hide_comment" }] },
  },
  {
    key: "shipped",
    name: "Parcel on the way",
    description: "Messages the customer their tracking code when the courier picks the parcel up.",
    rule: { name: "Shipped with tracking", trigger: "order_status", config: { statuses: ["PICKUP_BOOKED"] }, actions: [{ type: "reply", text: "Good news {first_name}! Your order {order} is packed and booked with {courier}. Tracking: {tracking}. Please keep {due} ready." }] },
  },
  {
    key: "delivered",
    name: "Thank you after delivery",
    description: "Thanks the customer and asks for a review once the parcel is delivered.",
    rule: { name: "Delivered thank you", trigger: "order_status", config: { statuses: ["DELIVERED"] }, actions: [{ type: "reply", text: "Your order {order} was delivered. Thank you for shopping with {shop}, {first_name}! A short review on our page would mean a lot ❤️" }] },
  },
  {
    key: "human",
    name: "Hand complaints to a person",
    description: "Stops the AI and alerts the team when someone is angry or asks for a refund.",
    rule: { name: "Complaint to a person", trigger: "message", keywords: ["refund", "fake", "broken", "complain", "faltu", "taka ferot", "ভাঙা"], actions: [{ type: "tag", tag: "complaint" }, { type: "handoff", text: "Customer may be upset" }] },
  },
  {
    key: "track",
    name: "Where is my order?",
    description: "Answers “order kothay” with a friendly note and tags the chat for follow-up.",
    rule: { name: "Order status question", trigger: "message", keywords: ["kothay", "where is my order", "kobe pabo", "tracking", "কবে পাবো"], stopAi: false, actions: [{ type: "tag", tag: "tracking" }] },
  },
];

export const serializeRule = (r: AutomationRule) => ({
  id: r.id,
  name: r.name,
  trigger: r.trigger,
  match: r.match,
  keywords: r.keywords,
  channels: r.channels,
  config: configOf(r),
  actions: actionsOf(r),
  stopAi: r.stopAi,
  enabled: r.enabled,
  position: r.position,
  runCount: r.runCount,
  lastRunAt: r.lastRunAt,
  createdAt: r.createdAt,
});
