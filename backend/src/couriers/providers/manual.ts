import type { CourierProvider } from "../types.ts";

/**
 * Any courier without an API (or one we don't support yet), anywhere in the world: the shop books it
 * on the courier's own site or by phone, then types the tracking number here. Status changes by hand.
 */
export const manualCourier: CourierProvider = {
  key: "manual",
  name: "Other courier (enter tracking by hand)",
  countries: ["*"],
  credentials: [
    { key: "courierName", label: "Courier name", secret: false, required: true, help: "Shown on the order and invoice, e.g. Sundarban Courier" },
    { key: "trackingUrl", label: "Tracking page", secret: false, required: false, help: "Use {code} where the tracking number goes, e.g. https://example.com/track/{code}" },
  ],
  capabilities: { cod: true, webhook: false, statusPolling: false },

  async book(c, input) {
    const code = input.trackingCode?.trim() || `REF-${input.reference}`;
    return { consignmentId: code, trackingCode: code, trackingUrl: c.trackingUrl ? c.trackingUrl.replace("{code}", encodeURIComponent(code)) : null };
  },
};
