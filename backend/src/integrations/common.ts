import { badRequest } from "../lib/errors.ts";
import type { CredentialField, Credentials } from "../couriers/types.ts";

export type { CredentialField, Credentials };

/** What every pluggable provider (payment gateway, ad platform, phone line) declares about itself. */
export interface BaseProvider {
  /** Stable lowercase id stored in the database. Never change it once used. */
  key: string;
  name: string;
  /** ISO 3166-1 alpha-2 countries it works in, upper case. ["*"] means anywhere. */
  countries: string[];
  credentials: CredentialField[];
  /** Where the shop owner gets the keys. */
  docsUrl?: string;
}

export const servesCountry = (p: { countries: string[] }, country: string) => p.countries.includes("*") || p.countries.includes(country.toUpperCase());

/** Check credentials against the provider's field list; drops unknown keys. */
export function cleanCredentials(p: BaseProvider, input: Record<string, unknown>): Credentials {
  const out: Credentials = {};
  for (const f of p.credentials) {
    const v = input[f.key];
    if (v == null || v === "") {
      if (f.required) throw badRequest(`${p.name} needs ${f.label}`);
      continue;
    }
    if (typeof v !== "string") throw badRequest(`${f.label} must be text`);
    if (f.options && !f.options.includes(v.trim())) throw badRequest(`${f.label} must be one of: ${f.options.join(", ")}`);
    out[f.key] = v.trim();
  }
  return out;
}

/** Secret values never go back to the browser; only whether each field is filled in. */
export function maskCredentials(p: BaseProvider, creds: Credentials) {
  return Object.fromEntries(p.credentials.map((f) => [f.key, f.secret ? (creds[f.key] ? "set" : null) : (creds[f.key] ?? null)]));
}

export function describe(p: BaseProvider) {
  return { key: p.key, name: p.name, countries: p.countries, credentials: p.credentials, docsUrl: p.docsUrl ?? null };
}

/** A small registry: list by country, look up by key with a helpful error. */
export function makeRegistry<P extends BaseProvider>(what: string, providers: P[]) {
  const byKey = new Map(providers.map((p) => [p.key, p]));
  return {
    all: providers,
    list: (country?: string) => (country ? providers.filter((p) => servesCountry(p, country)) : providers),
    get(key: string): P {
      const p = byKey.get(key.toLowerCase());
      if (!p) throw badRequest(`Unknown ${what} "${key}". Available: ${providers.map((x) => x.key).join(", ")}`);
      return p;
    },
    has: (key: string) => byKey.has(key.toLowerCase()),
  };
}

/** Currencies whose minor unit is not 1/100. */
const ZERO_DECIMAL = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XAF", "XOF"]);
export const minorDigits = (currency: string) => (ZERO_DECIMAL.has(currency.toUpperCase()) ? 0 : 2);
/** 245000 BDT -> "2450.00" */
export const toMajorString = (amountMinor: number, currency: string) => {
  const d = minorDigits(currency);
  return (amountMinor / 10 ** d).toFixed(d);
};
export const fromMajor = (amount: number | string, currency: string) => Math.round(Number(amount) * 10 ** minorDigits(currency));

/** Read a JSON response without throwing on an empty or non-JSON body. */
export async function readJson(res: Response): Promise<any> {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text.slice(0, 500) };
  }
}

/** Country from a phone number's calling code. Bangladeshi local numbers (01...) count as BD. */
const CALLING_CODES: [string, string][] = [
  ["880", "BD"], ["971", "AE"], ["966", "SA"], ["974", "QA"], ["965", "KW"], ["968", "OM"], ["973", "BH"],
  ["91", "IN"], ["92", "PK"], ["94", "LK"], ["977", "NP"], ["60", "MY"], ["65", "SG"], ["61", "AU"], ["44", "GB"],
  ["49", "DE"], ["33", "FR"], ["39", "IT"], ["34", "ES"], ["81", "JP"], ["82", "KR"], ["86", "CN"], ["1", "US"],
];
export function countryFromPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const raw = phone.trim();
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  if (/^01[3-9]\d{8}$/.test(digits)) return "BD";
  if (!raw.startsWith("+") && !digits.startsWith("00")) return null;
  const intl = digits.replace(/^00/, "");
  return CALLING_CODES.find(([code]) => intl.startsWith(code))?.[1] ?? null;
}

/** Last 10 digits, enough to match the same number written as 01711..., +8801711... or 8801711-... */
export const phoneKey = (phone: string | null | undefined) => (phone ?? "").replace(/\D/g, "").slice(-10);
