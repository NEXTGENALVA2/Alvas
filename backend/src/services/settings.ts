/**
 * Business settings kept in Workspace.settings, one section per feature. Each section has defaults,
 * so a business that never opened a settings page still gets sensible behaviour.
 */
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";

export const CheckoutZ = z.object({
  /** Stop all website orders, e.g. during Eid holidays. */
  paused: z.boolean(),
  pausedMessage: z.string().max(300),
  cod: z.boolean(),
  online: z.boolean(),
  minOrderPaisa: z.number().int().min(0),
  /** Block a phone number after this many cancelled orders (0 = never). */
  blockAfterCancels: z.number().int().min(0).max(50),
  /** Block a phone number after this many returned parcels (0 = never). */
  blockAfterReturns: z.number().int().min(0).max(50),
  /** Orders from the same phone within these hours are flagged as possible duplicates (0 = off). */
  duplicateHours: z.number().int().min(0).max(720),
  /** Only numbers on the allow list may order (for wholesale-only shops). */
  allowListOnly: z.boolean(),
  /** What a blocked customer sees. */
  blockedMessage: z.string().max(300),
  /** Status a new website or imported order starts in. */
  newOrderStatus: z.enum(["UNPROCESSED", "PENDING", "CONFIRMED"]),
  /** Ask for an email at checkout. */
  askEmail: z.boolean(),
});

export const ReviewsZ = z.object({
  enabled: z.boolean(),
  /** Publish new reviews without checking them first. */
  autoApprove: z.boolean(),
  /** Only customers whose phone has a delivered order may review. */
  verifiedOnly: z.boolean(),
});

export const PRINT_SIZES = ["a4", "a5", "pos80", "pos58", "label4x6", "label3x2"] as const;
export const PrintZ = z.object({
  defaultSize: z.enum(PRINT_SIZES),
  showLogo: z.boolean(),
  logoUrl: z.string().max(500),
  footer: z.string().max(300),
  showBarcode: z.boolean(),
  showPrices: z.boolean(),
});

export const AutoCallZ = z.object({
  /** Call new orders automatically to confirm them. */
  enabled: z.boolean(),
  /** Orders in these statuses get a call. */
  statuses: z.array(z.enum(["UNPROCESSED", "PENDING"])),
  /** Only orders from these sources. */
  sources: z.array(z.enum(["ONLINE", "STOREFRONT"])),
  minTotalPaisa: z.number().int().min(0),
  /** Wait this long after the order before calling. */
  delayMinutes: z.number().int().min(0).max(1440),
  maxAttempts: z.number().int().min(1).max(5),
  /** Minutes between tries when the customer doesn't answer. */
  retryMinutes: z.number().int().min(5).max(1440),
  /** Text-to-speech language. */
  language: z.enum(["bn-IN", "en-IN", "en-US", "hi-IN"]),
  /** What the call says. {name}, {shop}, {order}, {total}, {items} are filled in. */
  script: z.string().min(10).max(1000),
  confirmKey: z.string().regex(/^[0-9]$/),
  cancelKey: z.string().regex(/^[0-9]$/),
  /** Press to talk to someone: the call is put through to the shop's number. */
  agentKey: z.string().regex(/^[0-9]?$/),
  agentNumber: z.string().max(30),
  /** Calls are only made between these hours, shop time. */
  fromHour: z.number().int().min(0).max(23),
  toHour: z.number().int().min(1).max(24),
});

export const TranscribeZ = z.object({
  /** Transcribe every voice message as it arrives, instead of on a button press. */
  auto: z.boolean(),
  /** Main language customers speak; helps accuracy. */
  language: z.enum(["bn", "en", "hi", "auto"]),
});

export const SECTIONS = { checkout: CheckoutZ, reviews: ReviewsZ, print: PrintZ, autoCall: AutoCallZ, transcribe: TranscribeZ } as const;
export type SectionKey = keyof typeof SECTIONS;
export type Settings = { [K in SectionKey]: z.infer<(typeof SECTIONS)[K]> };

export const DEFAULTS: Settings = {
  checkout: {
    paused: false,
    pausedMessage: "We are not taking orders right now. Please message us on Facebook.",
    cod: true,
    online: true,
    minOrderPaisa: 0,
    blockAfterCancels: 3,
    blockAfterReturns: 2,
    duplicateHours: 24,
    allowListOnly: false,
    blockedMessage: "We can't take this order online. Please call us.",
    newOrderStatus: "UNPROCESSED",
    askEmail: false,
  },
  reviews: { enabled: true, autoApprove: false, verifiedOnly: false },
  print: { defaultSize: "a5", showLogo: true, logoUrl: "", footer: "Thank you for shopping with us!", showBarcode: true, showPrices: true },
  autoCall: {
    enabled: false,
    statuses: ["UNPROCESSED", "PENDING"],
    sources: ["ONLINE", "STOREFRONT"],
    minTotalPaisa: 0,
    delayMinutes: 5,
    maxAttempts: 2,
    retryMinutes: 60,
    language: "bn-IN",
    script: "আসসালামু আলাইকুম {name}। {shop} থেকে বলছি। আপনি {items} অর্ডার করেছেন, মোট {total}। অর্ডার কনফার্ম করতে ১ চাপুন, বাতিল করতে ২ চাপুন, আমাদের সাথে কথা বলতে ৩ চাপুন।",
    confirmKey: "1",
    cancelKey: "2",
    agentKey: "3",
    agentNumber: "",
    fromHour: 9,
    toHour: 21,
  },
  transcribe: { auto: false, language: "bn" },
};

export async function getSettings(workspaceId: string): Promise<Settings> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { settings: true } });
  return merge(ws.settings);
}

export function merge(raw: unknown): Settings {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = {} as Record<string, unknown>;
  for (const key of Object.keys(SECTIONS) as SectionKey[]) {
    const saved = s[key] && typeof s[key] === "object" ? (s[key] as object) : {};
    // Keep only saved values that still pass the schema, so an old or bad value falls back to the default.
    const merged: Record<string, unknown> = { ...DEFAULTS[key] };
    for (const [k, v] of Object.entries(saved)) {
      const field = (SECTIONS[key].shape as Record<string, z.ZodType>)[k];
      if (field && field.safeParse(v).success) merged[k] = v;
    }
    out[key] = merged;
  }
  return out as Settings;
}

export async function saveSection<K extends SectionKey>(workspaceId: string, key: K, patch: Partial<Settings[K]>): Promise<Settings> {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { settings: true } });
  const current = merge(ws.settings);
  const next = { ...current, [key]: SECTIONS[key].parse({ ...current[key], ...patch }) };
  await prisma.workspace.update({ where: { id: workspaceId }, data: { settings: next as any } });
  return next;
}
