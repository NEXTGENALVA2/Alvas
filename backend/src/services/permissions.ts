/**
 * Who can see and change what.
 *
 * Every business area is a module. A team member gets one of three levels on each module:
 *   none  the area is hidden and its API refuses them
 *   view  they can open and read it
 *   edit  they can also create, change and act (send, book, publish...)
 * plus a few flags that cut across modules (export data, delete things, see cost and profit, only their own chats).
 *
 * The owner always has full access. Other members either use their role's default access or a custom set
 * the owner picked, usually starting from a preset such as "Customer care" or "Content poster".
 * The API checks every request in plugins/auth.ts; the frontend hides what a member cannot open.
 */
import type { Role } from "../generated/prisma/enums.ts";

export type Level = "none" | "view" | "edit";
export type FlagKey = "export" | "delete" | "seeProfit" | "onlyAssignedChats";

export interface ModuleDef {
  key: string;
  label: string;
  group: string;
  help: string;
  /** API paths (after /api/v1) that belong to this module. The longest matching prefix wins. */
  paths: string[];
  /** Frontend screens (route names) it covers. */
  screens: string[];
}

export const MODULES: ModuleDef[] = [
  { key: "inbox", label: "Inbox", group: "Customers", help: "Read and reply to chats, transcribe voice messages, tag chats", paths: ["/conversations", "/messages", "/tags"], screens: ["inbox"] },
  { key: "comments", label: "Comments", group: "Customers", help: "Reply to, hide and review comments on posts", paths: ["/comments"], screens: ["comments"] },
  { key: "customers", label: "Customers and leads", group: "Customers", help: "Customer list, notes, leads, block and allow lists", paths: ["/contacts", "/leads", "/lists"], screens: ["leads", "customers", "lists"] },
  { key: "inquiries", label: "Inquiries", group: "Customers", help: "Requests and quotes from customers and companies", paths: ["/inquiries"], screens: ["inquiries"] },
  { key: "calls", label: "Calls", group: "Customers", help: "Phone calls, call log and automatic confirmation calls", paths: ["/calls"], screens: ["calls"] },

  { key: "orders", label: "Orders", group: "Sales", help: "Create orders, change status, book couriers, exchanges and refunds", paths: ["/orders", "/delivery-charge", "/exchanges", "/refunds"], screens: ["orders", "refunds"] },
  { key: "carts", label: "Abandoned carts", group: "Sales", help: "Website carts left before checkout, and recovery messages", paths: ["/carts"], screens: ["carts"] },
  { key: "pos", label: "Shop counter (POS)", group: "Sales", help: "Sell at the counter, open and close the cash register", paths: ["/pos"], screens: ["pos"] },
  { key: "products", label: "Products and stock", group: "Sales", help: "Products, prices, cost, stock at each outlet, reviews", paths: ["/products", "/locations", "/stock", "/reviews"], screens: ["inventory", "outlets", "reviews"] },

  { key: "posts", label: "Posts", group: "Marketing", help: "Write, schedule and publish posts to every channel", paths: ["/posts"], screens: ["posts"] },
  { key: "automation", label: "Automation", group: "Marketing", help: "Auto-reply rules and their activity", paths: ["/automation"], screens: ["automation"] },
  { key: "website", label: "Website builder", group: "Marketing", help: "Edit and publish the website, import designs", paths: ["/sites"], screens: ["website"] },
  { key: "ads", label: "Ads manager", group: "Marketing", help: "Ad spend and results from Meta, TikTok and Google", paths: ["/ads"], screens: ["ads"] },

  { key: "reports", label: "Profit and reports", group: "Money", help: "Profit and loss, ads against sales, running costs, monthly accounts", paths: ["/reports", "/expenses", "/costs", "/accounts"], screens: ["reports", "accounts"] },
  { key: "team", label: "Employees and payroll", group: "Money", help: "Employees, salaries, advances and payslips", paths: ["/team"], screens: ["team"] },

  { key: "channels", label: "Channels", group: "Settings", help: "Connect pages, accounts and the website chat", paths: ["/channels"], screens: ["channels"] },
  { key: "settings", label: "Business settings", group: "Settings", help: "AI, couriers, payment gateways, delivery zones, checkout and print settings", paths: ["/couriers", "/integrations", "/delivery-zones", "/ai", "/settings"], screens: ["settings", "store", "ai", "checkout"] },
  { key: "data", label: "Import and export", group: "Settings", help: "Import orders and products, download all data", paths: ["/export", "/import"], screens: ["data"] },
  { key: "users", label: "Users and permissions", group: "Settings", help: "Add team logins and set what each one can do", paths: ["/users", "/workspace/members", "/workspace/invites"], screens: ["users"] },
];

