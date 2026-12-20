"use client";

import Link from "next/link";
import { ColumnChart } from "@/components/charts/column-chart";
import { Button, ButtonLink } from "@/components/ui/button";
import { Loaded } from "@/components/ui/loaded";
import { Alert, Card, Empty, Facts, Page, PageHead } from "@/components/ui/page";
import { MonthNav, useMonth } from "@/components/ui/period";
import { Table, Td, Tr } from "@/components/ui/table";
import { adLabel } from "@/features/orders/status";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { money, moneyIn, moneyShort, num } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { longDay, monthName } from "@/lib/period";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";

interface Results {
  spendMinor: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctrPct: number;
  cpcMinor: number;
  costPerResultMinor: number;
  roas: number;
}
interface AdsSummary {
  currency: string;
  total: Results;
  platforms: (Results & { provider: string; name: string; currency: string })[];
  campaigns: (Results & { provider: string; campaignId: string; name: string; currency: string })[];
  days: ({ day: string } & Record<string, number | string>)[];
  trend: { month: string; provider: string; currency: string; spendMinor: number; conversions: number }[];
  accounts: { id: string; provider: string; lastError: string | null }[];
  shopSales: { revenuePaisa: number; blendedRoas: number };
}

export function AdsScreen() {
  const { month, now } = useMonth();
  const { can } = useSession();
  const summary = useApi<AdsSummary>(`/ads/summary?month=${month}`, { keep: true });
  const sync = useAction(() => api.post<{ results: { provider: string; error?: string }[] }>("/ads/sync"), {
    refresh: ["ads", "reports"],
    done: ({ results }) => {
      const bad = results.filter((r) => r.error);
      return bad.length ? `Synced, but ${bad.map((r) => adLabel(r.provider)).join(", ")} failed.` : "Synced the last 30 days.";
    },
  });
  const connected = summary.data ? summary.data.accounts.length > 0 : false;
  return (
    <Page>
      <PageHead
        title="Ads manager"
        actions={
          connected && (
            <>
              <MonthNav month={month} now={now} />
              {can("ads", "manage") && (
                <Button size="sm" variant="quiet" busy={sync.busy} onClick={() => sync.run()}>
                  Sync now
                </Button>
              )}
              {can("settings") && (
                <ButtonLink size="sm" variant="plain" href="/store/ads">
                  Accounts
                </ButtonLink>
              )}
            </>
          )
        }
      >
        Spend and results for {monthName(month)} from Meta, TikTok and Google, side by side.
      </PageHead>
      <Loaded query={summary}>
        {(s) =>
          s.accounts.length ? (
            <div className={cn("grid gap-8 transition-opacity", summary.isPlaceholderData && "opacity-60")}>
              <Platforms summary={s} />
              {s.accounts.some((a) => a.lastError) && (
                <Alert title="A sync failed">
                  {s.accounts
                    .filter((a) => a.lastError)
                    .map((a) => `${adLabel(a.provider)}: ${a.lastError}`)
                    .join(" ")}
                </Alert>
              )}
              {s.days.length > 0 && (
                <ColumnChart
                  title="Spend per day"
                  stacked
                  total={s.platforms.length > 1 ? "Together" : undefined}
                  format={money}
                  tick={moneyShort}
                  series={s.platforms.map((p) => ({ key: p.provider, name: adLabel(p.provider) }))}
                  columns={s.days.map((d, i) => ({ key: d.day, title: longDay(d.day), label: i % 5 === 0 ? String(Number(d.day.slice(8))) : "", values: Object.fromEntries(s.platforms.map((p) => [p.provider, Number(d[p.provider] ?? 0)])) }))}
                />
              )}
              <Campaigns rows={s.campaigns} />
              <Trend summary={s} current={month} />
              <p className="text-sm text-muted">
                These are the platforms&apos; own numbers. <Link href="/reports/ads">Ads against sales</Link> shows what the ads really brought in.
              </p>
            </div>
          ) : (
            <Empty
              title="Connect an ad account"
              action={
                <ButtonLink size="sm" href="/store/ads">
                  Connect ad accounts
                </ButtonLink>
              }
            >
              Link your Meta, TikTok or Google ads account to see what you spend each month and what it brings back.
            </Empty>
          )
        }
      </Loaded>
    </Page>
  );
}

