"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Loaded } from "@/components/ui/loaded";
import { Empty, Page, PageHead } from "@/components/ui/page";
import { Split } from "@/components/ui/split";
import { Table, Td, Tr } from "@/components/ui/table";
import { UrlSearch } from "@/components/ui/url-search";
import { cn } from "@/lib/cn";
import { money, num, pct, plural } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import type { Outlet, Product } from "@/lib/types";
import { ProductPanel } from "./product-panel";
import { levelsOf, useOutlets, useProducts } from "./stock";

export function InventoryScreen() {
  const { id } = useParams<{ id?: string }>();
  const url = useUrlState();
  const { can } = useSession();
  const products = useProducts();
  const outlets = useOutlets().data ?? [];
  const q = url.get("q").toLowerCase();
  return (
    <Page wide>
      <Split
        wide
        open={Boolean(id)}
        back={url.href({}, "/inventory")}
        label="Product details"
        top={
          <>
            <PageHead
              title="Inventory"
              actions={
                <>
                  <ButtonLink size="sm" variant="quiet" icon="i-pin" href="/outlets">
                    Outlets and stock
                  </ButtonLink>
                  {can("products", "manage") && (
                    <ButtonLink size="sm" icon="i-plus" href="/inventory/new" scroll={false}>
                      Add product
                    </ButtonLink>
                  )}
                </>
              }
            >
              <Summary products={products.data} outlets={outlets} />
            </PageHead>
            <UrlSearch label="Search products" placeholder="Name, SKU or barcode" className="max-w-md" />
          </>
        }
        list={
          <Loaded query={products}>
            {(all) => {
              const rows = all.filter((p) => !q || `${p.name} ${p.sku} ${p.barcode ?? ""}`.toLowerCase().includes(q));
              return rows.length ? <ProductTable rows={rows} outlets={outlets} current={id} /> : <Empty title="No products">{q ? "Nothing matches that search." : "Add your first product, or import them from a CSV in Import and export."}</Empty>;
            }}
          </Loaded>
        }
        panel={
          <Loaded query={products}>
            {(all) => {
              const product = all.find((p) => p.id === id);
              if (id === "new" && can("products", "manage")) return <ProductPanel key="new" outlets={outlets} />;
              if (product) return <ProductPanel key={product.id} product={product} outlets={outlets} />;
              return <Empty title="Pick a product">Set its cost line by line so profit is right, give it a barcode for the scanner, and see its stock at every outlet.</Empty>;
            }}
          </Loaded>
        }
      />
    </Page>
  );
}

function Summary({ products, outlets }: { products?: Product[]; outlets: Outlet[] }) {
  const profit = useSession().flag("seeProfit");
  if (!products) return "Products, prices, cost and stock.";
  const worth = products.reduce((n, p) => n + p.stock * (p.costPaisa || 0), 0);
  const noCost = products.filter((p) => p.active && !p.costPaisa).length;
  return (
    <>
      {plural(products.length, "product")}
      {outlets.length > 1 && ` across ${outlets.length} outlets`}.{profit && ` Stock worth ${money(worth)} at cost.`}
      {profit && noCost > 0 && (
        <>
          {" "}
          <strong className="font-medium text-ink">{plural(noCost, "product has", "products have")} no cost price</strong>, so their profit is overstated.
        </>
      )}
    </>
  );
}

function ProductTable({ rows, outlets, current }: { rows: Product[]; outlets: Outlet[]; current?: string }) {
  const url = useUrlState();
  const profit = useSession().flag("seeProfit");
  const wide = "max-xl:hidden";
  return (
    <Table head={["Product", { label: "Price", num: true }, ...(profit ? [{ label: "Cost", num: true, className: wide }, { label: "Margin", num: true, className: wide }] : []), { label: "Stock", num: true }]} caption="Products">
      {rows.map((p) => {
        const href = url.href({}, `/inventory/${p.id}`);
        const levels = levelsOf(p, undefined, outlets);
        return (
          <Tr key={p.id} href={href} selected={p.id === current} className={cn(!p.active && "opacity-60")}>
            <Td className="max-lg:row-span-2">
              <span className="flex items-center gap-3">
                <Thumb product={p} />
                <span className="min-w-0">
                  <Link href={href} scroll={false}>
                    {p.name}
                  </Link>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                    <span className="fig">{p.sku}</span>
                    {p.variants.length > 0 && <span>{plural(p.variants.length, "option")}</span>}
                    {!p.active && <Chip tone="quiet">Archived</Chip>}
                  </span>
                </span>
              </span>
            </Td>
            <Td num>{money(p.pricePaisa)}</Td>
            {profit && (
              <>
                <Td num className={wide}>
                  {p.costPaisa ? money(p.costPaisa) : <Chip tone="warn">Not set</Chip>}
                </Td>
                <Td num className={wide}>
                  {p.costPaisa && p.pricePaisa ? pct(((p.pricePaisa - p.costPaisa) / p.pricePaisa) * 100) : "–"}
                </Td>
              </>
            )}
            <Td num className={cn("whitespace-nowrap", p.stock === 0 ? "text-error" : p.lowStock && "text-warn")}>
              {num(p.stock)}
              {outlets.length > 1 && (
                <span className="block font-sans text-2xs text-muted" title={outlets.map((o) => `${o.name}: ${levels[o.id] ?? 0}`).join("\n")}>
                  {outlets
                    .slice(0, 4)
                    .map((o) => num(levels[o.id]))
                    .join(" / ")}
                </span>
              )}
            </Td>
          </Tr>
        );
      })}
    </Table>
  );
}

/** The first picture of a product, or a quiet box when it has none. */
export function Thumb({ product, className }: { product: Pick<Product, "images">; className?: string }) {
  const src = product.images[0];
  const look = cn("size-10 shrink-0 rounded-input bg-paper-3 object-cover", className);
  return src ? <img src={src} alt="" loading="lazy" className={look} /> : <span aria-hidden="true" className={look} />;
}
