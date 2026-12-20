"use client";

import { useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { FieldRow, Form, Input, Select, SelectField, TextareaField, TextField } from "@/components/ui/form";
import { Actions, Modal } from "@/components/ui/modal";
import { Note } from "@/components/ui/page";
import { toast } from "@/components/ui/toast";
import { usePlatforms } from "@/features/channels/platforms";
import { api } from "@/lib/api";
import { currencySymbol, money, toPaisa } from "@/lib/format";
import { useAction, useApi } from "@/lib/query";
import type { Conversation, Order, Product } from "@/lib/types";
import { ORDER_DATA, PAYMENT_MODES } from "./status";

const ORIGINS = [
  ["phone", "Phone call"],
  ["manual", "Walk-in or other"],
  ["comment", "Comment on a post"],
  ["chat", "Chat (attach the chat later)"],
] as const;

interface Line {
  key: number;
  productId: string;
  quantity: number;
}

/** A new order, typed in by the team. Opened from a chat, it is attached to that chat. */
export function NewOrderDialog({ conversation: chat, onClose, onDone }: { conversation?: Conversation; onClose: () => void; onDone?: (order: Order) => void }) {
  const products = useApi<Product[]>("/products?active=true");
  const { labelOf } = usePlatforms();
  const inStock = products.data?.filter((p) => p.stock > 0);
  const [lines, setLines] = useState<Line[]>([{ key: 0, productId: "", quantity: 1 }]);
  const [delivery, setDelivery] = useState("");
  const [discount, setDiscount] = useState("");
  const currency = currencySymbol().trim();

  // A line without a choice yet means the first product, so a one-item order needs no extra click.
  const productOf = (line: Line) => inStock?.find((p) => p.id === (line.productId || inStock[0]?.id));
  const items = lines.reduce((sum, l) => sum + (productOf(l)?.pricePaisa ?? 0) * l.quantity, 0);
  const setLine = (key: number, change: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...change } : l)));

  const place = useAction((body: Record<string, unknown>) => api.post<Order>("/orders", body), {
    refresh: ORDER_DATA,
    done: (o) => (chat ? `Order ${o.number} placed and attached to this chat.` : `Order ${o.number} placed.`),
  });

  return (
    <Modal title={chat ? `New order for ${chat.name}` : "New order"} onClose={onClose}>
      <Form
        onSubmit={async (v) => {
          const chosen = lines.flatMap((l) => {
            const p = productOf(l);
            return p ? [{ productId: p.id, quantity: l.quantity }] : [];
          });
          if (!chosen.length) return toast("Add at least one item.");
          const order = await place.run({
            ...(chat ? { conversationId: chat.id } : { origin: v.origin }),
            items: chosen,
            customerName: v.name,
            phone: v.phone || undefined,
            address: v.address,
            paymentMode: v.payment,
            note: v.note || undefined,
            ...(delivery ? { deliveryChargeTaka: Number(delivery) } : {}),
            ...(discount ? { discountTaka: Number(discount) } : {}),
          });
          if (!order) return;
          onClose();
          onDone?.(order);
        }}
      >
        {chat ? <Note icon="i-link">The order is attached to this {labelOf(chat.channel)} chat, so you can follow it from both places.</Note> : <SelectField label="How did it come in?" name="origin" options={ORIGINS} />}
        <FieldRow>
          <TextField label="Customer name" name="name" required defaultValue={chat?.name} />
          <TextField label="Phone" name="phone" inputMode="tel" placeholder="01XXXXXXXXX" inputClassName="fig" defaultValue={chat?.contact.phone ?? ""} />
        </FieldRow>
        <TextareaField label="Delivery address" name="address" rows={2} required placeholder="House, road, area, district" defaultValue={chat?.contact.address ?? ""} />
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium text-ink-2">Items</legend>
          {inStock && !inStock.length && <p className="text-sm text-muted">Nothing is in stock. Add stock in Inventory first.</p>}
          {inStock?.length
            ? lines.map((l) => (
                <div key={l.key} className="flex items-center gap-2">
                  <Select aria-label="Product" className="min-w-0 flex-1" value={productOf(l)?.id} onChange={(e) => setLine(l.key, { productId: e.target.value })} options={inStock.map((p) => [p.id, `${p.name} · ${money(p.pricePaisa)} · ${p.stock} left`])} />
                  <Input aria-label="Quantity" type="number" min={1} className="fig w-18" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: Math.max(1, Number(e.target.value) || 1) })} />
                  {lines.length > 1 && <IconButton icon="i-trash" size={16} label="Remove this item" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />}
                </div>
              ))
            : null}
          <div>
            <Button size="sm" variant="plain" icon="i-plus" disabled={!inStock?.length} onClick={() => setLines((ls) => [...ls, { key: Math.max(...ls.map((l) => l.key)) + 1, productId: "", quantity: 1 }])}>
              Add item
            </Button>
          </div>
        </fieldset>
        <FieldRow cols={3}>
          <TextField label={`Delivery ${currency}`} inputMode="decimal" placeholder="By address" inputClassName="fig" value={delivery} onChange={(e) => setDelivery(e.target.value.trim())} />
          <TextField label={`Discount ${currency}`} inputMode="decimal" placeholder="0" inputClassName="fig" value={discount} onChange={(e) => setDiscount(e.target.value.trim())} />
          <SelectField label="Payment" name="payment" options={PAYMENT_MODES} />
        </FieldRow>
        <TextField label="Note for the team" name="note" placeholder="Optional, e.g. call before delivery" />
        <p className="flex items-baseline justify-between gap-3 border-t border-rule pt-3 text-sm">
          <span className="text-muted">Items</span>
          <strong className="fig" aria-live="polite">
            {money(items)}
            {Number(delivery) ? ` + ${money(toPaisa(delivery))} delivery` : " + delivery"}
            {Number(discount) ? ` − ${money(toPaisa(discount))}` : ""}
          </strong>
        </p>
        <Actions>
          <Button type="submit" icon="i-check" busy={place.busy} disabled={!inStock?.length}>
            Place order
          </Button>
          <Button variant="plain" onClick={onClose}>
            Cancel
          </Button>
        </Actions>
      </Form>
    </Modal>
  );
}
