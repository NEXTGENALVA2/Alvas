import { env } from "../config/env.ts";
import { makeRegistry } from "../integrations/common.ts";
import type { PaymentGateway } from "./types.ts";
import { aamarpay, bkash, sslcommerz } from "./providers/bd.ts";
import { paypal, razorpay, stripe } from "./providers/global.ts";

/**
 * Stands in for every gateway when PAYMENT_MODE=mock: sends the customer to our own test page
 * with "Pay" and "Fail" buttons, so the whole flow can be tried without any keys.
 */
export const mockGateway: PaymentGateway = {
  key: "mock",
  name: "Test gateway",
  countries: ["*"],
  currencies: ["*"],
  credentials: [],
  async createCheckout(_c, input) {
    const q = new URLSearchParams({ ok: input.urls.success, fail: input.urls.fail, cancel: input.urls.cancel, amount: String(input.amountMinor), currency: input.currency, ref: input.reference });
    return { redirectUrl: `${env.PUBLIC_URL.replace(/\/$/, "")}/api/v1/pay/test-gateway?${q}`, externalId: `TEST-${input.paymentId.slice(0, 8)}` };
  },
  async verify(_c, input) {
    const m = input.query.mock;
    if (m === "paid") return { status: "PAID", transactionId: `TEST-TRX-${Date.now()}`, amountMinor: input.amountMinor, currency: input.currency };
    return { status: m === "cancel" ? "CANCELLED" : "FAILED" };
  },
};

/**
 * All payment gateways. To add one (Nagad, Paystack, Mollie...): write src/payments/providers/<file>.ts
 * implementing PaymentGateway and add it here. No migration needed: keys are plain strings.
 */
export const gateways = makeRegistry<PaymentGateway>("payment gateway", [sslcommerz, aamarpay, bkash, paypal, stripe, razorpay]);

/** The gateway that actually runs a call: the test gateway stands in for all of them when PAYMENT_MODE=mock. */
export function gatewayRunner(key: string): PaymentGateway {
  const g = gateways.get(key);
  return env.PAYMENT_MODE === "mock" ? { ...mockGateway, key: g.key, name: g.name } : g;
}
