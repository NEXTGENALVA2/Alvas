import type { PaymentGateway } from "../types.ts";
import { fromMajor, readJson, toMajorString } from "../../integrations/common.ts";

const MODE = { key: "mode", label: "Mode", secret: false, required: true, options: ["sandbox", "live"], help: "Use sandbox with test keys, live with your real store." };
const live = (c: Record<string, string>) => c.mode === "live";

/**
 * SSLCommerz (Bangladesh): cards, bKash, Nagad, Rocket, internet banking in one checkout.
 * API v4: session at /gwprocess/v4/api.php, then the validation API with the val_id they post back.
 * Confirm field names in SSLCommerz's current developer docs before going live.
 */
export const sslcommerz: PaymentGateway = {
  key: "sslcommerz",
  name: "SSLCommerz",
  countries: ["BD"],
  currencies: ["BDT", "USD", "EUR", "GBP", "SGD", "INR", "MYR", "CAD", "AUD"],
  docsUrl: "https://developer.sslcommerz.com/",
  credentials: [
    { key: "storeId", label: "Store ID", secret: false, required: true },
    { key: "storePassword", label: "Store password", secret: true, required: true },
    MODE,
  ],

  async createCheckout(c, input) {
    const base = live(c) ? "https://securepay.sslcommerz.com" : "https://sandbox.sslcommerz.com";
    const form = new URLSearchParams({
      store_id: c.storeId,
      store_passwd: c.storePassword,
      total_amount: toMajorString(input.amountMinor, input.currency),
      currency: input.currency,
      tran_id: input.paymentId,
      success_url: input.urls.success,
      fail_url: input.urls.fail,
      cancel_url: input.urls.cancel,
      ipn_url: input.urls.notify,
      cus_name: input.customer.name,
      cus_email: input.customer.email || "customer@example.com",
      cus_add1: input.customer.address || "N/A",
      cus_city: "N/A",
      cus_country: input.customer.country,
      cus_phone: input.customer.phone || "N/A",
      shipping_method: "NO",
      product_name: input.description.slice(0, 250),
      product_category: "general",
      product_profile: "general",
      value_a: input.reference,
    });
    const res = await fetch(`${base}/gwprocess/v4/api.php`, { method: "POST", body: form, signal: AbortSignal.timeout(20000) });
    const data = await readJson(res);
    if (data.status !== "SUCCESS" || !data.GatewayPageURL) throw new Error(`SSLCommerz: ${data.failedreason || JSON.stringify(data).slice(0, 200)}`);
    return { redirectUrl: data.GatewayPageURL, externalId: data.sessionkey };
  },

  async verify(c, input) {
    const valId = input.body.val_id || input.query.val_id;
    const posted = String(input.body.status || input.query.status || "").toUpperCase();
    if (!valId) return { status: posted === "CANCELLED" ? "CANCELLED" : posted === "FAILED" ? "FAILED" : "PENDING", raw: input.body };
    const base = live(c) ? "https://securepay.sslcommerz.com" : "https://sandbox.sslcommerz.com";
    const q = new URLSearchParams({ val_id: valId, store_id: c.storeId, store_passwd: c.storePassword, format: "json" });
    const data = await readJson(await fetch(`${base}/validator/api/validationserverAPI.php?${q}`, { signal: AbortSignal.timeout(20000) }));
    const ok = (data.status === "VALID" || data.status === "VALIDATED") && data.tran_id === input.paymentId;
    return {
      status: ok ? "PAID" : data.status === "INVALID_TRANSACTION" ? "FAILED" : "PENDING",
      transactionId: data.bank_tran_id || valId,
      amountMinor: data.currency_amount ? fromMajor(data.currency_amount, data.currency_type || input.currency) : undefined,
      currency: data.currency_type,
      raw: data,
    };
  },
};

/**
 * aamarPay (Bangladesh). JSON checkout at /jsonpost.php, status at /api/v1/trxcheck/request.php.
 * Confirm endpoints in aamarPay's current docs before going live.
 */
