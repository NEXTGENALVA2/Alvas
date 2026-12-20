"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Check, FieldRow, SelectField, TextField } from "@/components/ui/form";
import { FileDrop } from "@/components/ui/file-drop";
import { Actions } from "@/components/ui/modal";
import { Alert, Card, Empty, Note, Page, PageHead } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { StatusChip } from "@/features/orders/status";
import { api, withQuery } from "@/lib/api";
import { day, isoDay, money, num, plural } from "@/lib/format";
import { useAction } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { OrderStatus } from "@/lib/types";

const TABS = [
  ["export", "Download data"],
  ["orders", "Import orders"],
  ["products", "Import products"],
] as const;
const EXPORTS = [
  ["orders", "Orders", "One row per order: customer, phone, address, status, payment, courier, totals, ad"],
  ["order-items", "Order items", "One row per item sold, with cost and profit"],
  ["customers", "Customers", "Name, phone, email, address, orders, money spent, tags"],
  ["products", "Products", "SKU, price, cost, stock at each outlet. Can be imported back"],
  ["inquiries", "Inquiries", "Every request from customers and companies"],
  ["refunds", "Refunds", "Money owed and paid back to customers"],
  ["stock-moves", "Stock movements", "Every sale, return, transfer and count, by outlet"],
] as const;

export function DataScreen({ tab: asked }: { tab?: string }) {
  const tab = TABS.find(([k]) => k === asked)?.[0] ?? "export";
  const { can, flag } = useSession();
  return (
    <Page>
      <PageHead title="Import and export">Bring orders in from your old website or another shop system, and download everything you have here as spreadsheets.</PageHead>
      <Tabs label="Import and export" value={tab} items={TABS.map(([key, label]) => ({ key, label, href: key === "export" ? "/data" : `/data/${key}` }))} />
      {tab === "export" && (flag("export") ? <Export /> : <Empty title="Downloading needs permission">Ask the owner to tick “Download data” for your login.</Empty>)}
      {tab === "orders" && (can("data", "manage") ? <ImportOrders /> : <Empty title="Importing needs permission">Ask the owner for edit access to Import and export.</Empty>)}
      {tab === "products" && (can("data", "manage") && can("products", "manage") ? <ImportProducts /> : <Empty title="Importing products needs permission">Ask the owner for edit access to Products and Import and export.</Empty>)}
    </Page>
  );
}

const today = () => isoDay(new Date());
const useExport = () =>
  useAction(
    (kind: string, range?: { from: string; to: string } | null) => api.download(withQuery(`/export/${kind}`, range ? { from: range.from, to: `${range.to}T23:59:59` } : {}), kind === "backup" ? `backup-${today()}.json` : `${kind}-${today()}.csv`),
    { done: (_r, kind) => (kind === "backup" ? "Backup downloaded. Keep it somewhere safe." : "Downloaded.") },
  );

function Export() {
  const { workspace } = useSession();
  const [from, setFrom] = useState(() => isoDay(Date.now() - 30 * 86_400_000));
  const [to, setTo] = useState(today);
  const [all, setAll] = useState(false);
  const save = useExport();
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label="From" type="date" value={from} max={to} disabled={all} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="To" type="date" value={to} min={from} disabled={all} onChange={(e) => setTo(e.target.value)} />
        <Check checked={all} onChange={(e) => setAll(e.target.checked)}>
          Everything, any date
        </Check>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {EXPORTS.map(([kind, label, help]) => (
          <ExportCard key={kind} title={label} help={help}>
            <Button size="sm" variant="quiet" icon="i-down" busy={save.busyOn(kind)} disabled={save.busy} onClick={() => save.run(kind, all || kind === "products" || !from || !to ? null : { from, to })}>
              CSV
            </Button>
          </ExportCard>
        ))}
        {(workspace.role === "OWNER" || workspace.role === "ADMIN") && (
          <ExportCard title="Full backup" help="Everything in one file (JSON): customers, orders, products, stock, settings. No passwords or API keys.">
            <Button size="sm" icon="i-down" busy={save.busyOn("backup")} disabled={save.busy} onClick={() => save.run("backup")}>
              Download
            </Button>
          </ExportCard>
        )}
      </ul>
      <Note>CSV files open in Excel and Google Sheets. Bangla text is kept.</Note>
    </div>
  );
}

