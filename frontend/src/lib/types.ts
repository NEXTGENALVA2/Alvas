/** Shapes the API returns that more than one screen uses. Dates arrive as ISO strings, money as whole paisa. */

export type Level = "none" | "view" | "edit";
export type Flag = "export" | "delete" | "seeProfit" | "onlyAssignedChats";
export type Role = "OWNER" | "ADMIN" | "AGENT" | "VIEWER";
export interface Permissions {
  modules: Record<string, Level>;
  flags: Record<Flag, boolean>;
}

export interface Me {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  workspaces: { id: string; name: string; place: string | null; role: Role }[];
}
export interface Workspace {
  id: string;
  name: string;
  place: string | null;
  country: string;
  currency: string;
  timezone: string;
  role: Role;
  access: Permissions;
  customAccess: boolean;
  credits: { used: number; limit: number };
  badges: { messages: number; comments: number; notifications: number };
}
export interface Members {
  members: { userId: string; name: string; email: string; role: Role; since: string }[];
  invites: { id: string; email: string; role: Role; expiresAt: string }[];
}

/* ---------- channels ---------- */
export type ChannelType = string;
export type PostFormat = "post" | "reel" | "story";
/** What a post on this platform can be, as the backend describes it. */
export interface PostRule {
  label: string;
  formats: PostFormat[];
  collab: boolean;
  firstComment: boolean;
  maxChars: number;
  maxCharsWithMedia?: number;
  maxImages: number;
  video: boolean;
  needs?: "media" | "image" | "video";
  title?: boolean;
  requires?: { setting: string; message: string }[];
}
export interface PlatformField {
  key: string;
  label: string;
  to: string;
  placeholder?: string;
  help?: string;
  optional?: boolean;
  pattern?: string;
}
export interface Platform {
  type: ChannelType;
  label: string;
  account: string;
  plural: string;
  short: string;
  color: string;
  icon: string;
  group: string;
  help: string;
  chat: boolean;
  comments: boolean;
  post: PostRule | null;
  connect: "fields" | "telegram" | "web";
  fields: PlatformField[];
  docs: string | null;
  limits: string | null;
  oauth: { ready: boolean; provider: string } | null;
}
export interface Channel {
  id: string;
  type: ChannelType;
  name: string;
  externalId: string | null;
  status: "CONNECTED" | "NEEDS_RECONNECT" | "DISCONNECTED";
  publicKey: string | null;
  tokenExpiresAt: string | null;
  createdAt: string;
  postChatId: string | null;
  demo: boolean;
  settings: Record<string, string>;
  choices: Record<string, { value: string; label: string }[]>;
  needs: string[];
  canRefresh: boolean;
}

/* ---------- inbox ---------- */
export type ConversationLabel = "CUSTOMER" | "LEAD" | "ORDER";
export interface ConversationRow {
  id: string;
  name: string;
  initials: string;
  avatarUrl: string | null;
  contactId: string;
  channel: ChannelType;
  channelId: string;
  page: string;
  label: ConversationLabel;
  tags: string[];
  unread: number;
  awaiting: boolean;
  ai: boolean;
  assigneeId: string | null;
  status: "OPEN" | "CLOSED";
  lastMessageAt: string;
  lastMessagePreview: string | null;
  window: { closed: boolean; label: string; secondsLeft: number } | null;
}
export interface Conversation extends ConversationRow {
  handoffReason: string | null;
  contact: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    source: string | null;
    firstContactAt: string;
    messages: number;
    orders: number;
    lifetimePaisa: number;
    tags: string[];
    insight: string | null;
    insightAt: string | null;
  };
  notes: { id: string; text: string; createdAt: string; authorId: string | null }[];
}
export interface Transcript {
  text: string;
  lang?: string;
  provider: string;
}
export interface Message {
  id: string;
  from: "customer" | "ai" | "human" | "system";
  direction: "IN" | "OUT";
  type: string;
  text: string | null;
  lang: string | null;
  media: { type?: string; mime?: string; url?: string; duration?: number }[] | null;
  meta: { linkReason?: string; referral?: { adTitle?: string }; transcript?: Transcript; draft?: boolean } | null;
  status: "PENDING" | "SENT" | "DELIVERED" | "READ" | "FAILED" | "RECEIVED";
  error: string | null;
  authorId: string | null;
  latencyMs: number | null;
  draft: boolean;
  order: { id: string; number: number; status: OrderStatus; totalPaisa: number; courier: string | null; trackingCode: string | null; items: { name: string; quantity: number }[] } | null;
  createdAt: string;
}
export interface TagDef {
  id: string;
  name: string;
  color: string;
  chats?: number;
}

