"use client";

import Link from "next/link";
import { ColumnChart } from "@/components/charts/column-chart";
import { Segmented } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Empty, Kpis, Page, PageHead } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { StatusChip, ViaChip } from "@/features/orders/status";
import { money, num, plural } from "@/lib/format";
import { useUrlState } from "@/lib/hooks";
import { longDay } from "@/lib/period";
import { useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import type { Order } from "@/lib/types";

interface Dashboard {
  aiShare: number;
  aiReplies: number;
  humanReplies: number;
  customerMessages: number;
  medianAiReplySeconds: number | null;
  ordersFromChat: number;
  orderValuePaisa: number;
  series: { day: string; weekday: string; ai: number; human: number }[];
  latestOrders: Order[];
}
type Period = "today" | "7d" | "30d";
const PERIODS = [
  ["today", "Today"],
  ["7d", "7 days"],
  ["30d", "30 days"],
] as const;
const TITLES: Record<Period, readonly [title: string, span: string]> = {
  today: ["Today", "Since midnight"],
  "7d": ["This week", "The last seven days"],
  "30d": ["The last 30 days", "The last thirty days"],
};
const REPLIES = [
  { key: "ai", name: "Answered by the AI" },
  { key: "human", name: "Answered by your team" },
];

export function DashboardScreen() {
  const url = useUrlState();
  const { workspace } = useSession();
  const asked = url.get("period") as Period;
  const period = asked in TITLES ? asked : "7d";
  const dashboard = useApi<Dashboard>(`/dashboard?period=${period}`, { keep: true });
  const [title, span] = TITLES[period];
  return (
    <Page>
      <PageHead title={`${title} at ${workspace.name}`} actions={<Segmented label="Period" small value={period} options={PERIODS} onChange={(p) => url.set({ period: p === "7d" ? null : p })} />}>
        {span}, live from your workspace.
      </PageHead>
      <Loaded query={dashboard}>
        {(d) => (
          <>
            <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div className="grid gap-6">
                <div className="grid gap-2">
                  <p className="text-[clamp(4rem,10vw,6.5rem)] leading-none font-semibold tracking-[-0.05em]">
                    {d.aiShare}
                    <span className="text-[0.5em] text-muted">%</span>
                  </p>
                  <p className="max-w-[34ch] text-lg leading-snug">of replies to customers were written by the AI with no one stepping in.</p>
                  <p className="text-sm text-muted">
                    {d.aiReplies + d.humanReplies ? `${num(d.aiReplies)} of ${num(d.aiReplies + d.humanReplies)} replies` : "No replies yet in this period"}
                    {d.customerMessages > 0 && `, for ${plural(d.customerMessages, "customer message")}`}.
                  </p>
                </div>
                <Kpis
                  items={[
                    { label: "Median AI reply", value: d.medianAiReplySeconds == null ? "–" : `${d.medianAiReplySeconds} s` },
                    { label: "Orders from chat", value: num(d.ordersFromChat) },
                    { label: "Order value", value: money(d.orderValuePaisa) },
                  ]}
                />
              </div>
              <ColumnChart
                title="Replies per day"
                stacked
                total="All replies"
                format={num}
                series={REPLIES}
                columns={d.series.map((x, i) => ({
                  key: x.day,
                  title: longDay(x.day),
                  label: period === "today" ? "Today" : period === "7d" ? x.weekday : i % 5 === 0 ? String(Number(x.day.slice(8))) : "",
                  values: { ai: x.ai, human: x.human },
                }))}
              />
            </div>
            <section className="grid gap-3">
              <h2 className="text-lg">Latest orders</h2>
              {d.latestOrders.length ? <LatestOrders orders={d.latestOrders} /> : <Empty title="No orders yet">Orders from chats, your website, calls and the shop counter show here.</Empty>}
            </section>
          </>
        )}
      </Loaded>
    </Page>
  );
}

function LatestOrders({ orders }: { orders: Order[] }) {
  return (
    <Table head={["Order", "Customer", "Came from", "Status", { label: "Total", num: true }]} caption="Latest orders">
      {orders.map((o) => (
        <Tr key={o.id} href={`/orders/${o.number}`}>
          <Td>
            <Link href={`/orders/${o.number}`} className="fig">
              {o.number}
            </Link>
          </Td>
          <Td className="max-lg:order-first">{o.customerName}</Td>
          <Td>
            <ViaChip via={o.via} />
          </Td>
          <Td className="max-lg:text-right">
            <StatusChip status={o.status} />
          </Td>
          <Td num>{money(o.totalPaisa)}</Td>
        </Tr>
      ))}
    </Table>
  );
}
