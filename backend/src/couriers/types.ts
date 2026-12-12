import type { OrderStatus } from "../generated/prisma/enums.ts";

/**
 * One courier or shipping gateway (Steadfast, Pathao, a US carrier, an aggregator...).
 * Every provider implements this interface and registers itself in registry.ts.
 * Nothing outside src/couriers knows a provider's API.
 */
export interface CourierProvider {
  /** Stable lowercase id stored in the database, e.g. "steadfast". Never change it once used. */
  key: string;
  /** Name shown to the shop owner. */
  name: string;
  /** ISO 3166-1 alpha-2 countries the provider ships from, upper case. ["*"] means any country. */
  countries: string[];
  /** Fields the shop owner fills in to connect their account. Values are stored encrypted. */
  credentials: CredentialField[];
  capabilities: {
    /** Can collect cash on delivery. */
    cod: boolean;
    /** Sends status changes to our webhook (see parseWebhook). */
    webhook: boolean;
    /** Can be asked for the status of a shipment (see status). */
    statusPolling: boolean;
  };
  /** Currencies it can collect COD in. Leave out when cod is false. */
  codCurrencies?: string[];

  book(creds: Credentials, input: BookingInput): Promise<BookingResult>;
  status?(creds: Credentials, consignmentId: string): Promise<ShipmentUpdate | null>;
  /** Check the webhook is really from this provider (throw if not) and read it. */
  parseWebhook?(creds: Credentials, req: WebhookRequest): ShipmentUpdate | null;
  /** Public tracking page for customers, when the provider has one. */
  trackingUrl?(trackingCode: string): string | null;
}

export type Credentials = Record<string, string>;

export interface CredentialField {
  key: string;
  label: string;
  /** Hidden in the UI and never sent back to the browser. */
  secret: boolean;
  required: boolean;
  help?: string;
  /** When set, the UI shows a picker with these values (for example ["sandbox", "live"]). */
  options?: string[];
}

export interface Address {
  line1: string;
  line2?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
}

export interface BookingInput {
  /** Our order number, used as the merchant invoice / reference. */
  reference: string;
  recipient: { name: string; phone: string; email?: string; address: Address };
  /** Cash to collect on delivery, or null when prepaid. Amount is in the currency's minor unit (paisa, cents). */
  cod: { amountMinor: number; currency: string } | null;
  parcel?: { weightGrams?: number; items?: number; description?: string };
  note?: string;
  /** A tracking number the shop already has (booked by phone or on the courier's own site). Used by the manual provider. */
  trackingCode?: string;
}

export interface BookingResult {
  consignmentId: string;
  trackingCode: string;
  trackingUrl?: string | null;
  /** What the provider charged, in minor units, if it says. */
  feeMinor?: number;
}

export interface ShipmentUpdate {
  consignmentId?: string;
  reference?: string;
  /** Mapped onto our order statuses; null when the provider's status has no equivalent. */
  status: OrderStatus | null;
  /** The provider's own wording, kept for the order timeline. */
  raw: string;
}

export interface WebhookRequest {
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
  query?: Record<string, string | undefined>;
}
