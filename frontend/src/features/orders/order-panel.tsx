"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button, ButtonLink, TextButton } from "@/components/ui/button";
import { askText, confirmAction } from "@/components/ui/confirm";
import { Select } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Loaded } from "@/components/ui/loaded";
import { Alert, Empty, SectionHead } from "@/components/ui/page";
import { toast } from "@/components/ui/toast";
import { useDial } from "@/features/calls/use-dial";
import { api, withQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago, money, plural, stamp } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Order, OrderStatus, Via } from "@/lib/types";
import { ExchangeItem, RefundItem } from "./aftersale";
import { OrderChats } from "./links";
import { AdDialog, ExchangeDialog, FollowUpDialog, HoldDialog, PaymentDialog, RefundDialog } from "./order-dialogs";
import { useOrderList } from "./order-list";
import { PrintButton } from "./print-size";
import { adLabel, isOver, isUndone, NEXT_STEP, ORDER_DATA, paymentModeLabel, STATUS_OPTIONS, StatusChip, statusLabel, VIA_OPTIONS, viaLabel } from "./status";

type Dialog = "hold" | "follow-up" | "payment" | "ad" | "refund" | "exchange" | null;
const EXCHANGEABLE: OrderStatus[] = ["CONFIRMED", "PACKING", "PICKUP_BOOKED", "IN_TRANSIT", "DELIVERED"];

/** What the panel shows when the address names no order: the newest one on the list. */
export function NewestOrder() {
  const { query } = useOrderList();
  const first = query.data?.items[0];
  if (first) return <OrderPanel id={String(first.number)} />;
  return query.data ? <Empty title="Pick an order">Its items, payment, courier, chats and history show here.</Empty> : null;
}

export function OrderPanel({ id }: { id: string }) {
  const order = useApi<Order>(`/orders/${encodeURIComponent(id)}`);
  return <Loaded query={order}>{(o) => <OrderDetails key={o.id} order={o} />}</Loaded>;
}

