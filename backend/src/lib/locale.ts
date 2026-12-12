/** Defaults for a new shop, by ISO 3166-1 alpha-2 country. Anything not listed falls back to USD / UTC. */
const COUNTRIES: Record<string, { currency: string; timezone: string }> = {
  BD: { currency: "BDT", timezone: "Asia/Dhaka" },
  IN: { currency: "INR", timezone: "Asia/Kolkata" },
  PK: { currency: "PKR", timezone: "Asia/Karachi" },
  US: { currency: "USD", timezone: "America/New_York" },
  CA: { currency: "CAD", timezone: "America/Toronto" },
  GB: { currency: "GBP", timezone: "Europe/London" },
  AE: { currency: "AED", timezone: "Asia/Dubai" },
  SA: { currency: "SAR", timezone: "Asia/Riyadh" },
  MY: { currency: "MYR", timezone: "Asia/Kuala_Lumpur" },
  SG: { currency: "SGD", timezone: "Asia/Singapore" },
  AU: { currency: "AUD", timezone: "Australia/Sydney" },
  DE: { currency: "EUR", timezone: "Europe/Berlin" },
  FR: { currency: "EUR", timezone: "Europe/Paris" },
};

export function localeDefaults(country: string) {
  return COUNTRIES[country.toUpperCase()] ?? { currency: "USD", timezone: "UTC" };
}

export const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