function ExportCard({ title, help, children }: { title: string; help: string; children: ReactNode }) {
  return (
    <Card as="li" className="grid-cols-[minmax(0,1fr)_auto] items-start">
      <div>
        <h2 className="text-base">{title}</h2>
        <p className="mt-0.5 text-xs text-muted">{help}</p>
      </div>
      {children}
    </Card>
  );
}

interface ImportResult {
  format: string;
  orders: number;
  created: number;
  skipped: { ref: string; reason: string }[];
  errors: { ref: string; error: string }[];
  unmatchedSkus: string[];
  preview?: { ref: string; customer: string; phone: string; items: string; totalPaisa: number; status: OrderStatus; date: string }[];
}
const importable = (r: ImportResult) => r.orders - r.skipped.length - r.errors.length;

function ImportOrders() {
  const [file, setFile] = useState<File | null>(null);
  const [format, setFormat] = useState("auto");
  const [takeStock, setTakeStock] = useState(false);
  const [checked, setChecked] = useState<ImportResult | null>(null);
  const [saved, setSaved] = useState<ImportResult | null>(null);
  const read = useAction(async (dryRun: boolean) => api.post<ImportResult>("/import/orders", { csv: await (file as File).text(), format, takeStock, dryRun }), {
    refresh: ["orders", "contacts", "dashboard", "products"],
    done: (r, dry) => (dry ? null : `${r.created} orders imported.`),
  });
  // A different file or format has to be checked again before it can be imported.
  const reset = () => {
    setChecked(null);
    setSaved(null);
  };
  return (
    <div className="grid max-w-4xl gap-4">
      <p className="max-w-[75ch] text-sm">
        Export the orders from your old store as CSV, then drop the file here. <strong>WooCommerce</strong> and <strong>Shopify</strong> exports are read as they are; any other CSV works if it has columns like order number, name, phone, address, product or SKU, quantity and price.
      </p>
      <FileDrop
        label="Choose a CSV file or drop it here"
        accept=".csv,text/csv"
        file={file}
        onFile={(f) => {
          setFile(f);
          reset();
        }}
      />
      <FieldRow>
        <SelectField
          label="The file is from"
          value={format}
          onChange={(e) => {
            setFormat(e.target.value);
            reset();
          }}
          options={[
            ["auto", "Find out from the columns"],
            ["woocommerce", "WooCommerce"],
            ["shopify", "Shopify"],
            ["generic", "Something else"],
          ]}
        />
        <Check checked={takeStock} onChange={(e) => setTakeStock(e.target.checked)} help="Only for orders not yet sent. Old, delivered orders shouldn't change today's stock.">
          Take the items out of stock
        </Check>
      </FieldRow>
      <Actions>
        <Button
          variant="quiet"
          disabled={!file || read.busy}
          busy={read.busyOn(true)}
          onClick={async () => {
            const r = await read.run(true);
            if (r) setChecked(r);
          }}
        >
          Check the file
        </Button>
        <Button
          disabled={!file || !checked || importable(checked) < 1 || read.busy}
          busy={read.busyOn(false)}
          onClick={async () => {
            const r = await read.run(false);
            if (!r) return;
            setChecked(null);
            setSaved(r);
            setFile(null);
          }}
        >
          Import{checked && importable(checked) > 0 ? ` ${plural(importable(checked), "order")}` : ""}
        </Button>
      </Actions>
      <div aria-live="polite">{(saved ?? checked) && <ImportReport result={(saved ?? checked) as ImportResult} dry={!saved} />}</div>
    </div>
  );
}

