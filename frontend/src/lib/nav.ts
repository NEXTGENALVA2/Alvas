import type { IconName } from "@/components/ui/icon-names";

export interface NavItem {
  key: string;
  label: string;
  icon: IconName;
  /** Access module the page belongs to (backend services/permissions.ts). Pages without one are open to everyone. */
  module?: string;
}

export const NAV: { label: string; items: NavItem[] }[] = [
  {
    label: "Conversations",
    items: [
      { key: "messages", label: "Messages", icon: "i-inbox", module: "inbox" },
      { key: "comments", label: "Comments", icon: "i-comment", module: "comments" },
      { key: "inquiries", label: "Inquiries", icon: "i-mail", module: "inquiries" },
      { key: "calls", label: "Call center", icon: "i-phone", module: "calls" },
    ],
  },
  {
    label: "Sell",
    items: [
      { key: "orders", label: "Orders", icon: "i-box", module: "orders" },
      { key: "refunds", label: "Refunds and exchanges", icon: "i-swap", module: "orders" },
      { key: "pos", label: "Point of sale", icon: "i-register", module: "pos" },
      { key: "leads", label: "Leads", icon: "i-lead", module: "customers" },
      { key: "carts", label: "Abandoned carts", icon: "i-cart", module: "carts" },
      { key: "inventory", label: "Inventory", icon: "i-stack", module: "products" },
      { key: "outlets", label: "Outlets and stock", icon: "i-pin", module: "products" },
      { key: "reviews", label: "Reviews", icon: "i-star", module: "products" },
      { key: "website", label: "Website", icon: "i-globe", module: "website" },
    ],
  },
  {
    label: "Grow",
    items: [
      { key: "ads", label: "Ads manager", icon: "i-megaphone", module: "ads" },
      { key: "posts", label: "Posts", icon: "i-post", module: "posts" },
      { key: "automation", label: "Automation", icon: "i-flow", module: "automation" },
    ],
  },
  {
    label: "Understand",
    items: [
      { key: "dashboard", label: "Dashboard", icon: "i-grid" },
      { key: "reports", label: "Profit and loss", icon: "i-chart", module: "reports" },
      { key: "accounts", label: "Monthly books", icon: "i-book", module: "reports" },
    ],
  },
  {
    label: "Workspace",
    items: [
      { key: "channels", label: "Channels", icon: "i-plug", module: "channels" },
      { key: "users", label: "Users and permissions", icon: "i-shield", module: "users" },
      { key: "team", label: "Team and payroll", icon: "i-users", module: "team" },
      { key: "checkout", label: "Checkout and blocking", icon: "i-filter", module: "settings" },
      { key: "store", label: "Couriers and payments", icon: "i-store", module: "settings" },
      { key: "data", label: "Import and export", icon: "i-down", module: "data" },
      { key: "settings", label: "AI and brand voice", icon: "i-gear", module: "settings" },
    ],
  },
];

const ITEMS = NAV.flatMap((g) => g.items);
export const navItem = (key: string) => ITEMS.find((i) => i.key === key);
export const titleOf = (key: string) => navItem(key)?.label ?? "Dakghor";

type Can = (module: string) => boolean;
export const allowedNav = (can: Can) => NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.module || can(i.module)) })).filter((g) => g.items.length);
/** The first page this login may open. */
export const homePath = (can: Can) => `/${allowedNav(can)[0]?.items[0]?.key ?? "dashboard"}`;
