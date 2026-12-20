"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { Chip, ChipButton } from "@/components/ui/chip";
import { askText } from "@/components/ui/confirm";
import { Check, FieldRow, Form, Input, Select, TextField } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Loaded } from "@/components/ui/loaded";
import { Actions, Modal } from "@/components/ui/modal";
import { Alert, Empty, Facts, Page, PageHead } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { toast, toastError } from "@/components/ui/toast";
import { Thumb } from "@/features/inventory/inventory-screen";
import { levelsOf, STOCK_DATA, useOutlets } from "@/features/inventory/stock";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { currencySymbol, money, num, plural, stamp, toPaisa, toTaka } from "@/lib/format";
import { useStored } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Outlet, Product, Variant } from "@/lib/types";

const METHODS = [
  ["cash", "Cash"],
  ["card", "Card"],
  ["bkash", "bKash"],
  ["nagad", "Nagad"],
  ["rocket", "Rocket"],
  ["bank", "Bank"],
] as const;

interface Line {
  productId: string;
  variantId?: string;
  name: string;
  qty: number;
  price: number;
  /** The price before anyone changed it. */
  list: number;
  stock: number;
}
interface Sale {
  lines: Line[];
  discount: string;
  tax: string;
  phone: string;
  name: string;
  payments: { method: string; amount: string }[];
  allowDue: boolean;
}
interface Shift {
  id: string;
  register: string;
  openedAt: string;
  openingCashPaisa: number;
  closedAt: string | null;
  countedCashPaisa: number | null;
  expectedCashPaisa: number | null;
}
interface ShiftSummary {
  shift: Shift;
  salesCount: number;
  salesPaisa: number;
  byMethod: Record<string, number>;
  expectedCashPaisa: number;
}
interface Receipt {
  orderId: string;
  number: number;
  totalPaisa: number;
  changePaisa: number;
  duePaisa: number;
}

const EMPTY: Sale = { lines: [], discount: "", tax: "", phone: "", name: "", payments: [{ method: "cash", amount: "" }], allowDue: false };

/** The sale on the counter, kept in this browser so a reload or a look at another page doesn't lose it. */
function useSale() {
  const { workspace } = useSession();
  const [raw, save] = useStored(`dk_sale_${workspace.id}`, "");
  const sale = useMemo<Sale>(() => {
    try {
      return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Sale>) } : EMPTY;
    } catch {
      return EMPTY;
    }
  }, [raw]);
  return { sale, change: (next: Partial<Sale>) => save(JSON.stringify({ ...sale, ...next })), clear: () => save("") };
}

function totalsOf(sale: Sale) {
  const items = sale.lines.reduce((n, l) => n + l.qty * l.price, 0);
  const discount = Math.min(items, toPaisa(sale.discount) || 0);
  const tax = Math.round(((items - discount) * (Number(sale.tax) || 0)) / 100);
  const total = items - discount + tax;
  const paid = sale.payments.reduce((n, p) => n + (toPaisa(p.amount) || 0), 0);
  return { items, discount, tax, total, paid, change: Math.max(0, paid - total), due: Math.max(0, total - paid) };
}

/** Round amounts a customer might hand over for this total. */
function notesFor(total: number) {
  const all = [50, 100, 500, 1000, 5000].map((note) => Math.ceil(total / 100 / note) * note).filter((v) => v * 100 > total);
  return [...new Set(all)].slice(0, 3);
}

