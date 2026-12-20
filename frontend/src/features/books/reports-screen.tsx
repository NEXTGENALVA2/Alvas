"use client";

import { ColumnChart } from "@/components/charts/column-chart";
import { Loaded } from "@/components/ui/loaded";
import { Page, PageHead } from "@/components/ui/page";
import { RangePicker, useRange } from "@/components/ui/period";
import { Table, Td, Tr } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { day, dayYear, money, moneyShort, num, pct } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { dayDate, monthName } from "@/lib/period";
import { useApi } from "@/lib/query";
import { AdsAgainstSales } from "./ads-sales";
import { Spending } from "./spending";
import { MissingCosts, Statement, TopProducts, tradingLines } from "./statement";
import type { MonthTotals, ProfitLoss } from "./types";

const SOURCE: Record<string, string> = { ONLINE: "Chat and social", POS: "Shop counter", STOREFRONT: "Website" };
const MONTHLY = [
  { key: "sales", name: "Sales" },
  { key: "net", name: "Net profit" },
];

export function ReportsScreen({ tab: asked }: { tab?: string }) {
  const tab = asked === "ads" ? "ads" : "profit";
  const { href } = useUrlState();
  const { from, to } = useRange();
  const dates = `${day(dayDate(from))} to ${dayYear(dayDate(to))}`;
  return (
    <Page>
      <PageHead title="Profit and loss" actions={<RangePicker />}>
        {tab === "ads" ? `${dates}: what your ads cost against the orders they really brought, not what the ad platform claims.` : `${dates}, from orders, counter sales, ad spend and running costs.`}
      </PageHead>
      <Tabs
        label="Reports"
        value={tab}
        items={[
          { key: "profit", label: "Profit and loss", href: href({}, "/reports") },
          { key: "ads", label: "Ads against sales", href: href({}, "/reports/ads") },
        ]}
      />
      {tab === "ads" ? <AdsAgainstSales from={from} to={to} /> : <Profit from={from} to={to} />}
    </Page>
  );
}

function Profit({ from, to }: { from: string; to: string }) {
  const report = useApi<ProfitLoss>(`/reports/profit?from=${from}&to=${to}`, { keep: true });
  const months = useApi<MonthTotals[]>("/reports/profit/monthly?months=6");
  return (
    <Loaded query={report}>
      {(pl) => (
        <>
          <MissingCosts items={pl.itemsWithoutCost} />
          <div className={cn("grid items-start gap-x-12 gap-y-10 transition-opacity lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]", report.isPlaceholderData && "opacity-60")}>
            <div className="grid gap-6">
              <div className="grid gap-1.5">
                <p className={cn("text-[clamp(2.75rem,7vw,4.25rem)] leading-none font-semibold tracking-[-0.045em]", pl.netProfitPaisa < 0 && "text-error")}>{money(pl.netProfitPaisa)}</p>
                <p className="max-w-[36ch] text-lg leading-snug">net {pl.netProfitPaisa < 0 ? "loss" : "profit"} after product cost, couriers, ads and running costs.</p>
                <p className="text-sm text-muted">
                  {num(pl.orders)} sales, gross margin {pct(pl.grossMarginPct, 1)}
                </p>
              </div>
              <Statement caption="Profit and loss" net={pl.netProfitPaisa} lines={[...tradingLines(pl), { label: "Running costs", paisa: pl.expenses.totalPaisa, out: true, hint: "rent, salaries, bills" }]} />
              {pl.taxCollectedPaisa > 0 && <p className="text-xs text-muted">VAT collected, {money(pl.taxCollectedPaisa)}, is owed to the government and is not counted as sales.</p>}
            </div>
            <div className="grid gap-10">
              <Loaded query={months}>
                {(rows) => <ColumnChart title="Last six months" format={money} tick={moneyShort} series={MONTHLY} columns={rows.map((m) => ({ key: m.month, title: monthName(m.month), label: monthName(m.month, "short").slice(0, 3), values: { sales: m.revenuePaisa, net: m.netProfitPaisa } }))} />}
              </Loaded>
              <section className="grid gap-2">
                <h2 className="text-lg">Where sales came from</h2>
                {pl.bySource.length ? (
                  <Table scroll head={["From", { label: "Orders", num: true }, { label: "Sales", num: true }, { label: "Gross profit", num: true }]} caption="Sales by source">
                    {pl.bySource.map((s) => (
                      <Tr key={s.source}>
                        <Td>{SOURCE[s.source] ?? s.source}</Td>
                        <Td num>{num(s.orders)}</Td>
                        <Td num>{money(s.revenuePaisa)}</Td>
                        <Td num>{money(s.grossProfitPaisa)}</Td>
                      </Tr>
                    ))}
                  </Table>
                ) : (
                  <p className="text-sm text-muted">No sales in these dates.</p>
                )}
              </section>
              <TopProducts rows={pl.topProducts} />
            </div>
          </div>
          <Spending from={from} to={to} title="Running costs" />
        </>
      )}
    </Loaded>
  );
}