export const FLAGS: { key: FlagKey; label: string; help: string }[] = [
  { key: "seeProfit", label: "See cost and profit", help: "Cost prices, margins and profit on orders and products" },
  { key: "export", label: "Download data", help: "Export customers, orders and products as files" },
  { key: "delete", label: "Delete things", help: "Delete orders, products, customers and posts" },
  { key: "onlyAssignedChats", label: "Only chats assigned to them", help: "Hide chats handled by other people" },
];

export interface Permissions {
  modules: Record<string, Level>;
  flags: Record<FlagKey, boolean>;
}

const all = (level: Level, except: Record<string, Level> = {}): Record<string, Level> => Object.fromEntries(MODULES.map((m) => [m.key, except[m.key] ?? level]));
const flags = (f: Partial<Record<FlagKey, boolean>> = {}): Record<FlagKey, boolean> => ({ export: false, delete: false, seeProfit: false, onlyAssignedChats: false, ...f });

/** Ready-made access sets for common jobs. The owner picks one and can change any box after. */
export const PRESETS: { key: string; label: string; help: string; role: Role; permissions: Permissions }[] = [
  {
    key: "full", label: "Full access", role: "ADMIN", help: "Everything except changing the owner",
    permissions: { modules: all("edit"), flags: flags({ export: true, delete: true, seeProfit: true }) },
  },
  {
    key: "manager", label: "Manager", role: "ADMIN", help: "Runs the shop day to day; can't manage users or payroll",
    permissions: { modules: all("edit", { users: "none", team: "view", data: "view" }), flags: flags({ export: true, seeProfit: true }) },
  },
  {
    key: "care", label: "Customer care", role: "AGENT", help: "Chats, comments, orders and calls; sees products but not costs",
    permissions: { modules: all("none", { inbox: "edit", comments: "edit", customers: "edit", inquiries: "edit", calls: "edit", orders: "edit", carts: "edit", products: "view", posts: "view" }), flags: flags() },
  },
  {
    key: "content", label: "Content poster", role: "AGENT", help: "Writes and schedules posts, answers comments; no orders or money",
    permissions: { modules: all("none", { posts: "edit", comments: "edit", automation: "view", website: "edit", products: "view", channels: "view" }), flags: flags() },
  },
  {
    key: "sales", label: "Sales counter", role: "AGENT", help: "Sells at the shop counter and looks up stock",
    permissions: { modules: all("none", { pos: "edit", products: "view", orders: "view", customers: "view" }), flags: flags() },
  },
  {
    key: "warehouse", label: "Packing and stock", role: "AGENT", help: "Packs orders, books couriers, updates stock at outlets",
    permissions: { modules: all("none", { orders: "edit", products: "edit", pos: "view" }), flags: flags() },
  },
  {
    key: "accounts", label: "Accountant", role: "AGENT", help: "Profit and loss, costs, payroll and refunds; read-only elsewhere",
    permissions: { modules: all("view", { reports: "edit", team: "edit", inbox: "none", comments: "none", users: "none", channels: "none", settings: "none" }), flags: flags({ export: true, seeProfit: true }) },
  },
  {
    key: "viewer", label: "View only", role: "VIEWER", help: "Can look at posts, orders and products but change nothing",
    permissions: { modules: all("view", { users: "none", team: "none", reports: "none", data: "none", settings: "none" }), flags: flags() },
  },
];

/** Access a member has when the owner did not set custom permissions: follows the old role ranks. */
export function roleDefault(role: Role): Permissions {
  if (role === "OWNER") return { modules: all("edit"), flags: flags({ export: true, delete: true, seeProfit: true }) };
  if (role === "ADMIN") return { modules: all("edit", { users: "edit" }), flags: flags({ export: true, delete: true, seeProfit: true }) };
  // Agents could always delete what their role allowed (leads, chat links); the role rank still guards admin-only deletes.
  if (role === "AGENT") return { modules: all("view", { inbox: "edit", comments: "edit", customers: "edit", inquiries: "edit", calls: "edit", orders: "edit", carts: "edit", pos: "edit", posts: "edit", reports: "none", team: "none", users: "none", data: "none" }), flags: flags({ delete: true }) };
  return { modules: all("view", { reports: "none", team: "none", users: "none", data: "none" }), flags: flags() };
}

