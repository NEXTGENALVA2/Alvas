import type { OrderStatus } from "../../generated/prisma/enums.ts";
import { env } from "../../config/env.ts";
import { safeEqual } from "../../lib/crypto.ts";
import { unauthorized } from "../../lib/errors.ts";
import { readJson } from "../../integrations/common.ts";
import type { CourierProvider, WebhookRequest } from "../types.ts";

/**
 * Bangladeshi couriers beyond Steadfast. Each follows the merchant API its company publishes;
 * confirm endpoints and field names in their current docs before going live (COURIER_MODE=live).
 */

/** Shared wording -> our statuses. Most BD couriers use similar words. */
export function mapBdStatus(raw: string | undefined | null): OrderStatus | null {
  const v = (raw ?? "").toLowerCase().replace(/[_-]+/g, " ");
  if (!v) return null;
  if (v.includes("partial")) return "DELIVERED";
  if (v.includes("return") || v.includes("cancel")) return "RETURNED";
  if (v.includes("delivered")) return "DELIVERED";
  if (v.includes("transit") || v.includes("picked") || v.includes("in progress") || v.includes("out for delivery") || v.includes("ready for delivery") || v.includes("at hub") || v.includes("received")) return "IN_TRANSIT";
  if (v.includes("pickup") || v.includes("pending") || v.includes("requested")) return "PICKUP_BOOKED";
  return null;
}

/** Webhook check for couriers that can only call a URL: our webhook URL carries ?token=<webhookToken>. */
function checkQueryToken(creds: Record<string, string>, req: WebhookRequest) {
  const got = String(req.query?.token ?? req.headers["x-webhook-token"] ?? "");
  if (!creds.webhookToken || !safeEqual(got, creds.webhookToken)) throw unauthorized("Bad token");
}

const WEBHOOK_TOKEN = { key: "webhookToken", label: "Webhook token", secret: true, required: false, help: "Any long random text. Add ?token=<this> to the webhook URL you give the courier." };

// ---------------- Pathao ----------------

const pathaoTokens = new Map<string, { token: string; until: number }>();
async function pathaoToken(c: Record<string, string>) {
  const cached = pathaoTokens.get(c.clientId + c.username);
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const res = await fetch(`${env.PATHAO_BASE_URL}/aladdin/api/v1/issue-token`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ client_id: c.clientId, client_secret: c.clientSecret, grant_type: "password", username: c.username, password: c.password }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await readJson(res);
  if (!data.access_token) throw new Error(`Pathao sign-in failed: ${data.message || res.status}`);
  pathaoTokens.set(c.clientId + c.username, { token: data.access_token, until: Date.now() + Number(data.expires_in ?? 3600) * 1000 });
  return data.access_token as string;
}