/* ---------- orders ---------- */
export type OrderStatus = "UNPROCESSED" | "PENDING" | "ON_HOLD" | "CONFIRMED" | "PACKING" | "PICKUP_BOOKED" | "IN_TRANSIT" | "DELIVERED" | "RETURNED" | "CANCELLED";
export type Via = "chat" | "comment" | "phone" | "website" | "pos" | "manual";
export interface OrderItem {
  id: string;
  productId: string | null;
  variantId: string | null;
  name: string;
  quantity: number;
  unitPricePaisa: number;
  unitCostPaisa: number | null;
}
export interface Exchange {
  id: string;
  number: number;
  status: "OPEN" | "SENT" | "RECEIVED" | "COMPLETED" | "CANCELLED";
  reason: string | null;
  returnItems: { name: string; quantity: number; unitPricePaisa?: number }[];
  newItems: { name: string; quantity: number; unitPricePaisa?: number }[];
  priceDiffPaisa: number;
  deliveryChargePaisa: number;
  trackingCode: string | null;
  note: string | null;
  createdAt: string;
  completedAt: string | null;
}
export interface Refund {
  id: string;
  amountPaisa: number;
  reason: string | null;
  status: "DUE" | "PAID" | "CANCELLED";
  method: string | null;
  reference: string | null;
  paidAt: string | null;
  createdAt: string;
}
export interface Order {
  id: string;
  number: number;
  status: OrderStatus;
  source: string;
  paymentMode: string;
  paymentStatus: "UNPAID" | "PARTIAL" | "PAID" | "REFUNDED" | (string & {});
  paidPaisa: number;
  duePaisa: number;
  discountPaisa: number;
  taxPaisa: number;
  courierFeePaisa: number;
  payments: { id: string; method: string; status: string; amountPaisa: number; currency: string; transactionId: string | null; paidAt: string | null; createdAt: string }[];
  customerName: string;
  phone: string | null;
  address: string;
  contactId: string | null;
  conversationId: string | null;
  channel: ChannelType | null;
  items: OrderItem[];
  subtotalPaisa: number;
  deliveryChargePaisa: number;
  totalPaisa: number;
  courier: string | null;
  courierName: string | null;
  consignmentId: string | null;
  trackingCode: string | null;
  createdBy: string;
  createdById: string | null;
  note: string | null;
  holdReason: string | null;
  followUpAt: string | null;
  duplicateOfId: string | null;
  locationId: string | null;
  ad: { provider: string; campaignId: string | null; campaignName: string | null } | null;
  externalRef: string | null;
  exchanges: Exchange[];
  refunds: Refund[];
  refundDuePaisa: number;
  timeline: { status: OrderStatus; note: string | null; by: string; at: string }[];
  createdAt: string;
  via: Via;
  links: { conversationId: string; reason: string; channel: ChannelType; page: string; name: string; at: string }[];
  profitPaisa?: number;
  marginPct?: number | null;
  costKnown?: boolean;
}

/* ---------- catalog ---------- */
export interface CostLine {
  label: string;
  amountPaisa: number;
}
/** How many are at each outlet, by outlet id. */
export type StockLevels = Record<string, number>;
export interface Variant {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  pricePaisa: number | null;
  costPaisa: number | null;
  stock: number;
  levels: StockLevels;
}
export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  pricePaisa: number;
  costPaisa: number;
  costBreakdown: CostLine[] | null;
  stock: number;
  lowStock: boolean;
  barcode: string | null;
  images: string[];
  active: boolean;
  variants: Variant[];
  levels: StockLevels;
}
export interface Outlet {
  id: string;
  name: string;
  type: "outlet" | "warehouse";
  address: string | null;
  phone: string | null;
  isDefault: boolean;
  active: boolean;
  units: number;
  worthPaisa: number;
}

/* ---------- calls ---------- */
export interface CallContact {
  id: string;
  name: string;
  phone?: string | null;
  address?: string | null;
  lifetimePaisa: number;
}
export interface Call {
  id: string;
  direction: "IN" | "OUT";
  status: "RINGING" | "IN_PROGRESS" | "COMPLETED" | "MISSED" | "BUSY" | "NO_ANSWER" | "FAILED";
  from: string;
  to: string;
  agentId: string | null;
  agentName: string | null;
  contact: CallContact | null;
  conversationId: string | null;
  recentOrders?: { number: number; status: OrderStatus; totalPaisa: number }[];
  history?: Call[];
  recordingUrl: string | null;
  startedAt: string;
  durationSec: number | null;
  outcome: string | null;
  note: string | null;
}