export function PosScreen() {
  const products = useApi<Product[]>("/products?active=true");
  const outletsQuery = useOutlets();
  const outlets = (outletsQuery.data ?? []).filter((o) => o.active);
  const [saved, setOutlet] = useStored("dk_outlet", "");
  const outlet = outlets.find((o) => o.id === saved) ?? outlets.find((o) => o.isDefault) ?? outlets[0];
  const shift = useApi<ShiftSummary | null>("/pos/shifts/current");
  const { can } = useSession();
  const counter = useSale();
  const { sale, change } = counter;
  const [choosing, setChoosing] = useState<Product | null>(null);
  const [last, setLast] = useState<Receipt | null>(null);

  const add = (p: Product, v?: Variant) => {
    const stock = v ? v.stock : p.stock;
    const at = sale.lines.findIndex((l) => l.productId === p.id && l.variantId === v?.id);
    const name = v ? `${p.name} (${v.name})` : p.name;
    if ((sale.lines[at]?.qty ?? 0) + 1 > stock) return toast(stock > 0 ? `Only ${stock} of ${name} in stock.` : `${name} is out of stock.`);
    const price = v?.pricePaisa ?? p.pricePaisa;
    const lines = at >= 0 ? sale.lines.map((l, i) => (i === at ? { ...l, qty: l.qty + 1, stock } : l)) : [...sale.lines, { productId: p.id, variantId: v?.id, name, qty: 1, price, list: price, stock }];
    change({ lines });
    setLast(null);
    setChoosing(null);
  };
  const pick = (p: Product) => {
    const options = p.variants.filter((v) => v.stock > 0);
    if (!p.variants.length) add(p);
    else if (options.length === 1) add(p, options[0]);
    else setChoosing(p);
  };

  return (
    <Page wide>
      <PageHead
        title="Point of sale"
        actions={
          <>
            {outlets.length > 1 && (
              <Select
                small
                className="w-auto"
                aria-label="Selling from"
                title="The outlet this counter sells from"
                value={outlet?.id}
                onChange={(e) => {
                  setOutlet(e.target.value);
                  toast(`Selling from ${outlets.find((o) => o.id === e.target.value)?.name}.`);
                }}
                options={outlets.map((o) => [o.id, o.name])}
              />
            )}
            {shift.data !== undefined && <Register summary={shift.data} editable={can("pos", "edit")} />}
            <ButtonLink size="sm" variant="plain" href="/orders?via=pos">
              Counter sales
            </ButtonLink>
          </>
        }
      >
        Sell at the counter. Stock, profit and the cash drawer update with every sale.
      </PageHead>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]">
        <Loaded query={products}>{(all) => <Shelf products={all} outlets={outlets} outlet={outlet} onPick={pick} onAdd={add} />}</Loaded>
        <Ticket counter={counter} outlet={outlet} last={last} onSold={setLast} />
      </div>
      {sale.lines.length > 0 && (
        <a href="#ticket" className="sticky bottom-4 z-10 flex min-h-12 items-center justify-between rounded-card bg-board px-4 text-sm font-medium text-board-type no-underline shadow-lift lg:hidden">
          <span>{plural(sale.lines.reduce((n, l) => n + l.qty, 0), "item")}</span>
          <span>Take payment, {money(totalsOf(sale).total)}</span>
        </a>
      )}
      {choosing && (
        <Modal title={choosing.name} size="sm" onClose={() => setChoosing(null)}>
          <p className="text-sm text-muted">Which one?</p>
          <div className="grid gap-2">
            {choosing.variants.map((v) => (
              <Button key={v.id} variant="quiet" className="justify-between" disabled={v.stock <= 0} onClick={() => add(choosing, v)}>
                <span>{v.name}</span>
                <span className="font-normal text-muted">
                  {money(v.pricePaisa ?? choosing.pricePaisa)}, {num(v.stock)} left
                </span>
              </Button>
            ))}
          </div>
        </Modal>
      )}
    </Page>
  );
}