/** Clean up whatever the client sent: unknown modules and bad levels are dropped. */
export function normalize(input: unknown, role: Role): Permissions {
  const base = roleDefault(role);
  const raw = (input && typeof input === "object" ? input : {}) as { modules?: Record<string, unknown>; flags?: Record<string, unknown> };
  const modules = { ...base.modules };
  for (const m of MODULES) {
    const v = raw.modules?.[m.key];
    if (v === "none" || v === "view" || v === "edit") modules[m.key] = v;
  }
  const f = { ...base.flags };
  for (const k of FLAGS) if (typeof raw.flags?.[k.key] === "boolean") f[k.key] = raw.flags[k.key] as boolean;
  return { modules, flags: f };
}

export function effective(role: Role, custom: unknown): Permissions {
  if (role === "OWNER") return roleDefault("OWNER");
  return custom ? normalize(custom, role) : roleDefault(role);
}

const SORTED = MODULES.flatMap((m) => m.paths.map((p) => ({ p, key: m.key }))).sort((a, b) => b.p.length - a.p.length);

/** Which module an API path belongs to, or null for paths every member may use (sign-in, dashboard, notifications). */
export function moduleForPath(path: string): string | null {
  const clean = path.replace(/^\/api\/v1/, "").split("?")[0];
  for (const { p, key } of SORTED) if (clean === p || clean.startsWith(p + "/") || clean.startsWith(p + ".")) return key;
  return null;
}

/**
 * Lists other screens read from: the product picker in the chat order form, delivery charges, channel names.
 * Any member may read these, so a customer care login can still make an order from a chat without seeing the Products page.
 */
const SHARED_READS = [/^\/products$/, /^\/delivery-zones$/, /^\/delivery-charge$/, /^\/channels$/, /^\/channels\/platforms$/, /^\/tags$/, /^\/locations$/, /^\/ai\/settings$/, /^\/ai\/knowledge$/, /^\/couriers$/, /^\/couriers\/providers$/, /^\/settings$/, /^\/workspace\/members$/, /^\/users\/me$/, /^\/users\/permissions\/meta$/];

export interface AccessCheck {
  ok: boolean;
  reason?: string;
}

const LABEL = Object.fromEntries(MODULES.map((m) => [m.key, m.label]));

/** Decide one request. `method` is the HTTP verb; reads need "view", everything else "edit". */
export function check(perms: Permissions, method: string, path: string): AccessCheck {
  const clean = path.replace(/^\/api\/v1/, "").split("?")[0];
  const read = method === "GET" || method === "HEAD";
  const mod = moduleForPath(clean);
  if (read && SHARED_READS.some((r) => r.test(clean))) return { ok: true };
  if (/\.csv$|^\/export(\/|$)/.test(clean) && !perms.flags.export) return { ok: false, reason: "You don't have permission to download data" };
  // Deleting a whole record (DELETE /orders/:id); removing a part of one (a chat link, a draft) only needs edit.
  if (method === "DELETE" && clean.split("/").length === 3 && !perms.flags.delete) return { ok: false, reason: "You don't have permission to delete" };
  if ((/^\/reports\/(profit|ads)/.test(clean) || /^\/accounts/.test(clean)) && !perms.flags.seeProfit) return { ok: false, reason: "You don't have permission to see profit" };
  if (!mod) return { ok: true };
  const level = perms.modules[mod] ?? "none";
  if (level === "none") return { ok: false, reason: `You don't have access to ${LABEL[mod]}` };
  if (!read && level !== "edit") return { ok: false, reason: `You can only view ${LABEL[mod]}` };
  return { ok: true };
}

/** What the frontend needs to draw the permission editor. */
export function meta() {
  return { modules: MODULES.map(({ key, label, group, help, screens }) => ({ key, label, group, help, screens })), flags: FLAGS, presets: PRESETS };
}

const COST_KEYS = new Set(["costPaisa", "costBreakdown", "unitCostPaisa", "cogsPaisa", "profitPaisa", "marginPct", "worthPaisa"]);
/** A copy of an answer without cost prices and profit, for people who may not see them. */
export function withoutCosts(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutCosts);
  if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => !COST_KEYS.has(k)).map(([k, v]) => [k, withoutCosts(v)]));
}
