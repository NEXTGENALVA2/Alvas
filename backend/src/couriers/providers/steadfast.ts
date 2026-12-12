import type { OrderStatus } from "../../generated/prisma/enums.ts";
import { env } from "../../config/env.ts";
import { safeEqual } from "../../lib/crypto.ts";
import { unauthorized } from "../../lib/errors.ts";
import type { CourierProvider } from "../types.ts";

/** Map Steadfast's delivery_status wording onto our order statuses. */
export function mapSteadfastStatus(s: string | undefined | null): OrderStatus | null {
  const v = (s ?? "").toLowerCase();
  if (!v) return null;
  if (v.includes("partial") || v === "delivered" || v.includes("delivered_approval")) return v.includes("cancel") ? "RETURNED" : "DELIVERED";
  if (v.includes("cancel") || v.includes("return")) return "RETURNED";
  if (v.includes("pending") || v.includes("hold") || v.includes("transit") || v.includes("review")) return "IN_TRANSIT";
  return null;
}

/**
 * Steadfast Courier (Bangladesh), merchant API at portal.packzy.com.
 * Confirm endpoints and field names in Steadfast's current merchant API docs before going live.
 */
export const steadfast: CourierProvider = {
  key: "steadfast",
  name: "Steadfast Courier",
  countries: ["BD"],
  credentials: [
    { key: "apiKey", label: "API key", secret: true, required: true },
    { key: "secretKey", label: "Secret key", secret: true, required: true },
    { key: "webhookToken", label: "Webhook bearer token", secret: true, required: false, help: "Set the same token and our webhook URL in the Steadfast panel to get live status updates." },
  ],
  capabilities: { cod: true, webhook: true, statusPolling: true },
  codCurrencies: ["BDT"],

  async book(creds, input) {
    if (input.cod && input.cod.currency !== "BDT") throw new Error("Steadfast collects cash on delivery in BDT only");
    const res = await fetch(`${env.STEADFAST_BASE_URL}/create_order`, {
      method: "POST",
      headers: { "content-type": "application/json", "Api-Key": creds.apiKey, "Secret-Key": creds.secretKey },
      body: JSON.stringify({
        invoice: input.reference,
        recipient_name: input.recipient.name,
        recipient_phone: input.recipient.phone,
        recipient_address: [input.recipient.address.line1, input.recipient.address.line2, input.recipient.address.city].filter(Boolean).join(", "),
        cod_amount: input.cod ? input.cod.amountMinor / 100 : 0,
        note: input.note ?? "",
      }),
      signal: AbortSignal.timeout(20000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data?.consignment) throw new Error(`Steadfast booking failed: ${JSON.stringify(data).slice(0, 300)}`);
    return { consignmentId: String(data.consignment.consignment_id), trackingCode: String(data.consignment.tracking_code) };
  },

  async status(creds, consignmentId) {
    const res = await fetch(`${env.STEADFAST_BASE_URL}/status_by_cid/${encodeURIComponent(consignmentId)}`, {
      headers: { "Api-Key": creds.apiKey, "Secret-Key": creds.secretKey },
      signal: AbortSignal.timeout(15000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!data?.delivery_status) return null;
    return { consignmentId, status: mapSteadfastStatus(data.delivery_status), raw: String(data.delivery_status) };
  },

  parseWebhook(creds, req) {
    const auth = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    if (!creds.webhookToken || !safeEqual(auth, creds.webhookToken)) throw unauthorized("Bad token");
    const b = (req.body ?? {}) as any;
    const raw = String(b.status ?? b.delivery_status ?? "");
    return { consignmentId: b.consignment_id != null ? String(b.consignment_id) : undefined, reference: b.invoice != null ? String(b.invoice) : undefined, status: mapSteadfastStatus(raw), raw };
  },
};
