"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { Checkbox, Form, SearchInput, Select } from "@/components/ui/form";
import { Icon, type IconName } from "@/components/ui/icon";
import { Loaded } from "@/components/ui/loaded";
import { Empty, Page, PageHead } from "@/components/ui/page";
import { Split } from "@/components/ui/split";
import { Table, Td, Tr } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { api, withQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, day, money, num, plural } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Order, OrderStatus } from "@/lib/types";
import { NewOrderDialog } from "./new-order-dialog";
import { PrintButton } from "./print-size";
import { isOver, isUndone, ORDER_DATA, STATUS_OPTIONS, StatusChip, statusLabel, VIA_OPTIONS, ViaChip } from "./status";

interface OrderList {
  items: Order[];
  nextCursor: string | null;
  counts: Record<string, number>;
  tabs: { key: string; label: string }[];
}
/** Lists of work to do, rather than a status. Shown as buttons under the status tabs. */
const WORK: Record<string, IconName> = { follow_up: "i-clock", duplicates: "i-copy", exchanges: "i-swap", refund_due: "i-wallet" };
const NOTHING: Record<string, string> = {
  follow_up: "Orders you set a follow-up date for show here on that day.",
  duplicates: "When the same phone orders again within a short time, the new order is flagged here so you don't ship twice.",
  exchanges: "Orders with an exchange that isn't finished show here.",
  refund_due: "Money you owe customers (returns, cancelled paid orders, exchanges for less) shows here until you pay it.",
};

/** The list for the filters in the address bar. The panel uses it too, to open the newest order. */
export function useOrderList() {
  const url = useUrlState();
  const filter = url.get("f") || "all";
  const query = useApi<OrderList>(withQuery("/orders", { f: filter, q: url.get("q"), via: url.get("via"), limit: 80 }), { keep: true });
  return { query, filter, url };
}

/** Orders: the list stays put while the panel beside it changes with the address. */
export function OrdersScreen({ children }: { children: ReactNode }) {
  const { query, filter, url } = useOrderList();
  const { can, flag } = useSession();
  const { id } = useParams<{ id?: string }>();
  const editable = can("orders", "edit");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const creating = url.get("new") === "1";
  const q = url.get("q");
  const via = url.get("via");
  const firstId = query.data?.items[0]?.number;
  const listHref = url.href({ new: null }, "/orders");

  return (
    <Page wide>
      <Split
        open={Boolean(id)}
        back={listHref}
        label="Order details"
        top={
          <>
            <PageHead
              title="Orders"
              actions={
                <>
                  {editable && (
                    <Button size="sm" icon="i-plus" onClick={() => url.set({ new: 1 })}>
                      New order
                    </Button>
                  )}
                  {flag("export") && can("data") && (
                    <ButtonLink size="sm" variant="quiet" href="/data">
                      Import or export
                    </ButtonLink>
                  )}
                </>
              }
            >
              Every order from chats, calls, the counter and your website, from unprocessed to delivered.
            </PageHead>
            <Tabs label="Status" value={filter} items={(query.data?.tabs ?? [{ key: "all", label: "All" }]).filter((t) => !(t.key in WORK)).map((t) => ({ ...t, count: query.data?.counts[t.key], href: url.href({ f: t.key === "all" ? null : t.key, new: null }, "/orders") }))} />
            <div className="flex flex-wrap items-center gap-2">
              {query.data?.tabs
                .filter((t) => t.key in WORK)
                .map((t) => {
                  const on = filter === t.key;
                  const n = query.data.counts[t.key] ?? 0;
                  return (
                    <Link
                      key={t.key}
                      href={url.href({ f: on ? null : t.key, new: null }, "/orders")}
                      scroll={false}
                      aria-current={on ? "true" : undefined}
                      className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-medium no-underline transition-colors lg:min-h-8", on ? "border-ink bg-ink text-paper" : n ? "border-accent/60 bg-accent/14 text-ink-2 hover:border-accent-2" : "border-rule-2 text-muted hover:border-ink-2")}
                    >
                      <Icon name={WORK[t.key]} size={14} />
                      {t.label}
                      <span className="fig">{num(n)}</span>
                    </Link>
                  );
                })}
              <Select small className="w-auto" aria-label="Where it came from" placeholder="From anywhere" options={VIA_OPTIONS} value={via} onChange={(e) => url.set({ via: e.target.value })} />
              <Form className="min-w-0 flex-[1_1_16rem]" onSubmit={(v) => url.set({ q: v.q })} role="search">
                <SearchInput key={q} name="q" label="Search orders" placeholder="Order number, name, phone or tracking" defaultValue={q} />
              </Form>
            </div>
            {editable && picked.size > 0 && <BulkBar ids={[...picked]} clear={() => setPicked(new Set())} />}
          </>
        }
        list={
          <Loaded query={query}>
            {(list) =>
              list.items.length ? (
                <Rows orders={list.items} selected={id ?? (firstId ? String(firstId) : undefined)} picked={picked} setPicked={editable ? setPicked : undefined} hrefOf={(o) => url.href({ new: null }, `/orders/${o.number}`)} more={Boolean(list.nextCursor)} />
              ) : q ? (
                <Empty
                  title="No orders match"
                  action={
                    <ButtonLink size="sm" variant="quiet" href={url.href({ q: null })}>
                      Clear the search
                    </ButtonLink>
                  }
                >
                  Nothing for “{q}”.
                </Empty>
              ) : (
                <Empty title={filter === "all" ? "No orders yet" : "Nothing here"}>{NOTHING[filter] ?? "Orders from chats, comments, calls, the shop counter and your website land here."}</Empty>
              )
            }
          </Loaded>
        }
        panel={children}
      />
      {creating && editable && <NewOrderDialog onClose={() => url.set({ new: null })} />}
    </Page>
  );
}

