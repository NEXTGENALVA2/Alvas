import { prisma } from "../lib/prisma.ts";
import { randomToken } from "../lib/crypto.ts";
import { localeDefaults } from "../lib/locale.ts";

export interface WorkspaceOptions {
  place?: string;
  /** ISO 3166-1 alpha-2, defaults to BD. */
  country?: string;
  currency?: string;
  timezone?: string;
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "shop";

/** New workspace with defaults for its country: AI settings, a website chat channel, and starter delivery zones for Bangladesh. */
export async function createWorkspaceFor(userId: string, name: string, opts: WorkspaceOptions = {}) {
  const country = (opts.country ?? "BD").toUpperCase();
  const d = localeDefaults(country);
  return prisma.workspace.create({
    data: {
      name,
      place: opts.place,
      country,
      currency: (opts.currency ?? d.currency).toUpperCase(),
      timezone: opts.timezone ?? d.timezone,
      slug: `${slugify(name)}-${randomToken(4).toLowerCase()}`,
      memberships: { create: { userId, role: "OWNER" } },
      aiSettings: { create: { signOff: `Team ${name}` } },
      deliveryZones: country !== "BD" ? undefined : {
        create: [
          { name: "Inside Dhaka", chargePaisa: 6000, days: "1 to 2 days", keywords: ["dhaka", "ঢাকা", "mirpur", "মিরপুর", "uttara", "উত্তরা", "dhanmondi", "ধানমন্ডি", "gulshan", "banani", "mohammadpur", "bashundhara", "badda", "motijheel", "jatrabari"], isDefault: false },
          { name: "Outside Dhaka", chargePaisa: 12000, days: "2 to 3 days", keywords: [], isDefault: true },
        ],
      },
      channels: { create: { type: "WEB", name: "Website chat", externalId: `web_${randomToken(10)}`, publicKey: `wk_${randomToken(16)}` } },
    },
  });
}
