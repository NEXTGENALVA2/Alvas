"use client";

import { ColumnChart } from "@/components/charts/column-chart";
import { ButtonLink } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Loaded } from "@/components/ui/loaded";
import { Empty, Kpis } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { adLabel } from "@/features/orders/status";
import { cn } from "@/lib/cn";
import { money, moneyIn, moneyShort, num, pct } from "@/lib/format";
import { longDay } from "@/lib/period";
import { useApi } from "@/lib/query";

interface Campaign {
  key: string;
  provider: string;
  campaignName: string | null;
  currency: string;
  /** Found among the synced campaigns. */
  matched: boolean;
  /** Spent in the shop's own currency, so it can be set against sales. */
  comparable: boolean;
  spendMinor: number;
  platformConversions: number;
  orders: number;
  delivered: number;
  returned: number;
  cancelled: number;
  revenuePaisa: number;
  profitAfterAdsPaisa: number | null;
  roas: number | null;
  platformRoas: number | null;
  costPerOrderMinor: number | null;
  deliveryRatePct: number | null;
}
interface AdsSales {
  totals: {
    spendMinor: number;
    otherCurrencySpend: { provider: string; currency: string; spendMinor: number }[];
    adOrders: number;
    adRevenuePaisa: number;
    organicOrders: number;
    organicRevenuePaisa: number;
    adSharePct: number;
    roas: number | null;
    blendedRoas: number | null;
    costPerOrderMinor: number | null;
    profitAfterAdsPaisa: number;
    platformConversions: number;
  };
  campaigns: Campaign[];
  organic: { orders: number; delivered: number; returned: number; revenuePaisa: number; grossProfitPaisa: number };
  daily: { day: string; spendMinor?: number; adRevenuePaisa?: number }[];
}
const SERIES = [
  { key: "sales", name: "Sales from ads" },
  { key: "spend", name: "Ad spend" },
];
const times = (n: number | null) => (n == null ? "–" : `${n.toFixed(2)}×`);
const orDash = (paisa: number | null) => (paisa == null ? "–" : money(paisa));

export function AdsAgainstSales({ from, to }: { from: string; to: string }) {
  const report = useApi<AdsSales>(`/reports/ads-sales?from=${from}&to=${to}`, { keep: true });
  return (
    <Loaded query={report}>
      {({ totals: t, campaigns, organic, daily }) => (
        <div className={cn("grid gap-8 transition-opacity", report.isPlaceholderData && "opacity-60")}>
          <Kpis
            className="sm:grid-cols-3"
            items={[
              { label: "Ad spend", value: money(t.spendMinor), note: t.otherCurrencySpend.length ? `plus ${t.otherCurrencySpend.map((o) => `${moneyIn(o.spendMinor, o.currency)} on ${adLabel(o.provider)}`).join(", ")}` : undefined },
              { label: "Sales from ads", value: money(t.adRevenuePaisa), note: `${num(t.adOrders)} orders, ${pct(t.adSharePct)} of all sales` },
              { label: "Profit after ads", value: money(t.profitAfterAdsPaisa), tone: t.profitAfterAdsPaisa < 0 ? "bad" : "good", note: "after product cost, courier and ad spend" },
              { label: "Real return on ad spend", value: times(t.roas), note: `all sales against spend ${times(t.blendedRoas)}` },
              { label: "Cost per order", value: orDash(t.costPerOrderMinor), note: `the platforms counted ${num(t.platformConversions)} results` },
              { label: "Not from ads", value: money(t.organicRevenuePaisa), note: `${num(t.organicOrders)} orders` },
            ]}
          />
          {daily.length > 0 && (
            <ColumnChart
              title="Ad spend and the sales it brought, per day"
              format={money}
              tick={moneyShort}
              series={SERIES}
              columns={daily.map((d, i) => ({ key: d.day, title: longDay(d.day), label: daily.length <= 10 || i % Math.ceil(daily.length / 8) === 0 ? `${Number(d.day.slice(8))}` : "", values: { sales: d.adRevenuePaisa ?? 0, spend: d.spendMinor ?? 0 } }))}
            />
          )}
          <section className="grid gap-2">
            <h2 className="text-lg">By campaign</h2>
            {campaigns.length || organic.orders ? (
              <Campaigns campaigns={campaigns} organic={organic} />
            ) : (
              <Empty
                title="No ad spend or orders in these dates"
                action={
                  <ButtonLink size="sm" variant="quiet" href="/store/ads">
                    Connect ad accounts
                  </ButtonLink>
                }
              >
                Connect your ad accounts, and orders get matched to campaigns by themselves.
              </Empty>
            )}
          </section>
          <details className="max-w-[75ch] text-sm">
            <summary className="cursor-pointer font-medium">How orders are matched to ads</summary>
            <ul className="mt-2 grid list-disc gap-1.5 pl-5 text-ink-2">
              <li>
                Website orders: from the utm_source and utm_campaign in the ad&apos;s link. Add <code className="fig rounded bg-paper-3 px-1">?utm_source=facebook&amp;utm_campaign={"{{campaign.name}}"}</code> to your Meta ad links.
              </li>
              <li>Chat orders: from the ad the customer tapped before messaging (Click-to-Messenger and Click-to-WhatsApp ads).</li>
              <li>Phone and walk-in orders: set the ad by hand on the order.</li>
              <li>The real return counts the sales of orders that were not cancelled. Profit after ads takes away product cost, courier fees and the spend.</li>
            </ul>
          </details>
        </div>
      )}
    </Loaded>
  );
}

