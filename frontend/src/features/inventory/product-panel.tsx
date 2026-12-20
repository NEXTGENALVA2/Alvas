"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { ChipButton } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { Check, FieldRow, Form, Input, Select, TextareaField, TextField } from "@/components/ui/form";
import { Actions } from "@/components/ui/modal";
import { SectionHead } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { api } from "@/lib/api";
import { currencySymbol, money, num, toTaka } from "@/lib/format";
import { useAction } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Outlet, Product } from "@/lib/types";
import { levelsOf, STOCK_DATA } from "./stock";
import { CountDialog, TransferDialog } from "./stock-dialogs";

const COST_LINES = ["Product / fabric", "Making / tailoring", "Packaging", "Shipping in", "Printing / branding", "Other"];
interface Line {
  key: number;
  label: string;
  amount: string;
}
let lineKey = 0;

/** Add a product, or change one: price, cost line by line, pictures and stock. */
export function ProductPanel({ product: p, outlets }: { product?: Product; outlets: Outlet[] }) {
  const router = useRouter();
  const { can, flag } = useSession();
  const editable = can("products", "manage");
  const profit = flag("seeProfit");
  const [price, setPrice] = useState(toTaka(p?.pricePaisa));
  const [cost, setCost] = useState(toTaka(p?.costPaisa));
  const [lines, setLines] = useState<Line[]>(() => (p?.costBreakdown ?? []).map((l) => ({ key: lineKey++, label: l.label, amount: toTaka(l.amountPaisa) })));
  const [active, setActive] = useState(p?.active ?? true);
  const total = lines.reduce((n, l) => n + (Number(l.amount) || 0), 0);
  const unitCost = lines.length ? total : Number(cost) || 0;
  const setLine = (key: number, change: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...change } : l)));

  const save = useAction(
    (v: Record<string, string>) => {
      const breakdown = lines.filter((l) => l.label.trim()).map((l) => ({ label: l.label.trim(), amountTaka: Number(l.amount) || 0 }));
      const body = {
        name: v.name,
        sku: v.sku,
        barcode: v.barcode || null,
        priceTaka: Number(price) || 0,
        description: v.description,
        images: v.images.split(/\s+/).filter((u) => /^https?:\/\//.test(u)),
        ...(profit ? (breakdown.length ? { costBreakdown: breakdown } : { costTaka: Number(cost) || 0, ...(p?.costBreakdown?.length ? { costBreakdown: null } : {}) }) : {}),
      };
      if (p) return api.patch<Product>(`/products/${p.id}`, { ...body, active });
      const opening = outlets.map((o) => ({ locationId: o.id, quantity: Number(v[`open-${o.id}`]) || 0 })).filter((x) => x.quantity > 0);
      return api.post<Product>("/products", { ...body, ...(outlets.length ? { stockByLocation: opening } : { stock: Number(v.stock) || 0 }) });
    },
    { refresh: STOCK_DATA, done: (r) => (p ? "Saved." : `${r.name} added.`) },
  );
  const remove = useAction(() => api.del(`/products/${p?.id}`), { refresh: STOCK_DATA, done: "Product removed." });

  return (
    <div className="grid gap-6">
      <Form
        onSubmit={async (v) => {
          const r = await save.run(v);
          if (r && !p) router.replace(`/inventory/${r.id}`, { scroll: false });
        }}
      >
        <h2 className="text-xl">{p ? p.name : "New product"}</h2>
        <fieldset disabled={!editable} className="grid gap-3">
          <TextField label="Name" name="name" required defaultValue={p?.name} />
          <FieldRow>
            <TextField label="SKU" name="sku" required maxLength={64} defaultValue={p?.sku} inputClassName="fig" />
            <TextField label="Barcode" name="barcode" maxLength={64} defaultValue={p?.barcode ?? ""} placeholder="Scan it here" inputClassName="fig" />
          </FieldRow>
          <FieldRow>
            <TextField label={`Selling price ${currencySymbol()}`} type="number" min="0" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} />
            {profit && <TextField label={`Cost price ${currencySymbol()}`} type="number" min="0" step="0.01" readOnly={lines.length > 0} value={lines.length ? String(Math.round(total * 100) / 100) : cost} onChange={(e) => setCost(e.target.value)} help={lines.length ? "Total of the cost lines below" : "What one unit costs you"} />}
          </FieldRow>
          {profit && (
            <fieldset className="grid gap-2 rounded-card bg-paper-2 p-3">
              <legend className="float-left w-full text-sm font-medium">
                Cost breakdown <span className="font-normal text-muted">(optional)</span>
              </legend>
              <p className="text-xs text-muted">Write down what making or buying one unit costs, line by line. The cost price becomes their total.</p>
              {lines.map((l) => (
                <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] gap-2">
                  <Input aria-label="Cost item" placeholder="What" maxLength={60} value={l.label} onChange={(e) => setLine(l.key, { label: e.target.value })} />
                  <Input aria-label={`Amount for ${l.label || "this line"}`} type="number" min="0" step="0.01" placeholder={currencySymbol()} className="text-right" value={l.amount} autoFocus={l.amount === ""} onChange={(e) => setLine(l.key, { amount: e.target.value })} />
                  <IconButton icon="i-x" size={14} label="Remove this line" onClick={() => setLines(lines.filter((x) => x.key !== l.key))} />
                </div>
              ))}
              {editable && (
                <div className="flex flex-wrap gap-1.5">
                  {COST_LINES.filter((c) => c === "Other" || !lines.some((l) => l.label === c)).map((c) => (
                    <ChipButton key={c} icon="i-plus" onClick={() => setLines([...lines, { key: lineKey++, label: c, amount: "" }])}>
                      {c}
                    </ChipButton>
                  ))}
                </div>
              )}
              {unitCost > 0 && Number(price) > 0 && (
                <p aria-live="polite" className="text-sm">
                  Profit <strong>{money((Number(price) - unitCost) * 100)}</strong> per unit ({Math.round(((Number(price) - unitCost) / Number(price)) * 100)}%)
                </p>
              )}
            </fieldset>
          )}
          {!p &&
            (outlets.length ? (
              <fieldset className="grid gap-2 rounded-card bg-paper-2 p-3">
                <legend className="float-left w-full text-sm font-medium">Opening stock</legend>
                {outlets.map((o) => (
                  <label key={o.id} className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      {o.name} {o.isDefault && <span className="text-muted">(main)</span>}
                    </span>
                    <Input name={`open-${o.id}`} type="number" min="0" defaultValue="0" className="w-24 text-right" />
                  </label>
                ))}
              </fieldset>
            ) : (
              <TextField label="Stock" name="stock" type="number" min="0" defaultValue="0" />
            ))}
          <TextareaField label="Description" name="description" defaultValue={p?.description ?? ""} help="Shown on your website. The AI uses it to answer questions." />
          <TextareaField label="Picture links" name="images" rows={2} defaultValue={p?.images.join("\n")} placeholder="One https:// link per line" />
          {p && (
            <Check checked={active} onChange={(e) => setActive(e.target.checked)} help="Untick to archive it: gone from the website, the counter and the AI">
              Selling
            </Check>
          )}
        </fieldset>
        {editable && (
          <Actions>
            <Button type="submit" busy={save.busy}>
              {p ? "Save" : "Add product"}
            </Button>
            {!p && (
              <ButtonLink variant="plain" href="/inventory" scroll={false}>
                Cancel
              </ButtonLink>
            )}
            {p && flag("delete") && (
              <Button
                variant="plain"
                busy={remove.busy}
                onClick={async () => {
                  if (!(await confirmAction(`Remove ${p.name}?`, { body: "It leaves your website, the counter and the AI's answers. Past orders keep it.", action: "Remove", danger: true }))) return;
                  if ((await remove.run()) !== undefined) router.replace("/inventory", { scroll: false });
                }}
              >
                Remove
              </Button>
            )}
          </Actions>
        )}
      </Form>
      {p && <ProductStock product={p} outlets={outlets} />}
    </div>
  );
}

