import { Icon, type IconName } from "@/components/ui/icon";
import { cn } from "@/lib/cn";
import type { Exchange, OrderStatus, Refund, Via } from "@/lib/types";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  UNPROCESSED: "Unprocessed",
  PENDING: "Pending",
  ON_HOLD: "On hold",
  CONFIRMED: "Confirmed",
  PACKING: "Packing",
  PICKUP_BOOKED: "In courier",
  IN_TRANSIT: "Shipped",
  DELIVERED: "Delivered",
  RETURNED: "Returned",
  CANCELLED: "Cancelled",
};
export const STATUSES = Object.keys(STATUS_LABEL) as OrderStatus[];
export const STATUS_OPTIONS = Object.entries(STATUS_LABEL);
export const statusLabel = (s: string) => STATUS_LABEL[s as OrderStatus] ?? s;

export const isOver = (s: OrderStatus) => s === "DELIVERED" || s === "RETURNED" || s === "CANCELLED";
/** These put the items back into stock. */
export const isUndone = (s: OrderStatus) => s === "RETURNED" || s === "CANCELLED";

/** The usual next step, offered as the main button on an order. */
export const NEXT_STEP: Partial<Record<OrderStatus, readonly [OrderStatus, string]>> = {
  UNPROCESSED: ["PENDING", "Mark checked"],
  PENDING: ["CONFIRMED", "Confirm"],
  ON_HOLD: ["CONFIRMED", "Release and confirm"],
  CONFIRMED: ["PACKING", "Start packing"],
  PACKING: ["PICKUP_BOOKED", "Handed to courier"],
  PICKUP_BOOKED: ["IN_TRANSIT", "Mark shipped"],
  IN_TRANSIT: ["DELIVERED", "Mark delivered"],
};

const statusTones: Record<OrderStatus, string> = {
  UNPROCESSED: "bg-[oklch(93%_0.03_260)] text-[oklch(42%_0.1_260)]",
  PENDING: "bg-[oklch(94%_0.05_85)] text-[oklch(45%_0.1_70)]",
  ON_HOLD: "bg-[oklch(93%_0.05_60)] text-[oklch(45%_0.12_50)]",
  CONFIRMED: "bg-[oklch(93%_0.04_200)] text-[oklch(42%_0.09_215)]",
  PACKING: "bg-[oklch(93%_0.04_300)] text-[oklch(43%_0.12_300)]",
  PICKUP_BOOKED: "bg-[oklch(93%_0.035_235)] text-[oklch(42%_0.1_240)]",
  IN_TRANSIT: "bg-[oklch(93%_0.035_235)] text-[oklch(42%_0.1_240)]",
  DELIVERED: "bg-success/14 text-success",
  RETURNED: "bg-error/12 text-error",
  CANCELLED: "bg-paper-3 text-muted line-through",
};
export function StatusChip({ status }: { status: OrderStatus }) {
  return <span className={cn("inline-flex min-h-5.5 items-center rounded-full px-2 text-xs font-medium whitespace-nowrap", statusTones[status] ?? "bg-paper-2 text-ink-2")}>{statusLabel(status)}</span>;
}

/* ---------- where the order came from ---------- */
export const VIA: Record<Via, readonly [label: string, icon: IconName, look: string]> = {
  chat: ["Chat", "i-inbox", "bg-[oklch(94%_0.03_250)] text-[oklch(42%_0.1_250)]"],
  comment: ["Comment", "i-comment", "bg-[oklch(94%_0.035_300)] text-[oklch(42%_0.11_300)]"],
  phone: ["Phone call", "i-phone", "bg-[oklch(94%_0.04_150)] text-[oklch(40%_0.1_150)]"],
  website: ["Website", "i-globe", "bg-[oklch(94%_0.03_200)] text-[oklch(40%_0.08_205)]"],
  pos: ["Shop counter", "i-register", "bg-[oklch(94%_0.045_75)] text-[oklch(42%_0.09_65)]"],
  manual: ["Added by hand", "i-plus", "bg-paper-3 text-ink-2"],
};
export const VIA_OPTIONS = Object.entries(VIA).map(([key, [label]]) => [key, label] as const);
export const viaLabel = (via: string) => VIA[via as Via]?.[0] ?? via;

