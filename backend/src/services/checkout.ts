/**
 * Checkout rules for the website: paused checkout, payment methods, minimum order, and the block and allow lists.
 * A phone number is blocked when it is on the block list, or when it has too many cancelled or returned
 * orders (the business sets how many). Numbers on the allow list skip those automatic rules.
 */
import { prisma } from "../lib/prisma.ts";
import { AppError } from "../lib/errors.ts";
import { getSettings } from "./settings.ts";
import { phoneKey } from "./orders.ts";
import { orderIdsWithPhone } from "./phones.ts";

export const normalizeValue = (kind: string, v: string) => (kind === "phone" ? phoneKey(v) : v.trim().toLowerCase());

/** Order history for one phone number: how often they took delivery, sent it back or cancelled. */
export async function customerRisk(workspaceId: string, phone: string | null | undefined) {
  const key = phoneKey(phone);
  if (key.length < 7) return null;
  const ids = await orderIdsWithPhone(workspaceId, key);
  const [groups, lists] = await Promise.all([
    ids.length ? prisma.order.groupBy({ by: ["status"], where: { workspaceId, deletedAt: null, id: { in: ids } }, _count: true }) : Promise.resolve([]),
    prisma.customerList.findMany({ where: { workspaceId, kind: "phone", value: key } }),
  ]);
  const n = (s: string) => groups.find((g) => g.status === s)?._count ?? 0;
  const total = groups.reduce((t, g) => t + g._count, 0);
  const delivered = n("DELIVERED"),
    returned = n("RETURNED"),
    cancelled = n("CANCELLED");
  const finished = delivered + returned;
  return {
    phone: key,
    orders: total,
    delivered,
    returned,
    cancelled,
    /** Share of parcels that were accepted, out of those that reached the customer. */
    successRate: finished ? Math.round((delivered / finished) * 100) : null,
    blocked: lists.find((l) => l.list === "block") ?? null,
    allowed: lists.find((l) => l.list === "allow") ?? null,
  };
}

class Blocked extends AppError {
  constructor(message: string, reason: string) {
    super(403, "checkout_blocked", message, { reason });
  }
}

export async function checkoutGuard(workspaceId: string, input: { phone: string; email?: string | null; ip?: string | null; subtotalPaisa: number; payment: "COD" | "ONLINE" }) {
  const { checkout: c } = await getSettings(workspaceId);
  if (c.paused) throw new Blocked(c.pausedMessage, "paused");
  if (input.payment === "COD" && !c.cod) throw new AppError(400, "bad_request", "Cash on delivery is not available. Please pay online.");
  if (input.payment === "ONLINE" && !c.online) throw new AppError(400, "bad_request", "Online payment is not available. Choose cash on delivery.");
  if (c.minOrderPaisa && input.subtotalPaisa < c.minOrderPaisa) throw new AppError(400, "bad_request", `The minimum order is ${c.minOrderPaisa / 100}.`);

  const values = [
    { kind: "phone", value: normalizeValue("phone", input.phone) },
    ...(input.email ? [{ kind: "email", value: normalizeValue("email", input.email) }] : []),
    ...(input.ip ? [{ kind: "ip", value: input.ip }] : []),
  ];
  const hits = await prisma.customerList.findMany({ where: { workspaceId, OR: values } });
  if (hits.some((h) => h.list === "block")) throw new Blocked(c.blockedMessage, "block_list");
  const allowed = hits.some((h) => h.list === "allow");
  if (c.allowListOnly && !allowed) throw new Blocked(c.blockedMessage, "not_on_allow_list");
  if (allowed) return;

  if (c.blockAfterCancels || c.blockAfterReturns) {
    const risk = await customerRisk(workspaceId, input.phone);
    if (risk) {
      const why = c.blockAfterCancels && risk.cancelled >= c.blockAfterCancels ? `${risk.cancelled} cancelled orders` : c.blockAfterReturns && risk.returned >= c.blockAfterReturns ? `${risk.returned} returned parcels` : null;
      if (why) {
        // Put it on the block list so the team sees it and can lift it.
        await prisma.customerList.upsert({
          where: { workspaceId_kind_value: { workspaceId, kind: "phone", value: risk.phone } },
          create: { workspaceId, list: "block", kind: "phone", value: risk.phone, reason: `Blocked automatically: ${why}` },
          update: {},
        });
        throw new Blocked(c.blockedMessage, "history");
      }
    }
  }
}