function Shelf({ products, outlets, outlet, onPick, onAdd }: { products: Product[]; outlets: Outlet[]; outlet?: Outlet; onPick: (p: Product) => void; onAdd: (p: Product, v?: Variant) => void }) {
  const [text, setText] = useState("");
  const scan = useRef<HTMLInputElement>(null);
  useEffect(() => {
    scan.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F2") return;
      e.preventDefault();
      scan.current?.focus();
      scan.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const find = text.trim().toLowerCase();
  const shown = products.filter((p) => !find || `${p.name} ${p.sku} ${p.barcode ?? ""} ${p.variants.map((v) => `${v.sku ?? ""} ${v.barcode ?? ""}`).join(" ")}`.toLowerCase().includes(find));
  /** A scanner types the code and presses Enter, so an exact code wins over a name. */
  const enter = () => {
    if (!find) return;
    const is = (x: { sku: string | null; barcode: string | null }) => x.barcode?.toLowerCase() === find || x.sku?.toLowerCase() === find;
    for (const p of products) {
      const v = p.variants.find(is);
      if (v || is(p)) {
        setText("");
        return v ? onAdd(p, v) : onPick(p);
      }
    }
    if (shown.length === 1) {
      setText("");
      return onPick(shown[0]);
    }
    toast(shown.length ? "More than one product matches. Tap the one you want." : `Nothing with the code ${text.trim()}.`);
  };
  const here = (p: Product) => {
    const items = p.variants.length ? p.variants : [undefined];
    return outlet ? items.reduce((n, v) => n + (levelsOf(p, v, outlets)[outlet.id] ?? 0), 0) : p.stock;
  };
  return (
    <section aria-label="Products" className="grid min-w-0 gap-4">
      <form
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          enter();
        }}
      >
        <Icon name="i-search" size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
        <Input ref={scan} aria-label="Scan a barcode or type a name" placeholder="Scan a barcode, or type a name" autoComplete="off" className="min-h-12 px-9 lg:min-h-11" value={text} onChange={(e) => setText(e.target.value)} />
        <kbd className="absolute top-1/2 right-3 -translate-y-1/2 rounded border border-rule-2 px-1.5 text-2xs text-muted max-lg:hidden">F2</kbd>
      </form>
      {shown.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]">
          {shown.map((p) => {
            const left = here(p);
            const gone = p.stock <= 0 && !p.variants.some((v) => v.stock > 0);
            return (
              <li key={p.id}>
                <button type="button" disabled={gone} onClick={() => onPick(p)} className="grid h-full w-full content-between gap-3 rounded-card bg-cotton p-3 text-left shadow-stock transition-[transform,box-shadow] duration-150 hover:-translate-y-px hover:shadow-lift active:translate-y-px disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-stock">
                  <span className="grid gap-2">
                    <Thumb product={p} className="aspect-[4/3] h-auto w-full" />
                    <span className="text-sm leading-snug font-medium">{p.name}</span>
                  </span>
                  <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
                    <strong>{money(p.pricePaisa)}</strong>
                    <span className={cn("text-xs text-muted", left <= 5 && "text-error")}>
                      {gone ? "Sold out" : `${num(left)} left${outlets.length > 1 ? " here" : ""}`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty title="No products match">Add products in Inventory, or clear the search.</Empty>
      )}
    </section>
  );
}

function Ticket({ counter, outlet, last, onSold }: { counter: ReturnType<typeof useSale>; outlet?: Outlet; last: Receipt | null; onSold: (r: Receipt) => void }) {
  const { sale, change, clear } = counter;
  const t = totalsOf(sale);
  const { lines, payments } = sale;
  const setPayment = (i: number, next: Partial<Sale["payments"][number]>) => change({ payments: payments.map((p, at) => (at === i ? { ...p, ...next } : p)) });
  const setQty = (i: number, qty: number) => {
    if (qty > lines[i].stock) return toast(`Only ${lines[i].stock} of ${lines[i].name} in stock.`);
    change({ lines: qty < 1 ? lines.filter((_, at) => at !== i) : lines.map((l, at) => (at === i ? { ...l, qty } : l)) });
  };
  const setPrice = async (i: number) => {
    const v = await askText(`Price for one ${lines[i].name}`, `Price ${currencySymbol()}`, { initial: toTaka(lines[i].price), type: "number" });
    if (v !== null && Number(v) >= 0) change({ lines: lines.map((l, at) => (at === i ? { ...l, price: toPaisa(v) } : l)) });
  };
  const exact = () => {
    const others = payments.slice(0, -1).reduce((n, p) => n + (toPaisa(p.amount) || 0), 0);
    setPayment(payments.length - 1, { amount: toTaka(Math.max(0, t.total - others)) });
  };
  const sell = useAction(
    () => {
      // Nothing typed and no credit: the customer paid the exact amount.
      const paid = t.paid === 0 && !sale.allowDue ? [{ method: payments[0].method, amount: toTaka(t.total) }] : payments;
      return api.post<Receipt>("/pos/sales", {
        items: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.qty, unitPrice: l.price !== l.list ? l.price / 100 : undefined })),
        discount: Number(sale.discount) || 0,
        taxPercent: Number(sale.tax) || 0,
        payments: paid.filter((p) => Number(p.amount) > 0).map((p) => ({ method: p.method, amount: Number(p.amount) })),
        customer: sale.phone || sale.name ? { phone: sale.phone || undefined, name: sale.name || undefined } : null,
        allowDue: sale.allowDue,
        locationId: outlet?.id,
      });
    },
    { refresh: [...STOCK_DATA, "pos", "orders", "dashboard"], done: (r) => `Sale ${r.number} done.${r.changePaisa ? ` Give ${money(r.changePaisa)} change.` : ""}` },
  );

  return (
    <section id="ticket" aria-label="Current sale" className="grid min-w-0 scroll-mt-20 gap-4 rounded-card surface-cotton p-4 shadow-stock lg:sticky lg:top-4">
      {last && lines.length === 0 && (
        <Alert
          tone="ok"
          icon="i-check"
          title={
            <>
              Sale {last.number}: {money(last.totalPaisa)}
            </>
          }
          actions={
            <Button size="sm" variant="quiet" onClick={() => api.openHtml(`/pos/sales/${last.orderId}/receipt`).catch(toastError)}>
              Print receipt
            </Button>
          }
        >
          {last.changePaisa > 0 && `Give ${money(last.changePaisa)} change. `}
          {last.duePaisa > 0 && `${money(last.duePaisa)} is still due.`}
        </Alert>
      )}
      {lines.length ? (
        <ul className="grid">
          {lines.map((l, i) => (
            <li key={`${l.productId}-${l.variantId}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-rule py-2 first:pt-0">
              <span className="text-sm font-medium">{l.name}</span>
              <strong className="fig text-right">{money(l.qty * l.price)}</strong>
              <button type="button" onClick={() => setPrice(i)} title="Change the price" className="justify-self-start text-xs text-muted underline decoration-rule-2 underline-offset-3 hover:text-ink">
                {money(l.price)} each{l.price !== l.list && ", changed"}
              </button>
              <span className="-mr-2 flex items-center">
                <IconButton icon="i-minus" size={14} label={`One ${l.name} less`} onClick={() => setQty(i, l.qty - 1)} />
                <span className="fig min-w-6 text-center text-sm">{l.qty}</span>
                <IconButton icon="i-plus" size={14} label={`One ${l.name} more`} onClick={() => setQty(i, l.qty + 1)} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        !last && <p className="py-6 text-center text-sm text-muted">Scan or tap a product to start a sale.</p>
      )}
      <FieldRow className="grid-cols-2">
        <TextField label={`Discount ${currencySymbol()}`} type="number" min="0" step="0.01" placeholder="0" value={sale.discount} onChange={(e) => change({ discount: e.target.value })} />
        <TextField label="VAT %" type="number" min="0" max="100" step="0.01" placeholder="0" value={sale.tax} onChange={(e) => change({ tax: e.target.value })} />
        <TextField label="Customer phone" inputMode="tel" placeholder="Optional" value={sale.phone} onChange={(e) => change({ phone: e.target.value })} />
        <TextField label="Name" placeholder="Walk-in" value={sale.name} onChange={(e) => change({ name: e.target.value })} />
      </FieldRow>
      <div className="grid gap-2 border-t border-rule pt-3">
        {(t.discount > 0 || t.tax > 0) && <Facts items={[["Items", money(t.items)], t.discount > 0 && ["Discount", money(-t.discount)], t.tax > 0 && ["VAT", money(t.tax)]]} />}
        <p className="flex items-baseline justify-between">
          <span className="font-medium">Total</span>
          <strong className="text-2xl tracking-tight tabular-nums">{money(t.total)}</strong>
        </p>
      </div>
      <div className="grid gap-2">
        {payments.map((p, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_auto] gap-2">
            <Select aria-label="Payment method" value={p.method} onChange={(e) => setPayment(i, { method: e.target.value })} options={METHODS} />
            <Input aria-label="Amount received" type="number" min="0" step="0.01" placeholder="Amount received" className="text-right" value={p.amount} onChange={(e) => setPayment(i, { amount: e.target.value })} />
            {payments.length > 1 && <IconButton icon="i-x" size={14} label="Remove this payment" onClick={() => change({ payments: payments.filter((_, at) => at !== i) })} />}
          </div>
        ))}
        <div className="flex flex-wrap gap-1.5">
          <ChipButton disabled={!lines.length} onClick={exact}>
            Exact
          </ChipButton>
          {lines.length > 0 &&
            notesFor(t.total).map((v) => (
              <ChipButton key={v} onClick={() => change({ payments: [{ method: "cash", amount: String(v) }] })}>
                {money(v * 100)}
              </ChipButton>
            ))}
          <ChipButton icon="i-plus" onClick={() => change({ payments: [...payments, { method: "bkash", amount: "" }] })}>
            Split payment
          </ChipButton>
        </div>
      </div>
      {t.paid > 0 && (
        <p aria-live="polite" className={cn("flex items-baseline justify-between rounded-card px-3 py-2 text-sm", t.due ? "bg-error/10 text-error" : "bg-success/10 text-success")}>
          <span>{t.due ? "Still to pay" : "Change to give"}</span>
          <strong className="text-lg tabular-nums">{money(t.due || t.change)}</strong>
        </p>
      )}
      {lines.length > 0 && t.due > 0 && (
        <Check checked={sale.allowDue} onChange={(e) => change({ allowDue: e.target.checked })} help="They pay later. Needs a phone number.">
          Give the rest on due
        </Check>
      )}
      <div className="grid gap-1">
        <Button
          size="lg"
          disabled={!lines.length}
          busy={sell.busy}
          onClick={async () => {
            const r = await sell.run();
            if (!r) return;
            clear();
            onSold(r);
          }}
        >
          Complete sale{lines.length > 0 && `, ${money(t.total)}`}
        </Button>
        {lines.length > 0 && (
          <Button size="sm" variant="plain" onClick={clear}>
            Clear
          </Button>
        )}
      </div>
    </section>
  );
}

/** The cash drawer: open it in the morning, count it when closing. */
function Register({ summary: s, editable }: { summary: ShiftSummary | null; editable: boolean }) {
  const { can } = useSession();
  const [dialog, setDialog] = useState<"open" | "close" | "past" | null>(null);
  const refresh = ["pos"];
  const open = useAction((cash: string) => api.post("/pos/shifts", { openingCash: Number(cash) || 0 }), { refresh, done: "Register open." });
  const close = useAction((cash: string, note: string) => api.post<{ differencePaisa: number }>(`/pos/shifts/${s?.shift.id}/close`, { countedCash: Number(cash) || 0, note: note || undefined }), {
    refresh,
    done: (r) => (r.differencePaisa === 0 ? "Register closed. The cash matches." : `Register closed. Cash is ${r.differencePaisa > 0 ? "over" : "short"} by ${money(Math.abs(r.differencePaisa))}.`),
  });
  return (
    <>
      {s && (
        <Chip tone="line" icon="i-register" title={`Open since ${stamp(s.shift.openedAt)}`}>
          {plural(s.salesCount, "sale")}, {money(s.salesPaisa)}
        </Chip>
      )}
      {editable && (
        <Button size="sm" variant="quiet" onClick={() => setDialog(s ? "close" : "open")}>
          {s ? "Close register" : "Open register"}
        </Button>
      )}
      {can("pos", "manage") && (
        <Button size="sm" variant="plain" onClick={() => setDialog("past")}>
          Past shifts
        </Button>
      )}
      {dialog === "open" && (
        <Modal title="Open the register" size="sm" onClose={() => setDialog(null)}>
          <Form onSubmit={async (v) => (await open.run(v.cash)) !== undefined && setDialog(null)}>
            <TextField label={`Cash in the drawer now ${currencySymbol()}`} name="cash" type="number" min="0" step="0.01" defaultValue="0" autoFocus required />
            <Actions>
              <Button type="submit" busy={open.busy}>
                Open register
              </Button>
            </Actions>
          </Form>
        </Modal>
      )}
      {dialog === "close" && s && (
        <Modal title="Close the register" size="sm" onClose={() => setDialog(null)}>
          <Facts
            items={[
              ["Opened", stamp(s.shift.openedAt)],
              ["Cash at opening", money(s.shift.openingCashPaisa)],
              ...Object.entries(s.byMethod).map(([m, v]) => [`Sales by ${METHODS.find(([k]) => k === m)?.[1] ?? m}`, money(v)] as const),
              ["Cash that should be there", <strong key="x">{money(s.expectedCashPaisa)}</strong>],
            ]}
          />
          <Form onSubmit={async (v) => (await close.run(v.cash, v.note)) !== undefined && setDialog(null)}>
            <TextField label={`Cash you counted ${currencySymbol()}`} name="cash" type="number" min="0" step="0.01" required autoFocus />
            <TextField label="Note" name="note" placeholder="Optional" />
            <Actions>
              <Button type="submit" busy={close.busy}>
                Close register
              </Button>
            </Actions>
          </Form>
        </Modal>
      )}
      {dialog === "past" && <PastShifts onClose={() => setDialog(null)} />}
    </>
  );
}

function PastShifts({ onClose }: { onClose: () => void }) {
  const shifts = useApi<Shift[]>("/pos/shifts");
  return (
    <Modal title="Past shifts" size="lg" onClose={onClose}>
      <Loaded query={shifts}>
        {(all) => {
          const rows = all.filter((x) => x.closedAt);
          if (!rows.length) return <Empty title="No closed shifts yet">When the register is closed, the count shows here.</Empty>;
          return (
            <Table scroll head={["Opened", "Closed", { label: "Expected", num: true }, { label: "Counted", num: true }, { label: "Difference", num: true }]} caption="Closed register shifts">
              {rows.map((x) => {
                const diff = (x.countedCashPaisa ?? 0) - (x.expectedCashPaisa ?? 0);
                return (
                  <Tr key={x.id}>
                    <Td>{stamp(x.openedAt)}</Td>
                    <Td>{stamp(x.closedAt)}</Td>
                    <Td num>{money(x.expectedCashPaisa)}</Td>
                    <Td num>{money(x.countedCashPaisa)}</Td>
                    <Td num className={cn(diff < 0 && "text-error")}>
                      {money(diff)}
                    </Td>
                  </Tr>
                );
              })}
            </Table>
          );
        }}
      </Loaded>
    </Modal>
  );
}
