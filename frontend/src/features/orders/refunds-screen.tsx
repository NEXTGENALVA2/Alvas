"use client";

import Link from "next/link";
import { Chip } from "@/components/ui/chip";
import { Loaded } from "@/components/ui/loaded";
import { Empty, Page, PageHead } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { day, money, plural, waLink } from "@/lib/format";
import { useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Exchange, Refund } from "@/lib/types";
import { ExchangeActions, itemsText, RefundActions } from "./aftersale";
import { EXCHANGE_LABEL, exchangeTone, methodLabel, REFUND_LABEL, refundTone } from "./status";

interface RefundRow extends Refund {
  orderNumber: number | null;
  customer: string | null;
  phone: string | null;
}
interface RefundList {
  items: RefundRow[];
  due: { count: number; amountPaisa: number };
}
interface ExchangeRow extends Exchange {
  orderNumber: number;
  customer: string;
}
export type RefundTab = "due" | "paid" | "exchanges";

export function RefundsScreen({ tab }: { tab: RefundTab }) {
  const { can } = useSession();
  const editable = can("orders", "edit");
  const refunds = useApi<RefundList>(`/refunds?status=${tab === "paid" ? "PAID" : "DUE"}`);
  const exchanges = useApi<ExchangeRow[]>(tab === "exchanges" ? "/exchanges" : null);
  const due = refunds.data?.due;
  return (
    <Page>
      <PageHead title="Refunds and exchanges">
        {due?.count ? (
          <>
            <strong className="font-medium text-ink">{money(due.amountPaisa)}</strong> owed to {plural(due.count, "customer")}.
          </>
        ) : (
          "Nothing owed to customers right now."
        )}{" "}
        Refunds come from returns, cancelled paid orders and exchanges for something cheaper.
      </PageHead>
      <Tabs
        label="Refunds and exchanges"
        value={tab}
        items={[
          { key: "due", label: "Refund due", count: due?.count, href: "/refunds" },
          { key: "paid", label: "Paid back", href: "/refunds/paid" },
          { key: "exchanges", label: "Exchanges", href: "/refunds/exchanges" },
        ]}
      />
      {tab === "exchanges" ? (
        <Loaded query={exchanges}>
          {(rows) =>
            rows.length ? (
              <Table head={["Exchange", "Order", "Back / out", "Status", { label: "Difference", num: true }, ...(editable ? [{ label: "Next step", hidden: true }] : [])]}>
                {rows.map((x) => (
                  <Tr key={x.id}>
                    <Td>
                      <span className="fig">{x.number}</span>
                      <span className="block text-xs text-muted">{day(x.createdAt)}</span>
                    </Td>
                    <Td>
                      <Link className="fig" href={`/orders/${x.orderNumber}`}>
                        {x.orderNumber}
                      </Link>
                      <span className="block">{x.customer}</span>
                    </Td>
                    <Td className="max-lg:col-span-2">
                      {itemsText(x.returnItems)}
                      <span className="block text-muted">{itemsText(x.newItems)}</span>
                    </Td>
                    <Td>
                      <Chip tone={exchangeTone(x.status)}>{EXCHANGE_LABEL[x.status]}</Chip>
                    </Td>
                    <Td num>{x.priceDiffPaisa ? `${x.priceDiffPaisa > 0 ? "+" : ""}${money(x.priceDiffPaisa)}` : "–"}</Td>
                    {editable && (
                      <Td className="max-lg:col-span-2">
                        <ExchangeActions exchange={x} cancel={false} />
                      </Td>
                    )}
                  </Tr>
                ))}
              </Table>
            ) : (
              <Empty title="No exchanges">Open an exchange from an order when a customer wants a different size or colour.</Empty>
            )
          }
        </Loaded>
      ) : (
        <Loaded query={refunds}>
          {(r) =>
            r.items.length ? (
              <Table head={["Order", "Customer", "Reason", { label: "Amount", num: true }, "Status", ...(editable ? [{ label: "Actions", hidden: true }] : [])]}>
                {r.items.map((f) => (
                  <Tr key={f.id}>
                    <Td>
                      {f.orderNumber ? (
                        <Link className="fig" href={`/orders/${f.orderNumber}`}>
                          {f.orderNumber}
                        </Link>
                      ) : (
                        "–"
                      )}
                      <span className="block text-xs text-muted">{day(f.createdAt)}</span>
                    </Td>
                    <Td>
                      {f.customer ?? "–"}
                      {f.phone && <span className="fig block text-muted">{f.phone}</span>}
                    </Td>
                    <Td className="max-lg:col-span-2">
                      {f.reason}
                      {f.status === "PAID" && (
                        <span className="block text-muted">
                          {methodLabel(f.method)} {f.reference}, {day(f.paidAt)}
                        </span>
                      )}
                    </Td>
                    <Td num>{money(f.amountPaisa)}</Td>
                    <Td>
                      <Chip tone={refundTone(f.status)}>{REFUND_LABEL[f.status]}</Chip>
                    </Td>
                    {editable && (
                      <Td className="max-lg:col-span-2">
                        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                          <RefundActions refund={f} />
                          {f.status === "DUE" && f.phone && (
                            <a className="text-sm" href={waLink(f.phone)} target="_blank" rel="noopener">
                              WhatsApp
                            </a>
                          )}
                        </div>
                      </Td>
                    )}
                  </Tr>
                ))}
              </Table>
            ) : (
              <Empty title={tab === "due" ? "No refunds due" : "No refunds paid yet"}>When you owe a customer money it shows here until you pay it back.</Empty>
            )
          }
        </Loaded>
      )}
    </Page>
  );
}
