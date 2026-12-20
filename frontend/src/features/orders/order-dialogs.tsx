"use client";

import { useId, useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { ChipButton } from "@/components/ui/chip";
import { Check, FieldRow, Form, Input, Select, SelectField, TextField } from "@/components/ui/form";
import { Actions, Modal } from "@/components/ui/modal";
import { Note, Overline } from "@/components/ui/page";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { currencySymbol, localDateTime, money, toPaisa, toTaka } from "@/lib/format";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Exchange, Order, Product } from "@/lib/types";
import { AD_PROVIDERS, adLabel, HOLD_REASONS, ORDER_DATA, PAYMENT_METHODS, REFUND_METHODS } from "./status";

interface Props {
  order: Order;
  onClose: () => void;
}

/** Tomorrow at eleven: late enough that people pick up the phone. */
const tomorrow = () => {
  const d = new Date(Date.now() + 86_400_000);
  d.setHours(11, 0, 0, 0);
  return localDateTime(d);
};

export function HoldDialog({ order, onClose }: Props) {
  const [reason, setReason] = useState("");
  const [at, setAt] = useState(tomorrow);
  const list = useId();
  const hold = useAction(() => api.post(`/orders/${order.id}/hold`, { reason: reason.trim(), followUpAt: at ? new Date(at).toISOString() : null }), { refresh: ORDER_DATA, done: `Order ${order.number} is on hold.` });
  return (
    <Modal title={`Put order ${order.number} on hold`} size="sm" onClose={onClose}>
      <Form onSubmit={async () => (await hold.run()) !== undefined && onClose()}>
        <TextField label="Why" list={list} required minLength={2} placeholder={HOLD_REASONS[0]} value={reason} onChange={(e) => setReason(e.target.value)} />
        <datalist id={list}>
          {HOLD_REASONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
        <div className="flex flex-wrap gap-1.5">
          {HOLD_REASONS.slice(0, 4).map((r) => (
            <ChipButton key={r} active={reason === r} onClick={() => setReason(r)}>
              {r}
            </ChipButton>
          ))}
        </div>
        <TextField label="Look at it again" type="datetime-local" help="It shows in the Follow up list on that day" value={at} onChange={(e) => setAt(e.target.value)} />
        <Actions>
          <Button type="submit" busy={hold.busy}>
            Put on hold
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}

export function FollowUpDialog({ order, onClose }: Props) {
  const [at, setAt] = useState(() => (order.followUpAt ? localDateTime(order.followUpAt) : tomorrow()));
  const save = useAction((when: string | null, note?: string) => api.patch(`/orders/${order.id}/follow-up`, { at: when, note }), { refresh: ORDER_DATA, done: (_r, when) => (when ? "Follow-up set." : "Follow-up removed.") });
  return (
    <Modal title={`Follow up order ${order.number}`} size="sm" onClose={onClose}>
      <Form onSubmit={async (v) => (await save.run(new Date(at).toISOString(), v.note || undefined)) !== undefined && onClose()}>
        <TextField label="When" type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} />
        <div className="flex flex-wrap gap-1.5">
          {([["In 3 hours", 3], ["Tomorrow", 24], ["In 3 days", 72]] as const).map(([label, hours]) => (
            <ChipButton key={label} onClick={() => setAt(localDateTime(Date.now() + hours * 3_600_000))}>
              {label}
            </ChipButton>
          ))}
        </div>
        <TextField label="Note" name="note" maxLength={300} placeholder="Call after office hours" />
        <Actions>
          <Button type="submit" busy={save.busy}>
            Save
          </Button>
          {order.followUpAt && (
            <Button variant="plain" onClick={async () => (await save.run(null)) !== undefined && onClose()}>
              Remove the follow-up
            </Button>
          )}
        </Actions>
      </Form>
    </Modal>
  );
}

export function PaymentDialog({ order, onClose }: Props) {
  const save = useAction((v: Record<string, string>) => api.post(`/orders/${order.id}/payments`, { method: v.method, amount: Number(v.amount), transactionId: v.reference || undefined }), { refresh: ORDER_DATA, done: "Payment recorded." });
  return (
    <Modal title={`Record a payment for order ${order.number}`} size="sm" onClose={onClose}>
      <Form onSubmit={async (v) => (await save.run(v)) !== undefined && onClose()}>
        <FieldRow>
          <TextField label={`Amount ${currencySymbol().trim()}`} name="amount" type="number" step="0.01" min="0.01" inputClassName="fig" required defaultValue={toTaka(order.duePaisa)} />
          <SelectField label="How" name="method" options={PAYMENT_METHODS} />
        </FieldRow>
        <TextField label="Transaction ID" name="reference" placeholder="Optional" inputClassName="fig" />
        <Actions>
          <Button type="submit" busy={save.busy}>
            Record
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}

export interface AdChoice {
  provider: string;
  campaignId: string | null;
  campaignName: string;
}
export function AdDialog({ order, onClose }: Props) {
  const { can, flag } = useSession();
  const report = useApi<{ choices: AdChoice[] }>(can("reports") && flag("seeProfit") ? "/reports/ads-sales" : null);
  const choices = report.data?.choices ?? [];
  const list = useId();
  const save = useAction((ad: AdChoice | { provider: string; campaignId: null; campaignName: null } | null) => api.patch(`/orders/${order.id}/ad`, ad), { refresh: ["orders", "reports"], done: "Saved." });
  return (
    <Modal title={`Which ad brought order ${order.number}?`} onClose={onClose}>
      <Form
        onSubmit={async (v) => {
          const hit = choices.find((c) => c.campaignName === v.campaign && (!v.provider || c.provider === v.provider));
          const ad = v.provider ? ({ provider: v.provider, campaignName: v.campaign || null, campaignId: hit?.campaignId ?? null } as AdChoice) : null;
          if ((await save.run(ad)) !== undefined) onClose();
        }}
      >
        <Note>Orders from your website are tagged from the ad link automatically, and chat orders from the ad the customer tapped. Set it by hand for phone and walk-in orders.</Note>
        <SelectField label="Ad platform" name="provider" placeholder="Not from an ad" options={AD_PROVIDERS} defaultValue={order.ad?.provider ?? ""} />
        <TextField label="Campaign" name="campaign" list={list} placeholder={choices.length ? "Pick or type the campaign" : "Campaign name"} defaultValue={order.ad?.campaignName ?? ""} />
        <datalist id={list}>
          {choices.map((c) => (
            <option key={`${c.provider}:${c.campaignId}:${c.campaignName}`} value={c.campaignName} label={adLabel(c.provider)} />
          ))}
        </datalist>
        <Actions>
          <Button type="submit" busy={save.busy}>
            Save
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}

const REFUND_REASONS = ["Damaged product", "Wrong item sent", "Customer returned it", "Delivery charge paid twice", "Order cancelled after payment"];
export function RefundDialog({ order, onClose }: Props) {
  const list = useId();
  const promised = order.refunds.filter((f) => f.status !== "CANCELLED").reduce((n, f) => n + f.amountPaisa, 0);
  const left = Math.max(0, order.paidPaisa - promised);
  const save = useAction((v: Record<string, string>) => api.post("/refunds", { orderId: order.id, amount: Number(v.amount), reason: v.reason, method: v.method || undefined }), { refresh: ORDER_DATA, done: "Refund added to Refund due." });
  return (
    <Modal title={`Refund for order ${order.number}`} size="sm" onClose={onClose}>
      <Form onSubmit={async (v) => (await save.run(v)) !== undefined && onClose()}>
        <FieldRow>
          <TextField label={`Amount ${currencySymbol().trim()}`} name="amount" type="number" step="0.01" min="0.01" inputClassName="fig" required defaultValue={left ? toTaka(left) : ""} />
          <SelectField label="Pay back by" name="method" placeholder="Decide later" options={REFUND_METHODS} />
        </FieldRow>
        <TextField label="Reason" name="reason" required minLength={2} list={list} placeholder={REFUND_REASONS[0]} />
        <datalist id={list}>
          {REFUND_REASONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
        <Note>It goes on the Refund due list until you mark it paid.</Note>
        <Actions>
          <Button type="submit" busy={save.busy}>
            Add refund
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}

export function PayRefundDialog({ refund, onClose }: { refund: { id: string; amountPaisa: number; method?: string | null }; onClose: () => void }) {
  const pay = useAction((v: Record<string, string>) => api.post(`/refunds/${refund.id}/pay`, { method: v.method, reference: v.reference || undefined }), { refresh: ORDER_DATA, done: "Refund paid." });
  return (
    <Modal title={`Pay back ${money(refund.amountPaisa)}`} size="sm" onClose={onClose}>
      <Form onSubmit={async (v) => (await pay.run(v)) !== undefined && onClose()}>
        <SelectField label="Paid by" name="method" options={REFUND_METHODS} defaultValue={refund.method ?? undefined} />
        <TextField label="Transaction ID" name="reference" placeholder="Optional" inputClassName="fig" />
        <Actions>
          <Button type="submit" busy={pay.busy}>
            Mark paid
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}

const EXCHANGE_REASONS = ["Wrong size", "Different colour", "Damaged", "Customer changed their mind"];
export function ExchangeDialog({ order, onClose }: Props) {
  const products = useApi<Product[]>("/products?active=true");
  const list = useId();
  /** Order item id -> how many come back. Not in the record: it stays with the customer. */
  const [back, setBack] = useState<Record<string, number>>({});
  const [out, setOut] = useState<{ productId: string; quantity: number }[]>([]);
  const [choice, setChoice] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [delivery, setDelivery] = useState("0");
  const productOf = (id: string) => products.data?.find((p) => p.id === id);

  const backTotal = order.items.reduce((n, i) => n + i.unitPricePaisa * (back[i.id] ?? 0), 0);
  const outTotal = out.reduce((n, l) => n + (productOf(l.productId)?.pricePaisa ?? 0) * l.quantity, 0);
  const charge = toPaisa(delivery || 0) || 0;
  const diff = outTotal - backTotal;
  const outcome = diff > 0 ? `customer pays ${money(diff + charge)}` : diff < 0 ? `refund ${money(-diff)}${charge ? `, customer pays delivery ${money(charge)}` : ""}` : charge ? `customer pays delivery ${money(charge)}` : "same price";

  const open = useAction(
    (reason: string) =>
      api.post<Exchange>(`/orders/${order.id}/exchanges`, {
        returnItems: Object.entries(back).map(([orderItemId, q]) => ({ orderItemId, quantity: q })),
        newItems: out,
        reason: reason || undefined,
        deliveryChargeTaka: charge / 100,
      }),
    { refresh: ORDER_DATA, done: (x) => `Exchange ${x.number} opened.${x.priceDiffPaisa < 0 ? " The difference is on Refund due." : ""}` },
  );

  return (
    <Modal title={`Exchange for order ${order.number}`} size="lg" onClose={onClose}>
      <Form
        onSubmit={async (v) => {
          if (!Object.keys(back).length && !out.length) return toast("Pick what comes back or what goes out.");
          if ((await open.run(v.reason)) !== undefined) onClose();
        }}
      >
        <Overline>What comes back</Overline>
        <ul className="grid gap-2">
          {order.items.map((i) => (
            <li key={i.id} className="flex items-center gap-2">
              <Check
                className="min-w-0 flex-1"
                checked={i.id in back}
                onChange={(e) => setBack((b) => (e.target.checked ? { ...b, [i.id]: i.quantity } : Object.fromEntries(Object.entries(b).filter(([id]) => id !== i.id))))}
              >
                {i.name} <span className="text-muted">{money(i.unitPricePaisa)} each</span>
              </Check>
              <Input aria-label={`How many of ${i.name}`} type="number" min={1} max={i.quantity} className="fig w-18" disabled={!(i.id in back)} value={back[i.id] ?? i.quantity} onChange={(e) => setBack((b) => ({ ...b, [i.id]: Math.min(i.quantity, Math.max(1, Number(e.target.value) || 1)) }))} />
            </li>
          ))}
        </ul>
        <Overline>What goes out instead</Overline>
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="Product" className="min-w-0 flex-[1_1_14rem]" placeholder="Pick a product" value={choice} onChange={(e) => setChoice(e.target.value)} options={products.data?.map((p) => [p.id, `${p.name} (${p.stock} in stock)`])} />
          <Input aria-label="Quantity" type="number" min={1} className="fig w-18" value={quantity} onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))} />
          <Button
            variant="quiet"
            size="sm"
            onClick={() => {
              if (!choice) return toast("Pick a product.");
              setOut((o) => [...o.filter((l) => l.productId !== choice), { productId: choice, quantity }]);
              setChoice("");
              setQuantity(1);
            }}
          >
            Add
          </Button>
        </div>
        {out.length > 0 && (
          <ul className="grid gap-1 text-sm">
            {out.map((l) => (
              <li key={l.productId} className="flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  {l.quantity} × {productOf(l.productId)?.name ?? "Product"}
                </span>
                <span className="fig">{money((productOf(l.productId)?.pricePaisa ?? 0) * l.quantity)}</span>
                <IconButton icon="i-x" size={14} label="Remove" onClick={() => setOut((o) => o.filter((x) => x.productId !== l.productId))} />
              </li>
            ))}
          </ul>
        )}
        <FieldRow>
          <TextField label={`Delivery charge ${currencySymbol().trim()}`} inputMode="decimal" inputClassName="fig" value={delivery} onChange={(e) => setDelivery(e.target.value.trim())} />
          <TextField label="Reason" name="reason" list={list} placeholder={EXCHANGE_REASONS[0]} />
        </FieldRow>
        <datalist id={list}>
          {EXCHANGE_REASONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
        <p className="rounded-input bg-paper-2 px-3 py-2 text-sm" aria-live="polite">
          Back <span className="fig">{money(backTotal)}</span> · Out <span className="fig">{money(outTotal)}</span> · <strong className="font-medium">{outcome}</strong>
        </p>
        <Actions>
          <Button type="submit" busy={open.busy}>
            Open exchange
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}
