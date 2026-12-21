import { z } from "zod";

export const INTENTS = ["greeting", "price_question", "stock_question", "delivery_question", "order", "order_status", "complaint", "discount_request", "refund", "lead", "spam", "other"] as const;

/** What the AI decides for one customer turn. The backend validates every field before acting on it. */
export const ReplyDecision = z.object({
  intent: z.enum(INTENTS),
  language: z.enum(["bn", "en", "bn-Latn"]),
  sentiment: z.enum(["positive", "neutral", "negative"]),
  confidence: z.number().describe("0 to 1: how sure the reply is correct and fully backed by the facts given"),
  reply: z.string().describe("Message to send to the customer, in their language. Empty when handing off without replying."),
  handoff: z.boolean().describe("True when a person must take over"),
  handoffReason: z.string().nullable(),
  lead: z.object({ capture: z.boolean(), note: z.string().nullable() }),
  order: z.object({
    place: z.boolean().describe("True only when the customer clearly confirmed and name, phone and full address are all known"),
    items: z.array(z.object({ sku: z.string(), variant: z.string().nullable(), quantity: z.number().int() })),
    customerName: z.string().nullable(),
    phone: z.string().nullable(),
    address: z.string().nullable(),
    paymentMode: z.enum(["COD", "BKASH", "NAGAD"]).nullable(),
  }),
});
export type ReplyDecision = z.infer<typeof ReplyDecision>;

export const COMMENT_CATEGORIES = ["Price question", "Stock question", "Delivery", "Order intent", "Praise", "Complaint", "Spam", "Troll", "Other"] as const;
export const CommentDecision = z.object({
  category: z.enum(COMMENT_CATEGORIES),
  language: z.enum(["bn", "en", "bn-Latn"]),
  confidence: z.number(),
  action: z.enum(["reply", "hide", "review"]).describe("reply publicly, hide (spam or troll), or leave for a person"),
  publicReply: z.string().describe("Short public reply; details go to the inbox. Empty unless action is reply."),
  sendDm: z.boolean().describe("Also send the details by private message"),
  dmText: z.string().describe("The private message with details such as price and delivery charge. Empty unless sendDm."),
});
export type CommentDecision = z.infer<typeof CommentDecision>;

export interface CatalogItem {
  sku: string;
  name: string;
  pricePaisa: number;
  stock: number;
  variants: { name: string; pricePaisa: number | null; stock: number }[];
}

export interface ReplyContext {
  business: { name: string; place?: string | null };
  settings: {
    tone: "FRIENDLY" | "PLAIN" | "FORMAL";
    languages: string[];
    signOff?: string | null;
    handoffOnComplaint: boolean;
    handoffOnDiscount: boolean;
    handoffOnRefund: boolean;
    handoffWhenUnsure: boolean;
    wordsToAvoid: string[];
    extraInstructions?: string | null;
  };
  channel: string;
  contact: { name: string; phone?: string | null; address?: string | null; city?: string | null; ordersCount: number };
  recentOrders: { number: number; status: string; trackingCode?: string | null; courier?: string | null; totalPaisa: number; items: string }[];
  catalog: CatalogItem[];
  zones: { name: string; chargePaisa: number; days?: string | null; keywords: string[] }[];
  knowledge: { title: string; text: string }[];
  transcript: { from: "customer" | "ai" | "human" | "system"; text: string; at: string }[];
  adContext?: string | null;
}

export interface Usage {
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface AiProvider {
  name: string;
  reply(ctx: ReplyContext): Promise<{ decision: ReplyDecision; usage: Usage }>;
  comment(ctx: { business: ReplyContext["business"]; settings: ReplyContext["settings"]; catalog: CatalogItem[]; zones: ReplyContext["zones"]; postTitle: string; author: string; text: string }): Promise<{ decision: CommentDecision; usage: Usage }>;
  insight(ctx: { contact: ReplyContext["contact"]; transcript: ReplyContext["transcript"]; recentOrders: ReplyContext["recentOrders"] }): Promise<{ text: string; usage: Usage }>;
  /** Social media captions for the Posts planner: a few options to pick from. */
  caption(ctx: CaptionContext): Promise<{ options: string[]; usage: Usage }>;
  /** One caption rewritten for each platform, in its style and within its length. */
  adapt(ctx: AdaptContext): Promise<{ versions: Record<string, string>; usage: Usage }>;
}

export interface AdaptContext {
  business: { name: string };
  caption: string;
  language: CaptionContext["language"];
  /** id = the channel; room = characters left for the caption after the link and tags. */
  places: { id: string; platform: string; room: number; style: string }[];
}

export interface CaptionContext {
  business: { name: string; place?: string | null };
  product?: { name: string; pricePaisa: number; description?: string | null; stock: number } | null;
  brief?: string | null;
  language: "bn" | "en" | "bn-Latn";
  tone: "friendly" | "offer" | "premium" | "short";
  currency: string;
}
