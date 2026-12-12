import { randomToken } from "../../lib/crypto.ts";
import type { CourierProvider } from "../types.ts";

/** Stands in for every provider when COURIER_MODE=mock: books instantly with a fake tracking code. */
export const mockCourier: CourierProvider = {
  key: "mock",
  name: "Mock courier",
  countries: ["*"],
  credentials: [],
  capabilities: { cod: true, webhook: false, statusPolling: false },
  async book(_c, input) {
    return { consignmentId: `MOCK-${randomToken(6)}`, trackingCode: `SF-0000-${input.reference}` };
  },
};
