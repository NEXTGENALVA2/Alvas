import type { CourierProvider, OrderStatus } from "../generated/prisma/enums.ts";
import { env } from "../config/env.ts";
import { randomToken } from "../lib/crypto.ts";

export interface BookingInput {
  invoice: string;
  name: string;
  phone: string;
  address: string;
  codAmountTaka: number;
  note?: string;
}
export interface BookingResult {
  consignmentId: string;
  trackingCode: string;
}
export interface CourierAdapter {
  book(creds: Record<string, string>, input: BookingInput): Promise<BookingResult>;
  status(creds: Record<string, string>, consignmentId: string): Promise<OrderStatus | null>;
}

/** Map courier wording onto our order statuses. */
export function mapCourierStatus(s: string | undefined | null): OrderStatus | null {
  const v = (s ?? "").toLowerCase();
  if (!v) return null;
  if (v.includes("partial") || v === "delivered" || v.includes("delivered_approval")) return v.includes("cancel") ? "RETURNED" : "DELIVERED";
  if (v.includes("cancel") || v.includes("return")) return "RETURNED";
  if (v.includes("pending") || v.includes("hold") || v.includes("transit") || v.includes("review")) return "IN_TRANSIT";
  return null;
}

/**
 * Steadfast (packzy) merchant API. Confirm endpoints and field names in Steadfast's current merchant API docs before going live.
 */
const steadfast: CourierAdapter = {
  async book(creds, input) {
    const res = await fetch(`${env.STEADFAST_BASE_URL}/create_order`, {
      method: "POST",
      headers: { "content-type": "application/json", "Api-Key": creds.apiKey, "Secret-Key": creds.secretKey },
      body: JSON.stringify({
        invoice: input.invoice,
        recipient_name: input.name,
        recipient_phone: input.phone,
        recipient_address: input.address,
        cod_amount: input.codAmountTaka,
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
    return mapCourierStatus(data?.delivery_status);
  },
};

/** Used when COURIER_MODE=mock: books instantly with a fake tracking code. */
const mock: CourierAdapter = {
  async book(_c, input) {
    return { consignmentId: `MOCK-${randomToken(6)}`, trackingCode: `SF-0000-${input.invoice}` };
  },
  async status() {
    return null;
  },
};

const live: Record<CourierProvider, CourierAdapter | null> = { STEADFAST: steadfast, PATHAO: null, REDX: null };

export function courierFor(provider: CourierProvider): CourierAdapter {
  if (env.COURIER_MODE === "mock") return mock;
  const a = live[provider];
  if (!a) throw new Error(`${provider} is not supported yet. Steadfast is; Pathao and RedX come next.`);
  return a;
}
