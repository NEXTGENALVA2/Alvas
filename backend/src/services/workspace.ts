import { prisma } from "../lib/prisma.ts";
import { randomToken } from "../lib/crypto.ts";

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "shop";

/** New workspace with sensible Bangladesh defaults: AI settings, two delivery zones and a website chat channel. */
export async function createWorkspaceFor(userId: string, name: string, place?: string) {
  return prisma.workspace.create({
    data: {
      name,
      place,
      slug: `${slugify(name)}-${randomToken(4).toLowerCase()}`,
      memberships: { create: { userId, role: "OWNER" } },
      aiSettings: { create: { signOff: `Team ${name}` } },
      deliveryZones: {
        create: [
          { name: "Inside Dhaka", chargePaisa: 6000, days: "1 to 2 days", keywords: ["dhaka", "ঢাকা", "mirpur", "মিরপুর", "uttara", "উত্তরা", "dhanmondi", "ধানমন্ডি", "gulshan", "banani", "mohammadpur", "bashundhara", "badda", "motijheel", "jatrabari"], isDefault: false },
          { name: "Outside Dhaka", chargePaisa: 12000, days: "2 to 3 days", keywords: [], isDefault: true },
        ],
      },
      channels: { create: { type: "WEB", name: "Website chat", externalId: `web_${randomToken(10)}`, publicKey: `wk_${randomToken(16)}` } },
    },
  });
}
