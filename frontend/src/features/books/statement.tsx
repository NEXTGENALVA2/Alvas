import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { money, num, plural } from "@/lib/format";
import type { ProfitLoss } from "./types";

export interface StatementLine {
  label: string;
  paisa: number;
  /** Money going out. */
  out?: boolean;
  hint?: ReactNode;
  /** A sum of the lines above. */
  sum?: boolean;
}

/** The lines both reports share, down to what is left before running costs. */
export function tradingLines(pl: ProfitLoss): StatementLine[] {
  return [
    { label: "Sales", paisa: pl.revenuePaisa, hint: pl.discountsPaisa ? `${plural(pl.orders, "order")}, after ${money(pl.discountsPaisa)} discounts` : plural(pl.orders, "order") },
    { label: "Cost of goods sold", paisa: pl.cogsPaisa, out: true },
    { label: "Gross profit", paisa: pl.grossProfitPaisa, sum: true },
    { label: "Delivery charges collected", paisa: pl.deliveryIncomePaisa },
    { label: "Courier fees", paisa: pl.courierFeesPaisa, out: true },
    { label: "Returned parcels", paisa: pl.returns.courierFeesPaisa, out: true, hint: plural(pl.returns.orders, "return") },
    { label: "Ad spend", paisa: pl.adSpend.totalPaisa, out: true, hint: pl.adSpend.byPlatform.some((a) => !a.counted) && "accounts in other currencies not counted" },
  ];
}

/** A profit and loss statement: what came in, what went out, what is left. */
export function Statement({ lines, net, caption }: { lines: StatementLine[]; net: number; caption: string }) {
  return (
    <table className="w-full border-collapse text-sm">
      <caption className="sr-only">{caption}</caption>
      <tbody>
        {lines.map((l) => (
          <tr key={l.label} className="border-b border-rule">
            <th scope="row" className={cn("py-2 pr-3 text-left", l.sum ? "font-semibold" : "font-normal")}>
              {l.label}
              {l.hint && <span className="block text-xs font-normal text-muted">{l.hint}</span>}
            </th>
            <td className={cn("fig py-2 text-right align-top", l.sum && "font-semibold")}>{money(l.out ? -l.paisa : l.paisa)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="text-base">
          <th scope="row" className="border-t-2 border-ink pt-3 text-left font-semibold">
            {net < 0 ? "Net loss" : "Net profit"}
          </th>
          <td className={cn("border-t-2 border-ink pt-3 text-right font-semibold tabular-nums", net < 0 ? "text-error" : "text-success")}>{money(net)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

export function MissingCosts({ items }: { items: number }) {
  if (!items) return null;
  return (
    <Alert
      tone="hold"
      title={`${plural(items, "item")} sold without a cost price`}
      actions={
        <ButtonLink size="sm" variant="quiet" href="/inventory">
          Open Inventory
        </ButtonLink>
      }
    >
      Their whole price counts as profit. Set cost prices to see the real number.
    </Alert>
  );
}

export function TopProducts({ rows }: { rows: ProfitLoss["topProducts"] }) {
  return (
    <section className="grid content-start gap-2">
      <h2 className="text-lg">Most profitable products</h2>
      {rows.length ? (
        <Table scroll head={["Product", { label: "Sold", num: true }, { label: "Profit", num: true }, { label: "Margin", num: true }]} caption="Most profitable products">
          {rows.map((t) => (
            <Tr key={t.name}>
              <Td>{t.name}</Td>
              <Td num>{num(t.quantity)}</Td>
              <Td num>{money(t.profitPaisa)}</Td>
              <Td num muted>
                {t.revenuePaisa ? `${Math.round((t.profitPaisa / t.revenuePaisa) * 100)}%` : "–"}
              </Td>
            </Tr>
          ))}
        </Table>
      ) : (
        <p className="text-sm text-muted">Nothing sold in these dates.</p>
      )}
    </section>
  );
}