function ProductStock({ product: p, outlets }: { product: Product; outlets: Outlet[] }) {
  const { can } = useSession();
  const editable = can("products", "edit");
  const [variantId, setVariantId] = useState("");
  const [counting, setCounting] = useState<Outlet | null>(null);
  const [moving, setMoving] = useState(false);
  const variant = p.variants.find((v) => v.id === variantId);
  const item = { productId: p.id, variantId: variant?.id ?? null, name: variant ? `${p.name} (${variant.name})` : p.name, levels: levelsOf(p, variant, outlets) };
  const addOption = useAction((v: Record<string, string>) => api.post(`/products/${p.id}/variants`, { name: v.name, ...(v.price ? { priceTaka: Number(v.price) } : {}), stock: Number(v.stock) || 0 }), { refresh: STOCK_DATA, done: (_r, v) => `${v.name} added.` });
  return (
    <section className="grid gap-3 border-t border-rule-2 pt-5">
      <SectionHead
        as="h3"
        title={
          <>
            Stock: <span className="fig">{num(variant ? variant.stock : p.stock)}</span>
          </>
        }
        actions={
          editable &&
          outlets.length > 1 && (
            <Button size="sm" variant="plain" icon="i-swap" onClick={() => setMoving(true)}>
              Move stock
            </Button>
          )
        }
      />
      {p.variants.length > 0 && <Select small aria-label="Option" value={variantId} onChange={(e) => setVariantId(e.target.value)} options={[["", "The product itself"], ...p.variants.map((v) => [v.id, `${v.name} (${v.stock})${v.pricePaisa != null ? `, ${money(v.pricePaisa)}` : ""}`] as const)]} />}
      <Table scroll head={["Outlet", { label: "Units", num: true }, ...(editable ? [{ label: "Change", hidden: true }] : [])]} caption="Units at each outlet">
        {outlets.map((o) => (
          <Tr key={o.id}>
            <Td>
              {o.name} {o.isDefault && <span className="text-muted">main</span>}
            </Td>
            <Td num>{num(item.levels[o.id])}</Td>
            {editable && (
              <Td className="text-right">
                <Button size="sm" variant="quiet" aria-label={`Change the stock at ${o.name}`} onClick={() => setCounting(o)}>
                  Change
                </Button>
              </Td>
            )}
          </Tr>
        ))}
      </Table>
      <p className="text-sm">
        <Link href={`/outlets/moves?product=${p.id}`}>See every stock movement</Link>
      </p>
      {can("products", "manage") && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Add a size or colour</summary>
          <Form className="mt-2 grid-cols-[minmax(0,1fr)_5.5rem_4.5rem] gap-2" onSubmit={async (v, form) => (await addOption.run(v)) !== undefined && form.reset()}>
            <Input name="name" required aria-label="Option name" placeholder="Black, XL" />
            <Input name="price" type="number" min="0" step="0.01" aria-label="Price, when different" placeholder="Price" title="Leave empty for the same price" />
            <Input name="stock" type="number" min="0" aria-label="Opening stock" placeholder="Stock" />
            <Button type="submit" size="sm" variant="quiet" busy={addOption.busy} className="col-span-3 justify-self-start">
              Add option
            </Button>
          </Form>
        </details>
      )}
      {counting && <CountDialog item={item} outlet={counting} onClose={() => setCounting(null)} />}
      {moving && <TransferDialog item={item} outlets={outlets} onClose={() => setMoving(false)} />}
    </section>
  );
}