function Platforms({ summary: s }: { summary: AdsSummary }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card className="bg-paper-2 shadow-none">
        <h2 className="text-sm font-normal text-muted">All platforms</h2>
        <p className="text-2xl font-semibold tracking-tight">{moneyIn(s.total.spendMinor, s.currency)}</p>
        <Facts
          items={[
            ["Results", num(s.total.conversions)],
            ["Cost per result", moneyIn(s.total.costPerResultMinor, s.currency)],
            ["Return, as they count it", `${s.total.roas}×`],
            ["Your sales this month", money(s.shopSales.revenuePaisa)],
            ["All sales against spend", `${s.shopSales.blendedRoas}×`],
          ]}
        />
      </Card>
      {s.platforms.map((p) => (
        <Card key={p.provider}>
          <h2 className="text-sm font-normal text-muted">{p.name}</h2>
          <p className="text-2xl font-semibold tracking-tight">{moneyIn(p.spendMinor, p.currency)}</p>
          <Facts
            items={[
              ["Seen", num(p.impressions)],
              ["Clicks", `${num(p.clicks)} (${p.ctrPct}%)`],
              ["Cost per click", moneyIn(p.cpcMinor, p.currency)],
              ["Results", num(p.conversions)],
              ["Cost per result", p.conversions ? moneyIn(p.costPerResultMinor, p.currency) : "–"],
              ["Return", p.conversions ? `${p.roas}×` : "–"],
            ]}
          />
        </Card>
      ))}
    </div>
  );
}

function Campaigns({ rows }: { rows: AdsSummary["campaigns"] }) {
  return (
    <section className="grid gap-2">
      <h2 className="text-lg">Campaigns</h2>
      {rows.length ? (
        <Table scroll className="min-w-[560px]" head={["Campaign", { label: "Spend", num: true }, { label: "Clicks", num: true }, { label: "Results", num: true }, { label: "Cost per result", num: true }, { label: "Return", num: true }]} caption="Campaigns this month">
          {rows.map((c) => (
            <Tr key={`${c.provider}-${c.campaignId}`}>
              <Td>
                {c.name}
                <span className="block text-xs text-muted">{adLabel(c.provider)}</span>
              </Td>
              <Td num>{moneyIn(c.spendMinor, c.currency)}</Td>
              <Td num>{num(c.clicks)}</Td>
              <Td num>{num(c.conversions)}</Td>
              <Td num>{c.conversions ? moneyIn(c.costPerResultMinor, c.currency) : "–"}</Td>
              <Td num>{c.conversions ? `${c.roas}×` : "–"}</Td>
            </Tr>
          ))}
        </Table>
      ) : (
        <p className="text-sm text-muted">No campaign ran this month.</p>
      )}
    </section>
  );
}

function Trend({ summary: s, current }: { summary: AdsSummary; current: string }) {
  const { href } = useUrlState();
  const months = [...new Set(s.trend.map((t) => t.month))].sort().reverse();
  const providers = [...new Set(s.trend.map((t) => t.provider))];
  if (months.length < 2) return null;
  return (
    <section className="grid gap-2">
      <h2 className="text-lg">Month by month</h2>
      <Table scroll className="min-w-[560px]" head={["Month", ...providers.map((p) => ({ label: adLabel(p), num: true })), { label: "Together", num: true }, { label: "Results", num: true }]} caption="Ad spend per month">
        {months.map((m) => {
          const rows = s.trend.filter((t) => t.month === m);
          const link = href({ m });
          return (
            <Tr key={m} href={link} selected={m === current}>
              <Td>
                <Link href={link} scroll={false}>
                  {monthName(m, "short")}
                </Link>
              </Td>
              {providers.map((p) => {
                const x = rows.find((t) => t.provider === p);
                return (
                  <Td key={p} num>
                    {x ? moneyIn(x.spendMinor, x.currency) : "–"}
                  </Td>
                );
              })}
              <Td num>{moneyIn(rows.filter((t) => t.currency === s.currency).reduce((n, t) => n + t.spendMinor, 0), s.currency)}</Td>
              <Td num>{num(rows.reduce((n, t) => n + t.conversions, 0))}</Td>
            </Tr>
          );
        })}
      </Table>
    </section>
  );
}
