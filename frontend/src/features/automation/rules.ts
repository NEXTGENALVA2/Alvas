import type { IconName } from "@/components/ui/icon";
import { statusLabel } from "@/features/orders/status";

export type Trigger = "message" | "new_conversation" | "outside_hours" | "comment" | "order_status";
export type ActionType = "reply" | "comment_reply" | "private_reply" | "hide_comment" | "tag" | "handoff" | "pause_ai" | "lead" | "notify";
export interface RuleAction {
  type: ActionType;
  text?: string;
  tag?: string;
}
export interface RuleConfig {
  statuses?: string[];
  days?: number[];
  from?: string;
  to?: string;
  cooldownHours?: number;
}
export interface Rule {
  id: string;
  name: string;
  trigger: Trigger;
  match: "any" | "all" | "exact";
  keywords: string[];
  channels: string[];
  config: RuleConfig;
  actions: RuleAction[];
  stopAi: boolean;
  enabled: boolean;
  runCount: number;
  lastRunAt: string | null;
}
export interface RuleRun {
  id: string;
  ruleId: string;
  ruleName: string;
  subject: string;
  conversationId: string | null;
  ok: boolean;
  detail: string | null;
  at: string;
}
export interface AutomationMeta {
  statuses: string[];
  variables: { key: string; label: string }[];
  templates: { key: string; name: string; description: string; rule: { trigger: Trigger } }[];
  timezone: string;
  runs7d: number;
  failed7d: number;
}

export const GROUPS = ["Messages", "Comments", "Orders"] as const;
export type Group = (typeof GROUPS)[number];
export const TRIGGERS: Record<Trigger, { label: string; short: string; help: string; group: Group; icon: IconName }> = {
  message: { label: "A message arrives", short: "Message", help: "Checks every customer message for words you choose.", group: "Messages", icon: "i-inbox" },
  new_conversation: { label: "A new customer writes", short: "New customer", help: "Runs once, on someone's very first message.", group: "Messages", icon: "i-users" },
  outside_hours: { label: "A message comes after hours", short: "After hours", help: "Runs when the shop is closed, once every few hours per chat at most.", group: "Messages", icon: "i-clock" },
  comment: { label: "Someone comments on a post", short: "Comment", help: "Checks the comments under your posts.", group: "Comments", icon: "i-comment" },
  order_status: { label: "An order changes status", short: "Order", help: "Messages the customer in their chat when the order moves.", group: "Orders", icon: "i-box" },
};
export const TRIGGER_KEYS = Object.keys(TRIGGERS) as Trigger[];
export const FIRST_TRIGGER: Record<Group, Trigger> = { Messages: "message", Comments: "comment", Orders: "order_status" };

const CHAT: Trigger[] = ["message", "new_conversation", "outside_hours"];
/** What a rule can do. `text` actions carry a message, `note` ones an optional remark for the team. */
export const ACTIONS: Record<ActionType, { label: string; field?: "text" | "note" | "tag"; on: Trigger[] }> = {
  reply: { label: "Send a message", field: "text", on: [...CHAT, "order_status"] },
  comment_reply: { label: "Reply under the comment", field: "text", on: ["comment"] },
  private_reply: { label: "Send them a private message", field: "text", on: ["comment"] },
  hide_comment: { label: "Hide the comment", on: ["comment"] },
  tag: { label: "Add a tag to the chat", field: "tag", on: [...CHAT, "order_status"] },
  handoff: { label: "Hand to a person (the AI stops)", field: "note", on: [...CHAT, "order_status"] },
  pause_ai: { label: "Pause the AI in this chat", on: CHAT },
  lead: { label: "Add to Leads", on: ["message", "new_conversation", "comment"] },
  notify: { label: "Notify the team", field: "note", on: [...CHAT, "comment", "order_status"] },
};
export const actionsFor = (trigger: Trigger) => (Object.keys(ACTIONS) as ActionType[]).filter((a) => ACTIONS[a].on.includes(trigger));
export const hasKeywords = (t: Trigger) => t === "message" || t === "comment";
/** Placeholders that only make sense when there is an order. */
const ORDER_VARIABLES = new Set(["order", "total", "due", "courier", "tracking", "status"]);
export const variablesFor = (meta: AutomationMeta, t: Trigger) => meta.variables.filter((v) => t === "order_status" || !ORDER_VARIABLES.has(v.key));

export type RuleDraft = Omit<Rule, "id" | "runCount" | "lastRunAt">;
export function emptyRule(trigger: Trigger): RuleDraft {
  return {
    name: "",
    trigger,
    match: "any",
    keywords: [],
    channels: [],
    config: trigger === "order_status" ? { statuses: ["PICKUP_BOOKED"] } : trigger === "outside_hours" ? { days: [0, 1, 2, 3, 4, 5, 6], from: "10:00", to: "22:00", cooldownHours: 12 } : {},
    actions: [{ type: trigger === "comment" ? "comment_reply" : "reply", text: "" }],
    stopAi: trigger !== "new_conversation" && trigger !== "outside_hours",
    enabled: true,
  };
}
/** Another trigger keeps the words and the actions that still fit. */
export function withTrigger(r: RuleDraft, trigger: Trigger): RuleDraft {
  const fresh = emptyRule(trigger);
  const actions = r.actions.filter((a) => ACTIONS[a.type].on.includes(trigger));
  return { ...r, trigger, config: fresh.config, stopAi: fresh.stopAi, channels: [], actions: actions.length ? actions : fresh.actions };
}
export const bodyOf = (r: RuleDraft) => ({
  name: r.name.trim(),
  trigger: r.trigger,
  match: r.match,
  keywords: hasKeywords(r.trigger) ? r.keywords : [],
  channels: r.channels,
  config: r.config,
  stopAi: r.stopAi,
  enabled: r.enabled,
  actions: r.actions.map(({ type, text, tag }) => {
    const field = ACTIONS[type].field;
    return { type, ...(field === "tag" ? { tag: tag?.trim() } : field && text?.trim() ? { text: text.trim() } : {}) };
  }),
});

/** The rule in one sentence. */
export function sentence(r: RuleDraft) {
  const c = r.config;
  const what = r.trigger === "comment" ? "comment" : "message";
  const words = r.keywords.slice(0, 4).map((k) => `"${k}"`).join(", ") + (r.keywords.length > 4 ? " and more" : "");
  const when =
    r.trigger === "order_status"
      ? `an order becomes ${(c.statuses ?? []).map((s) => statusLabel(s).toLowerCase()).join(" or ") || "…"}`
      : r.trigger === "outside_hours"
        ? `a message comes outside ${c.from ?? "10:00"} to ${c.to ?? "22:00"}`
        : r.trigger === "new_conversation"
          ? "a new customer writes for the first time"
          : r.keywords.length
            ? `a ${what} ${r.match === "exact" ? "is exactly" : r.match === "all" ? "has all of" : "mentions"} ${words}`
            : `any ${what} arrives`;
  const then = r.actions.map((a) => (ACTIONS[a.type]?.label ?? a.type).replace(" (the AI stops)", "").toLowerCase()).join(", ");
  return `When ${when}: ${then}.`;
}