function Rows({ orders, selected, picked, setPicked, hrefOf, more }: { orders: Order[]; selected?: string; picked: ReadonlySet<string>; setPicked?: (next: ReadonlySet<string>) => void; hrefOf: (o: Order) => string; more: boolean }) {
  const all = orders.every((o) => picked.has(o.id));
  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    setPicked?.(next);
  };
  // "Follow up" marks are for dates that have passed when the list is drawn.
  const [now] = useState(() => Date.now());
  return (
    <>
      <Table
        caption="Orders"
        head={[
          ...(setPicked ? [{ label: <Checkbox label="Select all on this page" checked={all} onChange={(e) => setPicked(e.target.checked ? new Set(orders.map((o) => o.id)) : new Set())} />, className: "w-8" }] : []),
          "Order",
          "Customer",
          { label: "Came from", className: "max-2xl:hidden" },
          "Status",
          { label: "Total", num: true },
          { label: "Created", className: "max-xl:hidden" },
        ]}
        className="max-lg:[&_tr]:grid-cols-[auto_minmax(0,1fr)_auto]"
      >
        {orders.map((o) => (
          <Tr key={o.id} href={hrefOf(o)} selected={selected === String(o.number) || selected === o.id}>
            {setPicked && (
              <Td className="max-lg:row-span-2 max-lg:self-start max-lg:pt-1">
                <Checkbox label={`Select order ${o.number}`} checked={picked.has(o.id)} onChange={(e) => toggle(o.id, e.target.checked)} />
              </Td>
            )}
            <Td>
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <Link href={hrefOf(o)} scroll={false} className="fig font-medium">
                  {o.number}
                </Link>
                {o.duplicateOfId && <Chip tone="warn">Duplicate?</Chip>}
                {o.followUpAt && Date.parse(o.followUpAt) <= now && !isOver(o.status) && (
                  <span title={`Follow up ${day(o.followUpAt)}`} className="text-accent-2">
                    <Icon name="i-clock" size={14} />
                    <span className="sr-only">Follow-up due</span>
                  </span>
                )}
                {o.refundDuePaisa > 0 && (
                  <span title="Refund due" className="text-accent-2">
                    <Icon name="i-wallet" size={14} />
                    <span className="sr-only">Refund due</span>
                  </span>
                )}
              </span>
            </Td>
            <Td className="max-lg:order-1 max-lg:col-start-2">
              {o.customerName}
              <br className="max-lg:hidden" />
              <span className="fig text-muted max-lg:ml-2">{o.phone}</span>
            </Td>
            <Td className="max-2xl:hidden">
              <ViaChip via={o.via} links={o.links.length} />
              {o.ad && (
                <Chip tone="quiet" title={o.ad.campaignName ?? undefined} className="ml-1">
                  Ad
                </Chip>
              )}
            </Td>
            <Td className="max-lg:order-2">
              <StatusChip status={o.status} />
            </Td>
            <Td num>{money(o.totalPaisa)}</Td>
            <Td muted className="whitespace-nowrap max-xl:hidden">
              {ago(o.createdAt)}
            </Td>
          </Tr>
        ))}
      </Table>
      {more && <p className="mt-3 text-sm text-muted">Showing the latest {num(orders.length)}. Search or pick a tab to narrow it down.</p>}
    </>
  );
}

function BulkBar({ ids, clear }: { ids: string[]; clear: () => void }) {
  const [status, setStatus] = useState("");
  const move = useAction((to: OrderStatus) => api.post<{ done: number[]; failed: { id: string; error: string }[] }>("/orders/bulk", { ids, status: to }), {
    refresh: ORDER_DATA,
    done: (r, to) => `${r.done.length} moved to ${statusLabel(to).toLowerCase()}.${r.failed.length ? ` ${r.failed.length} could not: ${r.failed[0].error}` : ""}`,
  });
  const apply = async () => {
    const to = status as OrderStatus;
    if (!to) return toast("Pick the status to move them to.");
    if (isUndone(to) && !(await confirmAction(`Mark ${plural(ids.length, "order")} as ${statusLabel(to).toLowerCase()}?`, { body: "Their items go back into stock.", action: `Mark as ${statusLabel(to).toLowerCase()}`, danger: true }))) return;
    if (await move.run(to)) clear();
  };
  return (
    <div className="sticky top-2 z-10 flex animate-arrive flex-wrap items-center gap-2 rounded-card bg-cotton p-2 pl-4 shadow-lift">
      <strong className="mr-1 text-sm font-medium">
        <span className="fig">{ids.length}</span> selected
      </strong>
      <Select small className="w-auto" aria-label="Change status" placeholder="Change status to…" options={STATUS_OPTIONS} value={status} onChange={(e) => setStatus(e.target.value)} />
      <Button size="sm" busy={move.busy} onClick={apply}>
        Apply
      </Button>
      <PrintButton ids={ids} />
      <Button size="sm" variant="plain" onClick={clear}>
        Clear
      </Button>
    </div>
  );
}
