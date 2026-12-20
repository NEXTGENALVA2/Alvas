"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { Check, FieldRow, Form, Select, SelectField, TextField } from "@/components/ui/form";
import { Icon } from "@/components/ui/icon";
import { Loaded } from "@/components/ui/loaded";
import { Actions, Modal } from "@/components/ui/modal";
import { Card, Empty, Page, PageHead } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { UrlSearch } from "@/components/ui/url-search";
import { STOCK_DATA, useOutlets, useProducts } from "@/features/inventory/stock";
import { CountDialog, TransferDialog, type StockItem } from "@/features/inventory/stock-dialogs";
import { api, withQuery } from "@/lib/api";
import { cn } from "@/lib/cn";
import { money, num, stamp } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Outlet } from "@/lib/types";

interface MatrixRow extends StockItem {
  sku: string;
  total: number;
}
interface Move {
  id: string;
  at: string;
  label: string;
  change: number;
  reason: string | null;
  product: string;
  location: string | null;
  orderNumber: number | null;
  by: string | null;
}

export function OutletsScreen({ tab: asked }: { tab?: string }) {
  const tab = asked === "moves" ? "moves" : "stock";
  const { can } = useSession();
  const outlets = useOutlets();
  const [editing, setEditing] = useState<Outlet | "new" | null>(null);
  return (
    <Page wide>
      <PageHead
        title="Outlets and stock"
        actions={
          can("products", "manage") && (
            <Button size="sm" icon="i-plus" onClick={() => setEditing("new")}>
              Add outlet
            </Button>
          )
        }
      >
        Every shop, warehouse and stall you sell from, and how many of each product sits where. Website and chat orders take stock from the main outlet first; the shop counter takes it from its own outlet.
      </PageHead>
      <Loaded query={outlets}>
        {(list) => (
          <>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {list.map((o) => (
                <OutletCard key={o.id} outlet={o} onEdit={() => setEditing(o)} />
              ))}
            </ul>
            <Tabs
              label="Stock"
              value={tab}
              items={[
                { key: "stock", label: "Stock at each outlet", href: "/outlets" },
                { key: "moves", label: "Stock movements", href: "/outlets/moves" },
              ]}
            />
            {tab === "stock" ? <StockTable outlets={list} /> : <Moves outlets={list} />}
          </>
        )}
      </Loaded>
      {editing && <OutletDialog outlet={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}

function OutletCard({ outlet: o, onEdit }: { outlet: Outlet; onEdit: () => void }) {
  const { can, flag } = useSession();
  const makeMain = useAction(() => api.patch(`/locations/${o.id}`, { isDefault: true }), { refresh: STOCK_DATA, done: `${o.name} is the main outlet now.` });
  return (
    <Card as="li" className={cn("content-between", !o.active && "opacity-60")}>
      <div className="grid gap-1">
        <h2 className="flex flex-wrap items-center gap-2 text-base">
          <Icon name={o.type === "warehouse" ? "i-box" : "i-store"} size={18} />
          {o.name}
          {o.isDefault && <Chip tone="ink">Main</Chip>}
          {!o.active && <Chip tone="quiet">Closed</Chip>}
        </h2>
        <p className="text-sm text-muted">{[o.type === "warehouse" ? "Warehouse" : "Outlet", o.address, o.phone].filter(Boolean).join(" · ")}</p>
        <p className="text-sm">
          <span className="fig">{num(o.units)}</span> units{flag("seeProfit") && `, worth ${money(o.worthPaisa)}`}
        </p>
      </div>
      <div className="-ml-3 flex flex-wrap">
        {can("products", "manage") && (
          <>
            <Button size="sm" variant="plain" onClick={onEdit}>
              Edit
            </Button>
            {!o.isDefault && (
              <Button size="sm" variant="plain" busy={makeMain.busy} onClick={() => makeMain.run()}>
                Make main
              </Button>
            )}
          </>
        )}
        <ButtonLink size="sm" variant="plain" href={`/outlets/moves?loc=${o.id}`} scroll={false}>
          History
        </ButtonLink>
      </div>
    </Card>
  );
}

function StockTable({ outlets }: { outlets: Outlet[] }) {
  const url = useUrlState();
  const { can } = useSession();
  const editable = can("products", "edit");
  const matrix = useApi<{ rows: MatrixRow[] }>("/stock/matrix");
  const [counting, setCounting] = useState<{ item: StockItem; outlet: Outlet } | null>(null);
  const [moving, setMoving] = useState<StockItem | null>(null);
  const q = url.get("q").toLowerCase();
  return (
    <>
      <UrlSearch label="Search products" placeholder="Search products" className="max-w-md" />
      <Loaded query={matrix}>
        {({ rows }) => {
          const shown = rows.filter((r) => !q || `${r.name} ${r.sku}`.toLowerCase().includes(q));
          if (!shown.length) return <Empty title="No products">{q ? "Nothing matches that search." : "Add products in Inventory first."}</Empty>;
          return (
            <Table scroll className="min-w-160" head={["Product", ...outlets.map((o) => ({ label: o.name, num: true })), { label: "Total", num: true }, ...(editable && outlets.length > 1 ? [{ label: "Move", hidden: true }] : [])]} caption="Units of each product at each outlet">
              {shown.map((r) => (
                <Tr key={`${r.productId}-${r.variantId}`}>
                  <Td>
                    {r.name}
                    <span className="fig block text-xs text-muted">{r.sku}</span>
                  </Td>
                  {outlets.map((o) => {
                    const n = r.levels[o.id] ?? 0;
                    return (
                      <Td key={o.id} num>
                        {editable ? (
                          <button type="button" aria-label={`${n} at ${o.name}. Count or change`} className={cn("min-h-9 min-w-11 rounded-input border border-transparent px-2 text-right hover:border-rule-2 hover:bg-cotton lg:min-h-7", n === 0 && "text-muted")} onClick={() => setCounting({ item: r, outlet: o })}>
                            {num(n)}
                          </button>
                        ) : (
                          num(n)
                        )}
                      </Td>
                    );
                  })}
                  <Td num className="font-semibold">
                    {num(r.total)}
                  </Td>
                  {editable && outlets.length > 1 && (
                    <Td className="text-right">
                      <Button size="sm" variant="plain" icon="i-swap" onClick={() => setMoving(r)}>
                        Move
                      </Button>
                    </Td>
                  )}
                </Tr>
              ))}
            </Table>
          );
        }}
      </Loaded>
      {counting && <CountDialog {...counting} onClose={() => setCounting(null)} />}
      {moving && <TransferDialog item={moving} outlets={outlets} onClose={() => setMoving(null)} />}
    </>
  );
}

function Moves({ outlets }: { outlets: Outlet[] }) {
  const url = useUrlState();
  const products = useProducts();
  const moves = useApi<Move[]>(withQuery("/stock/moves", { limit: 200, productId: url.get("product"), locationId: url.get("loc") }), { keep: true });
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Select small className="w-auto max-w-64" aria-label="Product" placeholder="All products" value={url.get("product")} onChange={(e) => url.set({ product: e.target.value })} options={products.data?.map((p) => [p.id, p.name])} />
        <Select small className="w-auto max-w-64" aria-label="Outlet" placeholder="All outlets" value={url.get("loc")} onChange={(e) => url.set({ loc: e.target.value })} options={outlets.map((o) => [o.id, o.name])} />
      </div>
      <Loaded query={moves}>
        {(rows) =>
          rows.length ? (
            <Table head={["When", "Product", "Outlet", "What", { label: "Change", num: true }, "By"]} caption="Stock movements">
              {rows.map((m) => (
                <Tr key={m.id}>
                  <Td muted className="whitespace-nowrap max-lg:order-3">
                    {stamp(m.at)}
                  </Td>
                  <Td className="max-lg:order-1">{m.product}</Td>
                  <Td className="max-lg:order-5 max-lg:col-span-2">{m.location ?? "–"}</Td>
                  <Td className="max-lg:order-4">
                    {m.label}{" "}
                    {m.orderNumber && (
                      <Link href={`/orders/${m.orderNumber}`} className="fig">
                        {m.orderNumber}
                      </Link>
                    )}
                    {m.reason && <span className="block text-xs text-muted">{m.reason}</span>}
                  </Td>
                  <Td num className={cn("max-lg:order-2", m.change < 0 ? "text-error" : "text-success")}>
                    {m.change > 0 && "+"}
                    {num(m.change)}
                  </Td>
                  <Td muted wideOnly>
                    {m.by}
                  </Td>
                </Tr>
              ))}
            </Table>
          ) : (
            <Empty title="No stock movements here">Sales, returns, transfers and counts show here.</Empty>
          )
        }
      </Loaded>
    </>
  );
}

function OutletDialog({ outlet: o, onClose }: { outlet?: Outlet; onClose: () => void }) {
  const { flag } = useSession();
  const [active, setActive] = useState(o?.active ?? true);
  const save = useAction(
    (v: Record<string, string>) => {
      const empty = o ? null : undefined;
      const body = { name: v.name, type: v.type, phone: v.phone || empty, address: v.address || empty };
      return o ? api.patch(`/locations/${o.id}`, { ...body, active }) : api.post("/locations", body);
    },
    { refresh: STOCK_DATA, done: (_r, v) => (o ? "Saved." : `${v.name} added. Give it stock from the table.`) },
  );
  const remove = useAction(() => api.del(`/locations/${o?.id}`), { refresh: STOCK_DATA, done: "Outlet deleted." });
  return (
    <Modal title={o ? `Edit ${o.name}` : "Add an outlet"} size="sm" onClose={onClose}>
      <Form onSubmit={async (v) => (await save.run(v)) !== undefined && onClose()}>
        <TextField label="Name" name="name" required minLength={2} defaultValue={o?.name} placeholder="Dhanmondi outlet" />
        <FieldRow>
          <SelectField
            label="Type"
            name="type"
            defaultValue={o?.type}
            options={[
              ["outlet", "Shop or outlet"],
              ["warehouse", "Warehouse"],
            ]}
          />
          <TextField label="Phone" name="phone" inputMode="tel" defaultValue={o?.phone ?? ""} />
        </FieldRow>
        <TextField label="Address" name="address" defaultValue={o?.address ?? ""} />
        {o && (
          <Check checked={active} onChange={(e) => setActive(e.target.checked)} help="Untick if it closed">
            Open
          </Check>
        )}
        <Actions>
          <Button type="submit" busy={save.busy}>
            {o ? "Save" : "Add outlet"}
          </Button>
          {o && !o.isDefault && flag("delete") && (
            <Button variant="plain" busy={remove.busy} onClick={async () => (await confirmAction(`Delete ${o.name}?`, { body: "It must have no stock left.", action: "Delete", danger: true })) && (await remove.run()) !== undefined && onClose()}>
              Delete
            </Button>
          )}
        </Actions>
      </Form>
    </Modal>
  );
}
