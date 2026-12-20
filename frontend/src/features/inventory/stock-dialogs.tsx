"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldRow, Form, Segmented, SelectField, TextField } from "@/components/ui/form";
import { Actions, Modal } from "@/components/ui/modal";
import { toast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { num } from "@/lib/format";
import { useAction } from "@/lib/query";
import type { Outlet, StockLevels } from "@/lib/types";
import { STOCK_DATA, STOCK_REASONS } from "./stock";

/** One thing that can be counted: a product, or one of its options. */
export interface StockItem {
  productId: string;
  variantId: string | null;
  name: string;
  levels: StockLevels;
}

/** Move units from one outlet to another. */
export function TransferDialog({ item, outlets, onClose }: { item: StockItem; outlets: Outlet[]; onClose: () => void }) {
  const [from, setFrom] = useState(() => (outlets.find((o) => (item.levels[o.id] ?? 0) > 0) ?? outlets[0])?.id ?? "");
  const move = useAction((v: Record<string, string>) => api.post("/stock/transfer", { productId: item.productId, variantId: item.variantId, from, to: v.to, quantity: Number(v.quantity), note: v.note || undefined }), { refresh: STOCK_DATA, done: "Stock moved." });
  return (
    <Modal title={`Move ${item.name}`} size="sm" onClose={onClose}>
      <Form onSubmit={async (v) => (await move.run(v)) !== undefined && onClose()}>
        <FieldRow>
          <SelectField label="From" value={from} onChange={(e) => setFrom(e.target.value)} options={outlets.map((o) => [o.id, `${o.name} (${num(item.levels[o.id])})`])} />
          <SelectField key={from} label="To" name="to" options={outlets.filter((o) => o.id !== from && o.active).map((o) => [o.id, o.name])} />
        </FieldRow>
        <FieldRow>
          <TextField label="How many" name="quantity" type="number" min={1} max={item.levels[from] || undefined} defaultValue={1} required />
          <TextField label="Note" name="note" placeholder="Optional" />
        </FieldRow>
        <Actions>
          <Button type="submit" busy={move.busy}>
            Move
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}

/** Set the number counted at one outlet, or add and take away. */
export function CountDialog({ item, outlet, onClose }: { item: StockItem; outlet: Outlet; onClose: () => void }) {
  const have = item.levels[outlet.id] ?? 0;
  const [how, setHow] = useState<"change" | "count">("change");
  const save = useAction(
    (value: number, reason: string) => api.post("/stock/adjust", { productId: item.productId, variantId: item.variantId, locationId: outlet.id, ...(how === "count" ? { count: Math.max(0, value) } : { change: value }), reason: reason || undefined }),
    { refresh: STOCK_DATA, done: "Stock saved." },
  );
  return (
    <Modal title={`${item.name} at ${outlet.name}`} size="sm" onClose={onClose}>
      <p className="text-sm">
        Now: <strong className="fig">{num(have)}</strong>
      </p>
      <Segmented
        label="How"
        small
        value={how}
        onChange={setHow}
        options={[
          ["change", "Add or remove"],
          ["count", "Set the counted number"],
        ]}
      />
      <Form
        onSubmit={async (v) => {
          const value = Number(v.value);
          if (how === "change" && !value) return toast("Type how many came in (10) or went out (-2).");
          if ((await save.run(value, v.reason)) !== undefined) onClose();
        }}
      >
        <FieldRow>
          <TextField key={how} label={how === "count" ? "Counted" : "Change"} name="value" type="number" step={1} min={how === "count" ? 0 : -have} required autoFocus defaultValue={how === "count" ? have : ""} placeholder={how === "change" ? "10 or -2" : undefined} />
          <SelectField label="Why" name="reason" defaultValue={how === "count" ? "Counted, correcting" : "Goods received"} key={`why-${how}`} options={STOCK_REASONS.map((r) => [r, r])} />
        </FieldRow>
        <Actions>
          <Button type="submit" busy={save.busy}>
            Save
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}