export function ViaChip({ via, links = 0 }: { via: Via; links?: number }) {
  const [label, icon, look] = VIA[via] ?? VIA.manual;
  return (
    <span className="inline-flex items-center gap-1 align-middle">
      <span className={cn("inline-flex min-h-5.5 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap", look)}>
        <Icon name={icon} size={12} />
        {label}
      </span>
      {links > 0 && (
        <span className="fig inline-flex items-center gap-0.5 text-xs text-muted" title={`${links} chat${links > 1 ? "s" : ""} attached`}>
          <Icon name="i-link" size={12} />
          {links}
        </span>
      )}
    </span>
  );
}

/* ---------- words used in the order dialogs ---------- */
export const LINK_REASONS = [
  ["placed", "Order placed in this chat"],
  ["cancel", "Wants to cancel"],
  ["change", "Wants to change or exchange"],
  ["delivery", "Asking about delivery"],
  ["payment", "About payment"],
  ["complaint", "Complaint"],
  ["other", "Other"],
] as const;

export const HOLD_REASONS = ["Customer not answering", "Waiting for advance payment", "Product out of stock", "Customer asked to wait", "Address not clear", "Checking the customer's history"];

export const AD_PROVIDERS = [
  ["meta", "Meta (Facebook, Instagram)"],
  ["tiktok", "TikTok"],
  ["google", "Google"],
  ["other", "Other ad"],
] as const;
export const adLabel = (provider: string) => AD_PROVIDERS.find(([k]) => k === provider)?.[1] ?? provider;

const methods = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket", cash: "Cash", bank: "Bank", card: "Card", store_credit: "Store credit", other: "Other" } as const;
const pick = (...keys: (keyof typeof methods)[]) => keys.map((k) => [k, methods[k]] as const);
export const PAYMENT_METHODS = pick("bkash", "nagad", "rocket", "cash", "bank", "card", "other");
export const REFUND_METHODS = pick("bkash", "nagad", "rocket", "cash", "bank", "card", "store_credit");
export const methodLabel = (m: string | null | undefined) => (m ? (methods[m.toLowerCase() as keyof typeof methods] ?? m) : "");

/** How the customer said they would pay. */
export const PAYMENT_MODES = [
  ["COD", "Cash on delivery"],
  ["BKASH", "bKash"],
  ["NAGAD", "Nagad"],
  ["CARD", "Card"],
  ["ONLINE", "Online"],
] as const;
export const paymentModeLabel = (m: string) => ({ ...Object.fromEntries(PAYMENT_MODES), CASH: "Cash", MIXED: "Mixed" })[m] ?? m;

/* ---------- exchanges and refunds ---------- */
export const EXCHANGE_LABEL: Record<Exchange["status"], string> = { OPEN: "Open", SENT: "New items sent", RECEIVED: "Old items received", COMPLETED: "Completed", CANCELLED: "Cancelled" };
export const EXCHANGE_NEXT: Partial<Record<Exchange["status"], readonly [Exchange["status"], string]>> = {
  OPEN: ["SENT", "New items sent"],
  SENT: ["RECEIVED", "Old items received"],
  RECEIVED: ["COMPLETED", "Complete"],
};
export const REFUND_LABEL: Record<Refund["status"], string> = { DUE: "Due", PAID: "Paid", CANCELLED: "Cancelled" };
export const refundTone = (s: Refund["status"]) => (s === "DUE" ? "warn" : s === "PAID" ? "ok" : "quiet") as "warn" | "ok" | "quiet";
export const exchangeTone = (s: Exchange["status"]) => (s === "COMPLETED" ? "ok" : s === "CANCELLED" ? "quiet" : "line") as "ok" | "quiet" | "line";

/** Cached data an order change makes out of date. */
export const ORDER_DATA = ["orders", "refunds", "exchanges", "conversations", "dashboard", "products", "stock", "workspace"];