function ImportReport({ result: r, dry }: { result: ImportResult; dry: boolean }) {
  return (
    <div className="grid gap-4">
      <p>
        <strong>{dry ? `${num(importable(r))} of ${num(r.orders)} orders can be imported` : `${num(r.created)} orders imported`}</strong> <span className="text-sm text-muted">(read as {r.format})</span>
      </p>
      {r.unmatchedSkus.length > 0 && (
        <Alert tone="hold" title={`${r.unmatchedSkus.length} products not found here`}>
          They are imported by name without linking to Inventory, so stock and profit skip them: {r.unmatchedSkus.slice(0, 8).join(", ")}
          {r.unmatchedSkus.length > 8 && "…"}. Add products with the same SKU first to link them.
        </Alert>
      )}
      {r.skipped.length > 0 && <Problems title={`${r.skipped.length} skipped`} rows={r.skipped.map((x) => [x.ref, x.reason])} />}
      {r.errors.length > 0 && <Problems open title={`${r.errors.length} with problems`} rows={r.errors.map((x) => [x.ref, x.error])} />}
      {r.preview && r.preview.length > 0 && (
        <Table head={["Order", "Customer", "Items", { label: "Total", num: true }, "Status", "Date"]} caption="First orders in the file">
          {r.preview.map((p) => (
            <Tr key={p.ref}>
              <Td className="fig">{p.ref}</Td>
              <Td className="max-lg:order-3 max-lg:col-span-2">
                {p.customer}
                <span className="fig block text-xs text-muted">{p.phone}</span>
              </Td>
              <Td className="max-lg:order-4 max-lg:col-span-2">{p.items}</Td>
              <Td num>{money(p.totalPaisa)}</Td>
              <Td className="max-lg:order-5">
                <StatusChip status={p.status} />
              </Td>
              <Td muted className="whitespace-nowrap max-lg:order-6">
                {day(p.date)}
              </Td>
            </Tr>
          ))}
        </Table>
      )}
    </div>
  );
}

function Problems({ title, rows, open }: { title: string; rows: [string, string][]; open?: boolean }) {
  return (
    <details open={open} className="text-sm">
      <summary className="cursor-pointer font-medium">{title}</summary>
      <ul className="mt-2 grid gap-1 text-ink-2">
        {rows.slice(0, 30).map(([ref, why], i) => (
          <li key={i}>
            <span className="fig">{ref}</span>: {why}
          </li>
        ))}
      </ul>
    </details>
  );
}

function ImportProducts() {
  const { flag } = useSession();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<{ created: number; updated: number; errors: string[] } | null>(null);
  const send = useAction(async () => api.post<{ created: number; updated: number; errors: string[] }>("/products/import", { csv: await (file as File).text() }), { refresh: ["products", "stock", "locations"] });
  const save = useExport();
  return (
    <div className="grid max-w-3xl gap-4">
      <p className="max-w-[75ch] text-sm">
        A CSV with columns <code>sku</code>, <code>name</code>, <code>price</code>, and optionally <code>cost</code>, <code>stock</code>, <code>barcode</code>. Add a column per outlet like <code>stock: Dhanmondi outlet</code> to set stock there. Existing SKUs are updated.
      </p>
      <FileDrop
        label="Choose a CSV file or drop it here"
        accept=".csv,text/csv"
        file={file}
        onFile={(f) => {
          setFile(f);
          setResult(null);
        }}
      />
      <Actions>
        <Button
          disabled={!file}
          busy={send.busy}
          onClick={async () => {
            const r = await send.run();
            if (!r) return;
            setResult(r);
            setFile(null);
          }}
        >
          Import products
        </Button>
        {flag("export") && (
          <Button variant="plain" busy={save.busy} onClick={() => save.run("products")}>
            Download the current products as a template
          </Button>
        )}
      </Actions>
      {result && (
        <Alert tone={result.errors.length ? "hold" : "ok"} icon={result.errors.length ? "i-alert" : "i-check"} title={`${num(result.created)} added, ${num(result.updated)} updated.`}>
          {result.errors.slice(0, 5).map((e) => (
            <span key={e} className="block">
              {e}
            </span>
          ))}
        </Alert>
      )}
    </div>
  );
}
