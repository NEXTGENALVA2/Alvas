"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { askText, confirmAction } from "@/components/ui/confirm";
import { api } from "@/lib/api";
import { day, money } from "@/lib/format";
import { useAction } from "@/lib/query";
import type { Exchange, Refund } from "@/lib/types";
import { PayRefundDialog } from "./order-dialogs";
import { EXCHANGE_LABEL, EXCHANGE_NEXT, exchangeTone, methodLabel, ORDER_DATA, REFUND_LABEL, refundTone } from "./status";

export const itemsText = (items: { name: string; quantity: number }[] | null) => items?.map((i) => `${i.quantity} × ${i.name}`).join(", ") || "nothing";

/** Move an exchange on to its next step, or call it off. */
export function ExchangeActions({ exchange: x, cancel = true }: { exchange: Pick<Exchange, "id" | "status">; cancel?: boolean }) {
  const save = useAction((status: Exchange["status"], trackingCode?: string) => api.patch(`/exchanges/${x.id}`, { status, ...(trackingCode ? { trackingCode } : {}) }), {
    refresh: ORDER_DATA,
    done: (_r, status) => (status === "RECEIVED" ? "Old items are back in stock." : status === "CANCELLED" ? "Exchange cancelled." : "Exchange updated."),
  });
  const next = EXCHANGE_NEXT[x.status];
  if (!next) return null;
  const go = async () => {
    if (next[0] !== "SENT") return void save.run(next[0]);
    const code = await askText("New items sent", "Tracking number", { placeholder: "Optional", required: false, action: "Mark sent" });
    if (code !== null) void save.run("SENT", code);
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button size="sm" variant="quiet" busy={save.busy} onClick={go}>
        {next[1]}
      </Button>
      {cancel && (
        <Button size="sm" variant="plain" disabled={save.busy} onClick={async () => (await confirmAction("Cancel this exchange?", { body: "New items go back into stock.", action: "Cancel the exchange", danger: true })) && save.run("CANCELLED")}>
          Cancel
        </Button>
      )}
    </div>
  );
}

export function RefundActions({ refund }: { refund: Pick<Refund, "id" | "amountPaisa" | "status" | "method"> }) {
  const [paying, setPaying] = useState(false);
  const cancel = useAction(() => api.post(`/refunds/${refund.id}/cancel`), { refresh: ORDER_DATA, done: "Refund cancelled." });
  if (refund.status !== "DUE") return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button size="sm" variant="quiet" onClick={() => setPaying(true)}>
        Mark paid
      </Button>
      <Button size="sm" variant="plain" busy={cancel.busy} onClick={async () => (await confirmAction("Cancel this refund?", { body: "Nothing will be owed to the customer.", action: "Cancel the refund", danger: true })) && cancel.run()}>
        Cancel
      </Button>
      {paying && <PayRefundDialog refund={refund} onClose={() => setPaying(false)} />}
    </div>
  );
}

const item = "grid gap-1.5 rounded-card bg-cotton p-3 text-sm shadow-edge";

export function ExchangeItem({ exchange: x, editable }: { exchange: Exchange; editable: boolean }) {
  const diff = x.priceDiffPaisa;
  return (
    <li className={item}>
      <div className="flex items-center justify-between gap-2">
        <strong className="font-medium">Exchange {x.number}</strong>
        <Chip tone={exchangeTone(x.status)}>{EXCHANGE_LABEL[x.status]}</Chip>
      </div>
      <p>
        Back: {itemsText(x.returnItems)}
        <br />
        Out: {itemsText(x.newItems)}
      </p>
      <p className="text-xs text-muted">
        {diff > 0 ? `Customer pays ${money(diff)} more` : diff < 0 ? `Refund ${money(-diff)} to the customer` : "Same price"}
        {x.deliveryChargePaisa ? `, delivery ${money(x.deliveryChargePaisa)}` : ""}
        {x.reason ? ` · ${x.reason}` : ""}
        {x.trackingCode && (
          <>
            {" "}
            · tracking <span className="fig">{x.trackingCode}</span>
          </>
        )}
      </p>
      {editable && <ExchangeActions exchange={x} />}
    </li>
  );
}

export function RefundItem({ refund: f, editable }: { refund: Refund; editable: boolean }) {
  return (
    <li className={item}>
      <div className="flex items-center justify-between gap-2">
        <strong className="fig font-medium">{money(f.amountPaisa)}</strong>
        <Chip tone={refundTone(f.status)}>{REFUND_LABEL[f.status]}</Chip>
      </div>
      <p className="text-xs text-muted">
        {f.reason}
        {f.status === "PAID" && (
          <>
            {" "}
            · {methodLabel(f.method)} {f.reference && <span className="fig">{f.reference}</span>}, {day(f.paidAt)}
          </>
        )}
      </p>
      {editable && <RefundActions refund={f} />}
    </li>
  );
}