export const aamarpay: PaymentGateway = {
  key: "aamarpay",
  name: "aamarPay",
  countries: ["BD"],
  currencies: ["BDT", "USD"],
  docsUrl: "https://aamarpay.readme.io/",
  credentials: [
    { key: "storeId", label: "Store ID", secret: false, required: true },
    { key: "signatureKey", label: "Signature key", secret: true, required: true },
    MODE,
  ],

  async createCheckout(c, input) {
    const base = live(c) ? "https://secure.aamarpay.com" : "https://sandbox.aamarpay.com";
    const res = await fetch(`${base}/jsonpost.php`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        store_id: c.storeId,
        signature_key: c.signatureKey,
        tran_id: input.paymentId,
        amount: toMajorString(input.amountMinor, input.currency),
        currency: input.currency,
        desc: input.description.slice(0, 250),
        cus_name: input.customer.name,
        cus_email: input.customer.email || "customer@example.com",
        cus_phone: input.customer.phone || "01700000000",
        cus_add1: input.customer.address || "N/A",
        cus_city: "N/A",
        cus_country: input.customer.country,
        success_url: input.urls.success,
        fail_url: input.urls.fail,
        cancel_url: input.urls.cancel,
        opt_a: input.reference,
        type: "json",
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await readJson(res);
    if (!data.payment_url) throw new Error(`aamarPay: ${JSON.stringify(data).slice(0, 200)}`);
    return { redirectUrl: data.payment_url };
  },

  async verify(c, input) {
    const base = live(c) ? "https://secure.aamarpay.com" : "https://sandbox.aamarpay.com";
    const q = new URLSearchParams({ request_id: input.paymentId, store_id: c.storeId, signature_key: c.signatureKey, type: "json" });
    const data = await readJson(await fetch(`${base}/api/v1/trxcheck/request.php?${q}`, { signal: AbortSignal.timeout(20000) }));
    const s = String(data.pay_status || "").toLowerCase();
    return {
      status: s === "successful" ? "PAID" : s.includes("cancel") ? "CANCELLED" : s.includes("fail") ? "FAILED" : "PENDING",
      transactionId: data.pg_txnid || data.bank_trxid,
      amountMinor: data.amount ? fromMajor(data.amount, data.currency || input.currency) : undefined,
      currency: data.currency,
      raw: data,
    };
  },
};

/**
 * bKash tokenized checkout (Bangladesh). Grant a token, create a payment, then execute it when the
 * customer comes back with status=success. Confirm the API version path in bKash's docs before going live.
 */
async function bkashToken(c: Record<string, string>) {
  const base = live(c) ? "https://tokenized.pay.bka.sh/v1.2.0-beta" : "https://tokenized.sandbox.bka.sh/v1.2.0-beta";
  const res = await fetch(`${base}/tokenized/checkout/token/grant`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", username: c.username, password: c.password },
    body: JSON.stringify({ app_key: c.appKey, app_secret: c.appSecret }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await readJson(res);
  if (!data.id_token) throw new Error(`bKash token: ${data.statusMessage || JSON.stringify(data).slice(0, 200)}`);
  return { base, token: data.id_token as string };
}

export const bkash: PaymentGateway = {
  key: "bkash",
  name: "bKash",
  countries: ["BD"],
  currencies: ["BDT"],
  docsUrl: "https://developer.bka.sh/",
  credentials: [
    { key: "appKey", label: "App key", secret: false, required: true },
    { key: "appSecret", label: "App secret", secret: true, required: true },
    { key: "username", label: "Username", secret: false, required: true },
    { key: "password", label: "Password", secret: true, required: true },
    MODE,
  ],

  async createCheckout(c, input) {
    const { base, token } = await bkashToken(c);
    const res = await fetch(`${base}/tokenized/checkout/create`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", authorization: token, "x-app-key": c.appKey },
      body: JSON.stringify({
        mode: "0011",
        payerReference: input.customer.phone || input.reference,
        callbackURL: input.urls.success,
        amount: toMajorString(input.amountMinor, input.currency),
        currency: "BDT",
        intent: "sale",
        merchantInvoiceNumber: input.paymentId.replace(/-/g, "").slice(0, 32),
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await readJson(res);
    if (!data.bkashURL) throw new Error(`bKash: ${data.statusMessage || JSON.stringify(data).slice(0, 200)}`);
    return { redirectUrl: data.bkashURL, externalId: data.paymentID };
  },

  async verify(c, input) {
    const status = String(input.query.status || "").toLowerCase();
    const paymentID = input.query.paymentID || input.externalId;
    if (status === "cancel") return { status: "CANCELLED" };
    if (status === "failure" || !paymentID) return { status: "FAILED" };
    const { base, token } = await bkashToken(c);
    const res = await fetch(`${base}/tokenized/checkout/execute`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", authorization: token, "x-app-key": c.appKey },
      body: JSON.stringify({ paymentID }),
      signal: AbortSignal.timeout(30000),
    });
    let data = await readJson(res);
    // Already executed (customer refreshed the page): ask for the status instead.
    if (!data.transactionStatus) {
      data = await readJson(
        await fetch(`${base}/tokenized/checkout/payment/status`, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json", authorization: token, "x-app-key": c.appKey },
          body: JSON.stringify({ paymentID }),
          signal: AbortSignal.timeout(20000),
        }),
      );
    }
    return {
      status: data.transactionStatus === "Completed" ? "PAID" : data.transactionStatus === "Initiated" ? "PENDING" : "FAILED",
      transactionId: data.trxID,
      amountMinor: data.amount ? fromMajor(data.amount, "BDT") : undefined,
      currency: data.currency,
      raw: data,
    };
  },
};
