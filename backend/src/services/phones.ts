/**
 * Finding orders and customers by phone number.
 *
 * People type phones in many ways ("01711-000000", "+880 1711 000000", "8801711000000"), so a plain
 * `endsWith` on the stored text misses most of them. These compare the last ten digits with punctuation
 * removed, the same key `phoneKey` makes.
 */
import { prisma } from "../lib/prisma.ts";

const keyOf = (p: string | null | undefined) => (p ?? "").replace(/\D/g, "").slice(-10);

/** Ids of a business's orders placed with this phone (deleted ones included; filter them in the caller). */
export async function orderIdsWithPhone(workspaceId: string, phone: string | null | undefined): Promise<string[]> {
  const key = keyOf(phone);
  if (key.length < 7) return [];
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Order"
    WHERE "workspaceId" = ${workspaceId} AND phone IS NOT NULL AND right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = ${key}`;
  return rows.map((r) => r.id);
}

/** Customers with any of these phones, as { id, name, key } so the caller can match each phone back. */
export async function contactsWithPhones(workspaceId: string, phones: (string | null | undefined)[]): Promise<{ id: string; name: string; key: string }[]> {
  const keys = [...new Set(phones.map(keyOf).filter((k) => k.length >= 7))];
  if (!keys.length) return [];
  return prisma.$queryRaw<{ id: string; name: string; key: string }[]>`
    SELECT id, name, right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) AS key FROM "Contact"
    WHERE "workspaceId" = ${workspaceId} AND "deletedAt" IS NULL AND phone IS NOT NULL
      AND right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = ANY(${keys})
    ORDER BY "createdAt" ASC`;
}
