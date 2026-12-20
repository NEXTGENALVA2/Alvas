import { useApi } from "@/lib/query";
import type { OrderStatus } from "@/lib/types";

export interface CheckoutSettings {
  paused: boolean;
  pausedMessage: string;
  cod: boolean;
  online: boolean;
  minOrderPaisa: number;
  blockAfterCancels: number;
  blockAfterReturns: number;
  duplicateHours: number;
  allowListOnly: boolean;
  blockedMessage: string;
  newOrderStatus: OrderStatus;
  askEmail: boolean;
}
export interface PrintSettings {
  defaultSize: string;
  showLogo: boolean;
  logoUrl: string;
  footer: string;
  showBarcode: boolean;
  showPrices: boolean;
}
export interface AutoCallSettings {
  enabled: boolean;
  statuses: OrderStatus[];
  sources: string[];
  minTotalPaisa: number;
  delayMinutes: number;
  maxAttempts: number;
  retryMinutes: number;
  language: string;
  script: string;
  confirmKey: string;
  cancelKey: string;
  agentKey: string;
  agentNumber: string;
  fromHour: number;
  toHour: number;
}
export interface ShopSettings {
  checkout: CheckoutSettings;
  reviews: { enabled: boolean; autoApprove: boolean; verifiedOnly: boolean };
  print: PrintSettings;
  autoCall: AutoCallSettings;
  transcribe: { auto: boolean; language: string };
  meta: { printSizes: { key: string; label: string }[]; defaults: Omit<ShopSettings, "meta"> };
}

/** The shop's rules for checkout, reviews, printing, automatic calls and voice messages. */
export const useSettings = () => useApi<ShopSettings>("/settings", { staleTime: 60_000 });
