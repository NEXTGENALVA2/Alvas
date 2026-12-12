import { env } from "../config/env.ts";
import { badRequest } from "../lib/errors.ts";
import type { CourierProvider, Credentials } from "./types.ts";
import { steadfast } from "./providers/steadfast.ts";
import { mockCourier } from "./providers/mock.ts";

/**
 * All courier providers. To add one (Pathao, RedX, a US or EU carrier, an aggregator):
 * write src/couriers/providers/<key>.ts implementing CourierProvider and add it to this list.
 * No database migration is needed: provider keys are plain strings.
 */
const PROVIDERS: CourierProvider[] = [steadfast];

const byKey = new Map(PROVIDERS.map((p) => [p.key, p]));

export const servesCountry = (p: CourierProvider, country: string) => p.countries.includes("*") || p.countries.includes(country.toUpperCase());

/** Providers a shop in this country can connect. */
export function listProviders(country?: string): CourierProvider[] {
  return country ? PROVIDERS.filter((p) => servesCountry(p, country)) : PROVIDERS;
}

export function getProvider(key: string): CourierProvider {
  const p = byKey.get(key.toLowerCase());
  if (!p) throw badRequest(`Unknown courier "${key}". Available: ${PROVIDERS.map((x) => x.key).join(", ")}`);
  return p;
}

/** The provider that actually runs a call: the mock stands in for every provider when COURIER_MODE=mock. */
export function runnerFor(key: string): CourierProvider {
  const p = getProvider(key);
  return env.COURIER_MODE === "mock" ? { ...mockCourier, key: p.key, name: p.name } : p;
}

/** Check credentials against the provider's field list; drops unknown keys. */
export function cleanCredentials(p: CourierProvider, input: Record<string, unknown>): Credentials {
  const out: Credentials = {};
  for (const f of p.credentials) {
    const v = input[f.key];
    if (v == null || v === "") {
      if (f.required) throw badRequest(`${p.name} needs ${f.label}`);
      continue;
    }
    if (typeof v !== "string") throw badRequest(`${f.label} must be text`);
    out[f.key] = v.trim();
  }
  return out;
}

/** Public description for the settings screen. */
export function describeProvider(p: CourierProvider) {
  return { key: p.key, name: p.name, countries: p.countries, capabilities: p.capabilities, codCurrencies: p.codCurrencies ?? [], credentials: p.credentials };
}
