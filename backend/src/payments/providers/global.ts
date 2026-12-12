import type { PaymentGateway } from "../types.ts";
import { fromMajor, readJson, toMajorString } from "../../integrations/common.ts";

const MODE = { key: "mode", label: "Mode", secret: false, required: true, options: ["sandbox", "live"], help: "Sandbox with test keys, live with real ones." };
const live = (c: Record<string, string>) => c.mode === "live";

/** PayPal Orders v2: create an order, send the buyer to the approve link, capture when they return. */
async function paypalToken(c: Record<string, string>) {
  const base = live(c) ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
  const res = await fetch(`${base}/v1/oauth2/token`, {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(20000),
  });
  const data = await readJson(res);
  if (!data.access_token) throw new Error(`PayPal sign-in failed: ${data.error_description || res.status}`);
  return { base, token: data.access_token as string };
}

export const paypal: PaymentGateway = {
  key: "paypal",
  name: "PayPal",
  countries: ["*"],
  // PayPal does not take BDT, INR is domestic-only: shops in those countries set a charge currency and rate.
  currencies: ["USD", "EUR", "GBP", "AUD", "CAD", "SGD", "MYR", "JPY", "HKD", "NZD", "CHF", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "ILS", "MXN", "BRL", "PHP", "THB", "TWD"],
  docsUrl: "https://developer.paypal.com/docs/checkout/",
  credentials: [
    { key: "clientId", label: "Client ID", secret: false, required: true },
    { key: "clientSecret", label: "Secret", secret: true, required: true },
    MODE,
  ],

  async createCheckout(c, input) {
    const { base, token } = await paypalToken(c);
    const res = await fetch(`${base}/v2/checkout/orders`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "paypal-request-id": input.paymentId },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [{ reference_id: input.reference, custom_id: input.paymentId, description: input.description.slice(0, 127), amount: { currency_code: input.currency, value: toMajorString(input.amountMinor, input.currency) } }],
        payment_source: { paypal: { experience_context: { return_url: input.urls.success, cancel_url: input.urls.cancel, user_action: "PAY_NOW", shipping_preference: "NO_SHIPPING" } } },
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await readJson(res);
    const link = (data.links ?? []).find((l: any) => l.rel === "payer-action" || l.rel === "approve");
    if (!link) throw new Error(`PayPal: ${data.message || JSON.stringify(data).slice(0, 200)}`);
    return { redirectUrl: link.href, externalId: data.id };
  },

  async verify(c, input) {
    const orderId = input.query.token || input.externalId;
    if (!orderId) return { status: "FAILED" };
    if (input.query.result === "cancel") return { status: "CANCELLED" };
    const { base, token } = await paypalToken(c);
    let data = await readJson(
      await fetch(`${base}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "paypal-request-id": `cap-${input.paymentId}` },
        signal: AbortSignal.timeout(30000),
      }),
    );
    if (data.name === "UNPROCESSABLE_ENTITY") data = await readJson(await fetch(`${base}/v2/checkout/orders/${encodeURIComponent(orderId)}`, { headers: { authorization: `Bearer ${token}` } }));
    const cap = data.purchase_units?.[0]?.payments?.captures?.[0];
    return {
      status: data.status === "COMPLETED" ? "PAID" : data.status === "APPROVED" || data.status === "CREATED" ? "PENDING" : "FAILED",
      transactionId: cap?.id,
      amountMinor: cap?.amount ? fromMajor(cap.amount.value, cap.amount.currency_code) : undefined,
      currency: cap?.amount?.currency_code,
      raw: { id: data.id, status: data.status },
    };
  },
};

/** Stripe Checkout Sessions. */
export const stripe: PaymentGateway = {
  key: "stripe",
  name: "Stripe",
  countries: ["*"],
  currencies: ["*"],
  docsUrl: "https://docs.stripe.com/payments/checkout",
  credentials: [{ key: "secretKey", label: "Secret key (sk_...)", secret: true, required: true, help: "A test key (sk_test_) works for trying it out." }],

  async createCheckout(c, input) {
    const f = new URLSearchParams({
      mode: "payment",
      success_url: `${input.urls.success}${input.urls.success.includes("?") ? "&" : "?"}session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: input.urls.cancel,
      client_reference_id: input.paymentId,
      "metadata[payment_id]": input.paymentId,
      "metadata[order]": input.reference,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": input.currency.toLowerCase(),
      "line_items[0][price_data][unit_amount]": String(input.amountMinor),
      "line_items[0][price_data][product_data][name]": input.description.slice(0, 250),
    });
    if (input.customer.email) f.set("customer_email", input.customer.email);
    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { authorization: `Bearer ${c.secretKey}`, "content-type": "application/x-www-form-urlencoded", "idempotency-key": input.paymentId },
      body: f,
      signal: AbortSignal.timeout(20000),
    });
    const data = await readJson(res);
    if (!data.url) throw new Error(`Stripe: ${data.error?.message || res.status}`);
    return { redirectUrl: data.url, externalId: data.id };
  },

  async verify(c, input) {
    const id = input.query.session_id || input.externalId;
    if (!id) return { status: input.query.result === "cancel" ? "CANCELLED" : "FAILED" };
    const data = await readJson(await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${c.secretKey}` }, signal: AbortSignal.timeout(20000) }));
    if (data.client_reference_id && data.client_reference_id !== input.paymentId) return { status: "FAILED", raw: { mismatch: true } };
    return {
      status: data.payment_status === "paid" ? "PAID" : data.status === "expired" ? "CANCELLED" : input.query.result === "cancel" ? "CANCELLED" : "PENDING",
      transactionId: typeof data.payment_intent === "string" ? data.payment_intent : data.payment_intent?.id,
      amountMinor: data.amount_total,
      currency: data.currency?.toUpperCase(),
      raw: { id: data.id, status: data.status, payment_status: data.payment_status },
    };
  },
};

/** Razorpay Payment Links (India). */
export const razorpay: PaymentGateway = {
  key: "razorpay",
  name: "Razorpay",
  countries: ["IN"],
  currencies: ["INR"],
  docsUrl: "https://razorpay.com/docs/api/payments/payment-links/",
  credentials: [
    { key: "keyId", label: "Key ID", secret: false, required: true },
    { key: "keySecret", label: "Key secret", secret: true, required: true },
  ],

  async createCheckout(c, input) {
    const res = await fetch("https://api.razorpay.com/v1/payment_links", {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString("base64")}`, "content-type": "application/json" },
      body: JSON.stringify({
        amount: input.amountMinor,
        currency: input.currency,
        reference_id: input.paymentId.slice(0, 40),
        description: input.description.slice(0, 2048),
        customer: { name: input.customer.name, contact: input.customer.phone ?? undefined, email: input.customer.email ?? undefined },
        callback_url: input.urls.success,
        callback_method: "get",
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await readJson(res);
    if (!data.short_url) throw new Error(`Razorpay: ${data.error?.description || res.status}`);
    return { redirectUrl: data.short_url, externalId: data.id };
  },

  async verify(c, input) {
    const id = input.query.razorpay_payment_link_id || input.externalId;
    if (!id) return { status: "FAILED" };
    const data = await readJson(await fetch(`https://api.razorpay.com/v1/payment_links/${encodeURIComponent(id)}`, { headers: { authorization: `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString("base64")}` }, signal: AbortSignal.timeout(20000) }));
    return {
      status: data.status === "paid" ? "PAID" : data.status === "cancelled" || data.status === "expired" ? "CANCELLED" : "PENDING",
      transactionId: input.query.razorpay_payment_id || data.payments?.[0]?.payment_id,
      amountMinor: data.amount_paid,
      currency: data.currency,
      raw: { id: data.id, status: data.status },
    };
  },
};
