import type { BaseProvider, Credentials } from "../integrations/common.ts";

/**
 * One payment gateway (SSLCommerz, aamarPay, bKash, PayPal, Stripe...).
 * Every gateway implements this interface and registers itself in registry.ts.
 * Nothing outside src/payments knows a gateway's API.
 *
 * Flow: createCheckout() gives a URL to send the customer to. The gateway sends them back to
 * urls.success / fail / cancel (and may call urls.notify server to server). We then call verify(),
 * which must confirm the payment with the gateway itself: never trust what the browser brings back.
 */
export interface PaymentGateway extends BaseProvider {
  /** ISO 4217 currencies it can charge in. ["*"] means any. */
  currencies: string[];
  createCheckout(creds: Credentials, input: CheckoutInput): Promise<CheckoutResult>;
  verify(creds: Credentials, input: VerifyInput): Promise<VerifyResult>;
}

export interface CheckoutInput {
  /** Our Payment id. Gateways that take a merchant transaction id get this. */
  paymentId: string;
  /** Human reference, the order number. */
  reference: string;
  amountMinor: number;
  currency: string;
  description: string;
  customer: { name: string; phone?: string | null; email?: string | null; address?: string | null; country: string };
  urls: { success: string; fail: string; cancel: string; notify: string };
}

export interface CheckoutResult {
  redirectUrl: string;
  /** The gateway's own id for this checkout (session, order, payment id), kept for verify(). */
  externalId?: string;
}

export interface VerifyInput {
  paymentId: string;
  externalId: string | null;
  amountMinor: number;
  currency: string;
  /** Query string and body of the return or notify request. */
  query: Record<string, string>;
  body: Record<string, any>;
}

export interface VerifyResult {
  status: "PAID" | "FAILED" | "CANCELLED" | "PENDING";
  transactionId?: string;
  /** What the gateway says was charged, to compare with what we asked for. */
  amountMinor?: number;
  currency?: string;
  raw?: unknown;
}

export type { Credentials };