function Campaigns({ campaigns, organic }: Pick<AdsSales, "campaigns" | "organic">) {
  const n = (label: string) => ({ label, num: true });
  return (
    <Table scroll className="min-w-[880px]" head={["Campaign", n("Spend"), n("Platform says"), n("Orders"), n("Delivered"), n("Returned"), n("Sales"), n("Real return"), n("Per order"), n("Profit after ads")]} caption="Ad campaigns against real orders">
      {campaigns.map((c) => (
        <Tr key={c.key}>
          <Td className="min-w-52">
            {c.campaignName ?? "Unnamed campaign"}
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
              <Chip tone="quiet">{adLabel(c.provider)}</Chip>
              {!c.matched && "not in your synced campaigns"}
              {!c.comparable && `spent in ${c.currency}`}
            </span>
          </Td>
          <Td num>{c.spendMinor ? moneyIn(c.spendMinor, c.currency) : "–"}</Td>
          <Td num>
            {c.platformConversions ? num(c.platformConversions) : "–"}
            {c.platformConversions > 0 && c.platformRoas ? <span className="block text-xs text-muted">{times(c.platformRoas)}</span> : null}
          </Td>
          <Td num>
            {num(c.orders)}
            {c.cancelled > 0 && <span className="block text-xs text-muted">{num(c.cancelled)} cancelled</span>}
          </Td>
          <Td num>
            {num(c.delivered)}
            {c.deliveryRatePct != null && <span className="block text-xs text-muted">{pct(c.deliveryRatePct)}</span>}
          </Td>
          <Td num>{num(c.returned)}</Td>
          <Td num>{money(c.revenuePaisa)}</Td>
          <Td num className={cn(c.roas != null && c.roas < 1 && "text-error")}>
            {times(c.roas)}
          </Td>
          <Td num>{orDash(c.costPerOrderMinor)}</Td>
          <Td num className={cn(c.profitAfterAdsPaisa != null && (c.profitAfterAdsPaisa < 0 ? "text-error" : "text-success"))}>
            {orDash(c.profitAfterAdsPaisa)}
          </Td>
        </Tr>
      ))}
      <Tr className="bg-paper-2">
        <Td className="!pl-3">Not from an ad</Td>
        <Td num>–</Td>
        <Td num>–</Td>
        <Td num>{num(organic.orders)}</Td>
        <Td num>{num(organic.delivered)}</Td>
        <Td num>{num(organic.returned)}</Td>
        <Td num>{money(organic.revenuePaisa)}</Td>
        <Td num>–</Td>
        <Td num>–</Td>
        <Td num className="!pr-3">
          {money(organic.grossProfitPaisa)}
        </Td>
      </Tr>
    </Table>
  );
}