function OrderDetails({ order: o }: { order: Order }) {
  const { can, flag } = useSession();
  const dial = useDial();
  const editable = can("orders", "edit");
  const ended = isOver(o.status);
  const [dialog, setDialog] = useState<Dialog>(null);
  const now = useNow(60_000);
  const followUp = o.followUpAt ? Date.parse(o.followUpAt) : null;
  const next = NEXT_STEP[o.status];
  const chatId = o.conversationId ?? o.links[0]?.conversationId;
  const owes = o.duePaisa > 0 && !isUndone(o.status);

  const move = useAction((status: OrderStatus, note?: string) => api.patch(`/orders/${o.id}/status`, { status, note }), { refresh: ORDER_DATA, done: (_r, s) => `Order ${o.number}: ${statusLabel(s).toLowerCase()}.` });
  const quick = useAction((run: () => Promise<unknown>, _done: string) => run(), { refresh: ORDER_DATA, done: (_r, _f, message) => message });
  const setStatus = async (status: OrderStatus) => {
    if (status === o.status) return;
    if (status === "ON_HOLD") return setDialog("hold");
    if (isUndone(status)) {
      const word = statusLabel(status).toLowerCase();
      const ok = await confirmAction(`Mark order ${o.number} as ${word}?`, { body: `Its items go back into stock${o.paidPaisa ? ", and the paid amount is added to Refund due" : ""}.`, action: `Mark as ${word}`, danger: true });
      if (!ok) return;
    }
    void move.run(status);
  };
  const payLink = useAction(
    async () => {
      const link = await api.post<{ url: string; message: string }>(`/orders/${o.id}/payment-link`);
      if (o.conversationId) {
        await api.post(`/conversations/${o.conversationId}/messages`, { text: link.message, idempotencyKey: crypto.randomUUID() });
        return `Payment link sent to ${o.customerName} in the chat.`;
      }
      await navigator.clipboard.writeText(link.url);
      return "Payment link copied. Paste it to the customer.";
    },
    { refresh: ["conversations"], done: (message) => message },
  );
  const confirmCall = useAction(() => api.post<{ provider: string }>(`/orders/${o.id}/confirm-call`), { refresh: ["calls"], done: (c) => (c.provider === "demo" ? "Demo call placed. Answer it in Call center, Auto calls." : `Calling ${o.customerName} now.`) });

  return (
    <div className="grid gap-4">
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-xl">
          Order <span className="fig">{o.number}</span>
        </h2>
        <StatusChip status={o.status} />
      </header>

      {o.duplicateOfId && (
        <Alert
          icon="i-copy"
          title="Looks like a repeat order"
          actions={
            editable && (
              <>
                <Button size="sm" variant="quiet" busy={quick.busy} onClick={() => quick.run(() => api.post(`/orders/${o.id}/not-duplicate`), "Marked as a separate order.")}>
                  Not a duplicate
                </Button>
                <Button size="sm" variant="plain" onClick={async () => (await confirmAction(`Cancel order ${o.number} as a duplicate?`, { action: "Cancel the order", danger: true })) && move.run("CANCELLED", "Duplicate order")}>
                  Cancel this one
                </Button>
              </>
            )
          }
        >
          <DuplicateOf id={o.duplicateOfId} />
        </Alert>
      )}
      {o.status === "ON_HOLD" && (
        <Alert tone="hold" icon="i-pause" title={`On hold${o.holdReason ? `: ${o.holdReason}` : ""}`}>
          {followUp && `Look at it again on ${stamp(followUp)}.`}
        </Alert>
      )}
      {followUp && !ended && o.status !== "ON_HOLD" && (
        <Alert
          tone={followUp <= now ? "warn" : "ok"}
          icon="i-clock"
          title={`Follow up ${followUp <= now ? "due" : "on"} ${stamp(followUp)}`}
          actions={
            editable && (
              <Button size="sm" variant="quiet" busy={quick.busy} onClick={() => quick.run(() => api.patch(`/orders/${o.id}/follow-up`, { at: null }), "Follow-up done.")}>
                Done
              </Button>
            )
          }
        />
      )}
      {o.refundDuePaisa > 0 && (
        <Alert icon="i-wallet" title={`${money(o.refundDuePaisa)} refund due to the customer`}>
          Pay it below, then it leaves the Refund due list.
        </Alert>
      )}

      {editable && !ended && (
        <div className="flex flex-wrap items-center gap-2">
          {next && (
            <Button size="sm" busy={move.busy} onClick={() => setStatus(next[0])}>
              {next[1]}
            </Button>
          )}
          <Select small className="w-auto" aria-label="Status" options={STATUS_OPTIONS} value={o.status} disabled={move.busy} onChange={(e) => setStatus(e.target.value as OrderStatus)} />
          {o.status !== "ON_HOLD" && (
            <Button size="sm" variant="quiet" icon="i-pause" onClick={() => setDialog("hold")}>
              Hold
            </Button>
          )}
          <Button size="sm" variant="plain" icon="i-clock" onClick={() => setDialog("follow-up")}>
            Follow up
          </Button>
        </div>
      )}

      {o.phone && can("customers") && <CustomerRisk phone={o.phone} editable={can("customers", "edit")} />}

      <Slip order={o} />
      {flag("seeProfit") && o.costKnown && (
        <p className="-mt-2 text-xs text-muted">
          Profit {money(o.profitPaisa)}
          {o.marginPct != null && ` (${o.marginPct}% margin)`}
        </p>
      )}

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm [&_dt]:text-muted">
        <dt>Customer</dt>
        <dd>
          {o.customerName}
          {o.phone && (
            <span className="flex items-center gap-2">
              <a className="fig" href={`tel:${o.phone}`}>
                {o.phone}
              </a>
              {can("calls", "edit") && <TextButton onClick={() => dial(o.phone, o.contactId, o.customerName)}>Call</TextButton>}
            </span>
          )}
        </dd>
        <dt>Deliver to</dt>
        <dd className="wrap-anywhere">{o.address || "–"}</dd>
        <dt>Payment</dt>
        <dd>
          {paymentModeLabel(o.paymentMode)}, {o.paymentStatus.toLowerCase()}
        </dd>
        <dt>Came from</dt>
        <dd>{editable ? <Select small className="w-auto" aria-label="Came from" options={VIA_OPTIONS} value={o.via} disabled={quick.busy} onChange={(e) => quick.run(() => api.patch(`/orders/${o.id}/origin`, { origin: e.target.value as Via }), "Saved.")} /> : viaLabel(o.via)}</dd>
        <dt>Ad</dt>
        <dd>
          {o.ad ? adLabel(o.ad.provider) : <span className="text-muted">Not from a known ad</span>} {editable && <TextButton onClick={() => setDialog("ad")}>{o.ad ? "Change" : "Set"}</TextButton>}
          {o.ad?.campaignName && <span className="block text-xs text-muted">{o.ad.campaignName}</span>}
        </dd>
        <dt>Courier</dt>
        <dd>
          {o.trackingCode ? (
            <>
              {o.courierName ?? o.courier}, <span className="fig">{o.trackingCode}</span>
            </>
          ) : o.source === "POS" ? (
            "Sold at the counter"
          ) : (
            <span className="text-muted">Not booked</span>
          )}
        </dd>
        {o.externalRef && (
          <>
            <dt>Imported</dt>
            <dd className="fig">{o.externalRef}</dd>
          </>
        )}
        {o.note && (
          <>
            <dt>Note</dt>
            <dd className="wrap-anywhere">{o.note}</dd>
          </>
        )}
      </dl>

      {editable && !o.trackingCode && o.source !== "POS" && !ended && <BookCourier order={o} />}
      <div className="flex flex-wrap items-center gap-2">
        <PrintButton ids={[o.id]} />
        {editable && o.phone && !ended && can("calls", "edit") && (
          <Button size="sm" variant="quiet" icon="i-phone" busy={confirmCall.busy} title="An automatic call asks the customer to press 1 to confirm or 2 to cancel" onClick={() => confirmCall.run()}>
            Confirmation call
          </Button>
        )}
        {chatId && can("inbox") && (
          <ButtonLink size="sm" variant="plain" href={`/messages/${chatId}`}>
            Open the chat
          </ButtonLink>
        )}
      </div>
      {editable && owes && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="quiet" busy={payLink.busy} onClick={() => payLink.run()}>
            Send payment link
          </Button>
          <Button size="sm" variant="plain" onClick={() => setDialog("payment")}>
            Record a payment
          </Button>
        </div>
      )}

      {(o.exchanges.length > 0 || (editable && EXCHANGEABLE.includes(o.status))) && (
        <Section
          title="Exchanges"
          action={
            editable &&
            o.status !== "CANCELLED" && (
              <Button size="sm" variant="plain" icon="i-swap" onClick={() => setDialog("exchange")}>
                Open an exchange
              </Button>
            )
          }
        >
          {o.exchanges.length ? (
            <ul className="grid gap-2">
              {o.exchanges.map((x) => (
                <ExchangeItem key={x.id} exchange={x} editable={editable} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Customer wants a different size or colour? Open an exchange. You can open more than one for the same order.</p>
          )}
        </Section>
      )}
      {(o.refunds.length > 0 || (editable && o.paidPaisa > 0)) && (
        <Section
          title="Refunds"
          action={
            editable && (
              <Button size="sm" variant="plain" icon="i-wallet" onClick={() => setDialog("refund")}>
                Add a refund
              </Button>
            )
          }
        >
          {o.refunds.length ? (
            <ul className="grid gap-2">
              {o.refunds.map((f) => (
                <RefundItem key={f.id} refund={f} editable={editable} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Nothing refunded.</p>
          )}
        </Section>
      )}

      {can("inbox") && <OrderChats order={o} editable={editable} />}

      <Section title="History">
        <ol className="grid gap-2 text-sm">
          {[...o.timeline]
            .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
            .map((e, i) => (
              <li key={i} className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-2">
                <Icon name={isUndone(e.status) ? "i-alert" : "i-check"} size={16} className="mt-0.5 text-ink-2" />
                <span>
                  {e.note || statusLabel(e.status)}
                  {e.by && e.by !== "SYSTEM" && e.by !== "HUMAN" && <span className="text-muted"> by the {e.by.toLowerCase()}</span>}
                </span>
                <span className="text-xs whitespace-nowrap text-muted">{stamp(e.at)}</span>
              </li>
            ))}
        </ol>
      </Section>

      {dialog === "hold" && <HoldDialog order={o} onClose={() => setDialog(null)} />}
      {dialog === "follow-up" && <FollowUpDialog order={o} onClose={() => setDialog(null)} />}
      {dialog === "payment" && <PaymentDialog order={o} onClose={() => setDialog(null)} />}
      {dialog === "ad" && <AdDialog order={o} onClose={() => setDialog(null)} />}
      {dialog === "refund" && <RefundDialog order={o} onClose={() => setDialog(null)} />}
      {dialog === "exchange" && <ExchangeDialog order={o} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-2 border-t border-rule pt-4">
      <SectionHead title={title} as="h3" actions={action} />
      {children}
    </section>
  );
}

/** The order written out like a paper slip. */
function Slip({ order: o }: { order: Order }) {
  const line = "flex justify-between gap-4 py-1.5";
  return (
    <div className="rounded-card surface-cotton px-4 py-2 text-sm shadow-stock">
      {o.items.map((i) => (
        <div key={i.id} className={line}>
          <span>
            {i.name}
            {i.quantity > 1 && <span className="text-muted"> x{i.quantity}</span>}
          </span>
          <span className="fig">{money(i.quantity * i.unitPricePaisa)}</span>
        </div>
      ))}
      {o.discountPaisa > 0 && (
        <div className={line}>
          <span>Discount</span>
          <span className="fig">{money(-o.discountPaisa)}</span>
        </div>
      )}
      <div className={line}>
        <span>Delivery</span>
        <span className="fig">{money(o.deliveryChargePaisa)}</span>
      </div>
      {o.taxPaisa > 0 && (
        <div className={line}>
          <span>Tax</span>
          <span className="fig">{money(o.taxPaisa)}</span>
        </div>
      )}
      <div className={cn(line, "border-t border-rule-2 font-semibold")}>
        <span>Total</span>
        <span className="fig">{money(o.totalPaisa)}</span>
      </div>
      {o.paidPaisa > 0 && (
        <div className={line}>
          <span>Paid</span>
          <span className="fig">{money(o.paidPaisa)}</span>
        </div>
      )}
      {o.duePaisa > 0 && !isUndone(o.status) && (
        <div className={cn(line, "font-semibold")}>
          <span>{o.source === "POS" ? "Due" : "To collect"}</span>
          <span className="fig">{money(o.duePaisa)}</span>
        </div>
      )}
    </div>
  );
}

function DuplicateOf({ id }: { id: string }) {
  const { data: d } = useApi<Order>(`/orders/${id}`);
  if (!d) return <>The same phone ordered shortly before. Check before you ship twice.</>;
  return (
    <>
      {d.customerName} already has order{" "}
      <Link href={`/orders/${d.number}`} scroll={false} className="fig">
        {d.number}
      </Link>{" "}
      ({statusLabel(d.status).toLowerCase()}, {money(d.totalPaisa)}) from {ago(d.createdAt)}. Check before you ship twice.
    </>
  );
}

interface Risk {
  orders: number;
  delivered: number;
  returned: number;
  cancelled: number;
  successRate: number | null;
  blocked: { id: string } | null;
  allowed: { id: string } | null;
}
/** How this phone number behaved before, to look at before sending a cash-on-delivery parcel. */
function CustomerRisk({ phone, editable }: { phone: string; editable: boolean }) {
  const { data: k } = useApi<Risk | null>(withQuery("/lists/check", { phone }));
  const add = useAction((list: "block" | "allow", reason: string) => api.post("/lists", { list, kind: "phone", value: phone, reason: reason || undefined }), { refresh: ["lists"], done: (_r, list) => (list === "block" ? "Number blocked. It can't order from your website." : "Number added to the allow list.") });
  const remove = useAction((id: string) => api.del(`/lists/${id}`), { refresh: ["lists"], done: "Unblocked." });
  if (!k?.orders && !k?.blocked && !k?.allowed) return null;
  const earlier = Math.max(0, k.orders - 1);
  const rate = k.successRate;
  const bad = k.blocked || (rate !== null && rate < 60);
  const ask = async (list: "block" | "allow") => {
    const reason = await askText(list === "block" ? "Block this number" : "Add to the allow list", list === "block" ? "Why? Your team sees this." : "Note", { initial: list === "block" ? "Fake orders" : "Trusted customer", required: false, action: list === "block" ? "Block" : "Allow" });
    if (reason !== null) void add.run(list, reason);
  };
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border-l-3 bg-cotton px-3 py-2 text-sm shadow-edge", bad ? "border-error" : rate !== null && rate < 85 ? "border-accent" : "border-success")}>
      <div className="min-w-0 flex-[1_1_12rem]">
        <strong className="font-medium">{k.blocked ? "Blocked number" : k.allowed ? "On the allow list" : earlier ? plural(earlier, "earlier order") : "First order from this number"}</strong>
        {earlier > 0 && (
          <span className="block text-xs text-muted">
            {k.delivered} delivered · {k.returned} returned · {k.cancelled} cancelled
            {rate !== null && (
              <>
                {" "}
                · <span className="fig">{rate}%</span> received
              </>
            )}
          </span>
        )}
      </div>
      {editable && (
        <div className="flex gap-1">
          {k.blocked ? (
            <Button size="sm" variant="plain" busy={remove.busy} onClick={() => k.blocked && remove.run(k.blocked.id)}>
              Unblock
            </Button>
          ) : (
            <Button size="sm" variant="plain" busy={add.busy} onClick={() => ask("block")}>
              Block
            </Button>
          )}
          {!k.allowed && (
            <Button size="sm" variant="plain" busy={add.busy} onClick={() => ask("allow")}>
              Allow
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

interface CourierAccount {
  provider: string;
  name: string;
  active: boolean;
  isDefault: boolean;
  credentials: Record<string, string>;
}
function BookCourier({ order: o }: { order: Order }) {
  const couriers = useApi<CourierAccount[]>("/couriers", { staleTime: 60_000 });
  const [choice, setChoice] = useState("");
  const active = couriers.data?.filter((c) => c.active) ?? [];
  const provider = choice || active.find((c) => c.isDefault)?.provider || active[0]?.provider || "";
  const book = useAction((trackingCode?: string) => api.post(`/orders/${o.id}/book-courier`, { provider: provider || undefined, trackingCode }), { refresh: ORDER_DATA, done: `Courier booked for order ${o.number}.` });
  const start = async () => {
    if (provider !== "manual") return void book.run();
    const code = await askText("Book the courier", "Tracking number from the courier", { action: "Book" });
    if (code) void book.run(code);
    else if (code === "") toast("Type the tracking number.");
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select small className="w-auto max-w-52" aria-label="Courier" value={provider} onChange={(e) => setChoice(e.target.value)} options={active.length ? active.map((c) => [c.provider, c.provider === "manual" ? c.credentials.courierName || c.name : c.name]) : [["", couriers.data ? "No courier connected" : "Loading…"]]} />
      <Button size="sm" icon="i-truck" busy={book.busy} disabled={!active.length} onClick={start}>
        Book courier
      </Button>
    </div>
  );
}