export const pathao: CourierProvider = {
  key: "pathao",
  name: "Pathao Courier",
  countries: ["BD"],
  credentials: [
    { key: "clientId", label: "Client ID", secret: false, required: true },
    { key: "clientSecret", label: "Client secret", secret: true, required: true },
    { key: "username", label: "Merchant email", secret: false, required: true },
    { key: "password", label: "Merchant password", secret: true, required: true },
    { key: "storeId", label: "Store ID", secret: false, required: true, help: "From Pathao merchant panel, Stores." },
    { key: "webhookSecret", label: "Webhook secret", secret: true, required: false, help: "Same value as in Pathao's webhook settings (sent as X-PATHAO-Signature)." },
  ],
  capabilities: { cod: true, webhook: true, statusPolling: true },
  codCurrencies: ["BDT"],

  async book(c, input) {
    const token = await pathaoToken(c);
    const res = await fetch(`${env.PATHAO_BASE_URL}/aladdin/api/v1/orders`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({
        store_id: Number(c.storeId),
        merchant_order_id: input.reference,
        recipient_name: input.recipient.name,
        recipient_phone: input.recipient.phone,
        recipient_address: [input.recipient.address.line1, input.recipient.address.line2, input.recipient.address.city].filter(Boolean).join(", "),
        delivery_type: 48,
        item_type: 2,
        special_instruction: input.note ?? "",
        item_quantity: input.parcel?.items ?? 1,
        item_weight: String((input.parcel?.weightGrams ?? 500) / 1000),
        item_description: input.parcel?.description ?? "",
        amount_to_collect: input.cod ? Math.round(input.cod.amountMinor / 100) : 0,
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await readJson(res);
    if (!data?.data?.consignment_id) throw new Error(`Pathao booking failed: ${data.message || JSON.stringify(data.errors ?? data).slice(0, 300)}`);
    return { consignmentId: String(data.data.consignment_id), trackingCode: String(data.data.consignment_id), feeMinor: data.data.delivery_fee ? Math.round(Number(data.data.delivery_fee) * 100) : undefined };
  },

  async status(c, consignmentId) {
    const token = await pathaoToken(c);
    const data = await readJson(await fetch(`${env.PATHAO_BASE_URL}/aladdin/api/v1/orders/${encodeURIComponent(consignmentId)}/info`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" }, signal: AbortSignal.timeout(15000) }));
    const raw = data?.data?.order_status;
    return raw ? { consignmentId, status: mapBdStatus(raw), raw: String(raw) } : null;
  },

  parseWebhook(c, req) {
    const sig = String(req.headers["x-pathao-signature"] ?? "");
    if (!c.webhookSecret || !safeEqual(sig, c.webhookSecret)) throw unauthorized("Bad signature");
    const b = (req.body ?? {}) as any;
    const raw = String(b.event ?? b.order_status ?? "").replace(/^order\./, "");
    return { consignmentId: b.consignment_id ? String(b.consignment_id) : undefined, reference: b.merchant_order_id ? String(b.merchant_order_id) : undefined, status: mapBdStatus(raw), raw };
  },

  trackingUrl: (code) => `https://merchant.pathao.com/tracking?consignment_id=${encodeURIComponent(code)}`,
};

// ---------------- RedX ----------------

const redxAreas = new Map<string, { at: number; list: { id: number; name: string; district_name?: string }[] }>();
async function redxAreaFor(c: Record<string, string>, address: string) {
  let cached = redxAreas.get(c.token);
  if (!cached || cached.at < Date.now() - 12 * 3600_000) {
    const data = await readJson(await fetch(`${env.REDX_BASE_URL}/areas`, { headers: { "API-ACCESS-TOKEN": `Bearer ${c.token}` }, signal: AbortSignal.timeout(20000) }));
    cached = { at: Date.now(), list: data.areas ?? [] };
    redxAreas.set(c.token, cached);
  }
  const a = address.toLowerCase();
  // Longest matching area name wins ("Mirpur 10" before "Mirpur").
  const hit = cached.list.filter((x) => x.name && a.includes(x.name.toLowerCase())).sort((x, y) => y.name.length - x.name.length)[0];
  return hit ? { id: hit.id, name: hit.name } : c.defaultAreaId ? { id: Number(c.defaultAreaId), name: c.defaultAreaName || "Default" } : null;
}

export const redx: CourierProvider = {
  key: "redx",
  name: "RedX",
  countries: ["BD"],
  credentials: [
    { key: "token", label: "API access token", secret: true, required: true },
    { key: "pickupStoreId", label: "Pickup store ID", secret: false, required: false },
    { key: "defaultAreaId", label: "Fallback area ID", secret: false, required: false, help: "Used when no RedX area name is found in the address." },
    { key: "defaultAreaName", label: "Fallback area name", secret: false, required: false },
    WEBHOOK_TOKEN,
  ],
  capabilities: { cod: true, webhook: true, statusPolling: true },
  codCurrencies: ["BDT"],

  async book(c, input) {
    const address = [input.recipient.address.line1, input.recipient.address.line2, input.recipient.address.city].filter(Boolean).join(", ");
    const area = await redxAreaFor(c, address);
    if (!area) throw new Error("RedX needs a delivery area: write the area in the address or set a fallback area in Store settings");
    const res = await fetch(`${env.REDX_BASE_URL}/parcel`, {
      method: "POST",
      headers: { "content-type": "application/json", "API-ACCESS-TOKEN": `Bearer ${c.token}` },
      body: JSON.stringify({
        customer_name: input.recipient.name,
        customer_phone: input.recipient.phone,
        delivery_area: area.name,
        delivery_area_id: area.id,
        customer_address: address,
        merchant_invoice_id: input.reference,
        cash_collection_amount: String(input.cod ? Math.round(input.cod.amountMinor / 100) : 0),
        parcel_weight: input.parcel?.weightGrams ?? 500,
        instruction: input.note ?? "",
        value: input.cod ? Math.round(input.cod.amountMinor / 100) : 0,
        ...(c.pickupStoreId ? { pickup_store_id: Number(c.pickupStoreId) } : {}),
        parcel_details_json: [],
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await readJson(res);
    if (!data.tracking_id) throw new Error(`RedX booking failed: ${data.message || JSON.stringify(data).slice(0, 300)}`);
    return { consignmentId: String(data.tracking_id), trackingCode: String(data.tracking_id) };
  },

  async status(c, id) {
    const data = await readJson(await fetch(`${env.REDX_BASE_URL}/parcel/info/${encodeURIComponent(id)}`, { headers: { "API-ACCESS-TOKEN": `Bearer ${c.token}` }, signal: AbortSignal.timeout(15000) }));
    const raw = data?.parcel?.status;
    return raw ? { consignmentId: id, status: mapBdStatus(raw), raw: String(raw) } : null;
  },

  parseWebhook(c, req) {
    checkQueryToken(c, req);
    const b = (req.body ?? {}) as any;
    const raw = String(b.status ?? "");
    return { consignmentId: b.tracking_number ? String(b.tracking_number) : undefined, reference: b.invoice_number ? String(b.invoice_number) : undefined, status: mapBdStatus(raw), raw: b.message_en ? `${raw}: ${b.message_en}` : raw };
  },

  trackingUrl: (code) => `https://redx.com.bd/track-parcel/?trackingId=${encodeURIComponent(code)}`,
};

// ---------------- eCourier ----------------

export const ecourier: CourierProvider = {
  key: "ecourier",
  name: "eCourier",
  countries: ["BD"],
  credentials: [
    { key: "userId", label: "User ID", secret: false, required: true },
    { key: "apiKey", label: "API key", secret: true, required: true },
    { key: "apiSecret", label: "API secret", secret: true, required: true },
    { key: "packageCode", label: "Package code", secret: false, required: true, help: "Your delivery package from eCourier, e.g. #2416" },
    { key: "city", label: "Default city", secret: false, required: false, help: "Used when the address has no city. Default Dhaka." },
    { key: "thana", label: "Default thana", secret: false, required: false },
    { key: "area", label: "Default area", secret: false, required: false },
    WEBHOOK_TOKEN,
  ],
  capabilities: { cod: true, webhook: true, statusPolling: true },
  codCurrencies: ["BDT"],

  async book(c, input) {
    const headers = { "content-type": "application/json", "API-KEY": c.apiKey, "API-SECRET": c.apiSecret, "USER-ID": c.userId };
    const res = await fetch(`${env.ECOURIER_BASE_URL}/order-place`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        recipient_name: input.recipient.name,
        recipient_mobile: input.recipient.phone,
        recipient_city: input.recipient.address.city || c.city || "Dhaka",
        recipient_area: c.area || input.recipient.address.city || "Dhaka",
        recipient_thana: c.thana || input.recipient.address.city || "Dhaka",
        recipient_address: input.recipient.address.line1,
        package_code: c.packageCode,
        product_price: input.cod ? Math.round(input.cod.amountMinor / 100) : 0,
        payment_method: input.cod ? "COD" : "MPAY",
        product_id: input.reference,
        number_of_item: input.parcel?.items ?? 1,
        parcel_type: "BOX",
        comments: input.note ?? "",
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await readJson(res);
    if (!data.success || !data.ID) throw new Error(`eCourier booking failed: ${data.message || JSON.stringify(data).slice(0, 300)}`);
    return { consignmentId: String(data.ID), trackingCode: String(data.ID) };
  },

  async status(c, id) {
    const data = await readJson(
      await fetch(`${env.ECOURIER_BASE_URL}/track`, {
        method: "POST",
        headers: { "content-type": "application/json", "API-KEY": c.apiKey, "API-SECRET": c.apiSecret, "USER-ID": c.userId },
        body: JSON.stringify({ ecr: id }),
        signal: AbortSignal.timeout(15000),
      }),
    );
    const list = data?.query_data?.status ?? data?.status;
    const raw = Array.isArray(list) ? list[list.length - 1]?.status : typeof list === "string" ? list : null;
    return raw ? { consignmentId: id, status: mapBdStatus(raw), raw: String(raw) } : null;
  },

  parseWebhook(c, req) {
    checkQueryToken(c, req);
    const b = (req.body ?? {}) as any;
    const raw = String(b.status ?? b.Status ?? "");
    return { consignmentId: b.tracking ?? b.ecr ?? b.ID, reference: b.product_id, status: mapBdStatus(raw), raw };
  },
};

// ---------------- Paperfly ----------------

export const paperfly: CourierProvider = {
  key: "paperfly",
  name: "Paperfly",
  countries: ["BD"],
  credentials: [
    { key: "username", label: "Username", secret: false, required: true },
    { key: "password", label: "Password", secret: true, required: true },
    { key: "apiKey", label: "Paperfly key", secret: true, required: true },
    { key: "merchantName", label: "Pickup: shop name", secret: false, required: true },
    { key: "pickupAddress", label: "Pickup: address", secret: false, required: true },
    { key: "pickupThana", label: "Pickup: thana", secret: false, required: true },
    { key: "pickupDistrict", label: "Pickup: district", secret: false, required: true },
    { key: "pickupPhone", label: "Pickup: phone", secret: false, required: true },
    WEBHOOK_TOKEN,
  ],
  capabilities: { cod: true, webhook: true, statusPolling: false },
  codCurrencies: ["BDT"],

  async book(c, input) {
    const res = await fetch(`${env.PAPERFLY_BASE_URL}/merchant/api/service/new_order.php`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from(`${c.username}:${c.password}`).toString("base64")}`, paperflykey: c.apiKey },
      body: JSON.stringify({
        merOrderRef: input.reference,
        pickMerchantName: c.merchantName,
        pickMerchantAddress: c.pickupAddress,
        pickMerchantThana: c.pickupThana,
        pickMerchantDistrict: c.pickupDistrict,
        pickupMerchantPhone: c.pickupPhone,
        productSizeWeight: "standard",
        productBrief: input.parcel?.description ?? `Order ${input.reference}`,
        packagePrice: String(input.cod ? Math.round(input.cod.amountMinor / 100) : 0),
        deliveryOption: "regular",
        custname: input.recipient.name,
        custaddress: input.recipient.address.line1,
        customerThana: input.recipient.address.city || "",
        customerDistrict: input.recipient.address.region || input.recipient.address.city || "",
        custPhone: input.recipient.phone,
        max_weight: String((input.parcel?.weightGrams ?? 500) / 1000),
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await readJson(res);
    const code = data?.success?.tracking_number;
    if (!code) throw new Error(`Paperfly booking failed: ${data?.error?.message || JSON.stringify(data).slice(0, 300)}`);
    return { consignmentId: String(code), trackingCode: String(code) };
  },

  parseWebhook(c, req) {
    checkQueryToken(c, req);
    const b = (req.body ?? {}) as any;
    const raw = String(b.status ?? b.orderStatus ?? "");
    return { consignmentId: b.tracking_number ?? b.trackingNumber, reference: b.merOrderRef, status: mapBdStatus(raw), raw };
  },
};
