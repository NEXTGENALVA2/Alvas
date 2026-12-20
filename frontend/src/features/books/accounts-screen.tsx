"use client";

import Link from "next/link";
import { Button, IconButton } from "@/components/ui/button";
import { askText, confirmAction } from "@/components/ui/confirm";
import { Form, Switch, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Facts, Kpis, Note, Overline, Page, PageHead } from "@/components/ui/page";
import { MonthNav, useMonth } from "@/components/ui/period";
import { Table, Td, Tr } from "@/components/ui/table";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { currencySymbol, isoDay, money, num, pct, toTaka } from "@/lib/format";
import { monthName } from "@/lib/period";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import { CategoryField, Spending } from "./spending";
import { MissingCosts, Statement, TopProducts, tradingLines } from "./statement";
import { BOOKS_DATA, type MonthBooks, type RecurringCost } from "./types";

/** Change from the month before: "12% more than November". */
function against(now: number, before: number, month: string) {
  if (!before) return undefined;
  const change = Math.round(((now - before) / Math.abs(before)) * 100);
  const name = monthName(month).split(" ")[0];
  return change === 0 ? `same as ${name}` : `${num(Math.abs(change))}% ${change > 0 ? "more" : "less"} than ${name}`;
}
const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

export function AccountsScreen() {
  const { month, now } = useMonth();
  const books = useApi<MonthBooks>(`/accounts/month?month=${month}`, { keep: true });
  const [y, m] = month.split("-").map(Number);
  const last = isoDay(new Date(y, m, 0));
  return (
    <Page>
      <PageHead title="Monthly books" actions={<MonthNav month={month} now={now} />}>
        One month on one page: sales, product cost, salaries, bills and one-off spending, and where money was lost. Monthly bills and paid salaries are added by themselves.
      </PageHead>
      <Loaded query={books}>
        {(b) => (
          <div className={cn("grid gap-8 transition-opacity", books.isPlaceholderData && "opacity-60")}>
            <Summary books={b} />
            <MissingCosts items={b.losses.itemsWithoutCost} />
            <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-2">
              <ProfitOfMonth books={b} />
              <div className="grid gap-10">
                <Losses losses={b.losses} />
                <TopProducts rows={b.pl.topProducts.slice(0, 6)} />
              </div>
            </div>
          </div>
        )}
      </Loaded>
      <MonthlyBills />
      <Spending from={`${month}-01`} to={last} title={`Spending in ${monthName(month)}`} />
    </Page>
  );
}

function Summary({ books: { pl, prev, costs, month, partial } }: { books: MonthBooks }) {
  const net = pl.netProfitPaisa;
  return (
    <div className="grid gap-2">
      <Kpis
        className="sm:grid-cols-4"
        items={[
          { label: "Sales", value: money(pl.revenuePaisa), note: against(pl.revenuePaisa, prev.revenuePaisa, prev.month) },
          { label: "Gross profit", value: money(pl.grossProfitPaisa), note: `margin ${pct(pl.grossMarginPct, 1)}` },
          { label: "Costs", value: money(costs.totalPaisa + pl.adSpend.totalPaisa), note: `with ${money(pl.adSpend.totalPaisa)} on ads` },
          { label: net < 0 ? "Net loss" : "Net profit", value: money(net), tone: net < 0 ? "bad" : "good", note: against(net, prev.netProfitPaisa, prev.month) },
        ]}
      />
      {partial && <p className="text-xs text-muted">{monthName(month)} is not over yet. These are the figures so far.</p>}
    </div>
  );
}

function ProfitOfMonth({ books: { pl, costs, payroll, month } }: { books: MonthBooks }) {
  const canTeam = useSession().can("team");
  const payrollLink = (text: string) => (canTeam ? <Link href={`/team/payroll?m=${month}`}>{text}</Link> : text);
  return (
    <section className="grid gap-4">
      <h2 className="text-lg">Profit and loss</h2>
      <Statement
        caption={`Profit and loss for ${monthName(month)}`}
        net={pl.netProfitPaisa}
        lines={[
          ...tradingLines(pl),
          { label: "Salaries", paisa: costs.salaryPaisa, out: true, hint: payroll ? `payroll ${payroll.status}${payroll.unpaid ? `, ${num(payroll.unpaid)} unpaid` : ""}` : "no payroll yet" },
          { label: "Monthly bills", paisa: costs.monthlyPaisa, out: true, hint: "rent, internet, software" },
          { label: "Other spending", paisa: costs.oneOffPaisa, out: true },
        ]}
      />
      {!payroll ? (
        <Note icon="i-users">{payrollLink(`Make the payroll for ${monthName(month)}`)} so salaries count here.</Note>
      ) : (
        payroll.unpaid > 0 && (
          <Note icon="i-users">
            {num(payroll.unpaid)} salaries are not paid yet, so they are not counted. {payrollLink("Open payroll")}
          </Note>
        )
      )}
      {costs.byCategory.length > 0 && (
        <div className="grid gap-2">
          <Overline>Costs by category</Overline>
          <Facts items={costs.byCategory.map((c) => [c.category, money(c.amountPaisa)] as const)} />
        </div>
      )}
    </section>
  );
}

function Losses({ losses: l }: { losses: MonthBooks["losses"] }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-lg">Where money was lost</h2>
      <Facts
        items={[
          ["Returned parcels", `${num(l.returnedOrders)}, ${pct(l.returnRatePct, 1)} of orders`],
          ["Sales that came back", money(l.returnedValuePaisa)],
          ["Courier fees paid for returns", money(l.returnCourierFeesPaisa)],
          ["Cancelled orders", num(l.cancelledOrders)],
          ["Discounts given", money(l.discountsPaisa)],
        ]}
      />
      {l.belowCost.length > 0 ? (
        <Table scroll head={["Sold for less than cost", { label: "Sold", num: true }, { label: "Lost", num: true }]} caption="Sold for less than they cost">
          {l.belowCost.map((b) => (
            <Tr key={b.name}>
              <Td>{b.name}</Td>
              <Td num>{num(b.quantity)}</Td>
              <Td num className="text-error">
                {money(-b.lossPaisa)}
              </Td>
            </Tr>
          ))}
        </Table>
      ) : (
        <p className="text-sm text-muted">Nothing was sold for less than it cost.</p>
      )}
    </section>
  );
}

/** Rent, internet and subscriptions: written down once, added to every month. */
function MonthlyBills() {
  const { can, flag } = useSession();
  const editable = can("reports", "manage");
  const bills = useApi<{ monthlyTotalPaisa: number; categories: string[]; items: RecurringCost[] }>("/costs/recurring");
  const add = useAction((v: Record<string, string>) => api.post("/costs/recurring", { name: v.name, category: v.category, amount: Number(v.amount), dayOfMonth: Number(v.day) || 1 }), { refresh: BOOKS_DATA, done: "Monthly bill added. It counts from this month." });
  const change = useAction((id: string, body: { active?: boolean; amount?: number }) => api.patch(`/costs/recurring/${id}`, body), { refresh: BOOKS_DATA, done: (_r, _id, body) => (body.active === false ? "Stopped. Past months stay as they are." : "Saved.") });
  const remove = useAction((id: string) => api.del(`/costs/recurring/${id}`), { refresh: BOOKS_DATA, done: "Deleted." });
  const changeAmount = async (c: RecurringCost) => {
    const v = await askText(`Monthly amount for ${c.name}`, `Amount ${currencySymbol()}`, { initial: toTaka(c.amountPaisa), type: "number", body: "Months already in the books keep the old amount." });
    if (v !== null && Number(v) > 0) void change.run(c.id, { amount: Number(v) });
  };
  return (
    <section className="grid gap-4">
      <h2 className="text-lg">
        Monthly bills {bills.data && bills.data.monthlyTotalPaisa > 0 && <span className="text-base font-normal text-muted">{money(bills.data.monthlyTotalPaisa)} a month</span>}
      </h2>
      {editable && (
        <Form className="items-end sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_minmax(0,1fr)_6rem_auto]" onSubmit={async (v, form) => (await add.run(v)) !== undefined && form.reset()}>
          <TextField label="Name" name="name" required maxLength={80} placeholder="Shop rent" />
          <CategoryField id="bill-categories" categories={bills.data?.categories ?? []} placeholder="Rent" />
          <TextField label={`Amount ${currencySymbol()}`} name="amount" type="number" min="0.01" step="0.01" required />
          <TextField label="Day" name="day" type="number" min={1} max={31} defaultValue={1} />
          <Button type="submit" busy={add.busy}>
            Add bill
          </Button>
        </Form>
      )}
      <Loaded query={bills}>
        {({ items }) =>
          items.length ? (
            <ul className="grid">
              {items.map((c) => (
                <li key={c.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-rule py-2 text-sm", !c.active && "opacity-60")}>
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="font-medium">{c.name}</p>
                    <p className="text-xs text-muted">{[c.category, c.vendor, `every month on the ${nth(c.dayOfMonth)} since ${monthName(c.startMonth)}`].filter(Boolean).join(", ")}</p>
                  </div>
                  <strong className="fig font-medium">{money(c.amountPaisa)}</strong>
                  {editable && (
                    <div className="-mr-2 flex items-center gap-1">
                      <Button size="sm" variant="plain" onClick={() => void changeAmount(c)}>
                        Change amount
                      </Button>
                      <Switch checked={c.active} label={`${c.name}: add it every month`} title={c.active ? "On" : "Off"} onChange={(active) => void change.run(c.id, { active })} />
                      {flag("delete") && <IconButton icon="i-trash" size={16} label={`Delete ${c.name}`} onClick={async () => (await confirmAction(`Delete ${c.name}?`, { body: "Months already in the books stay as they are.", action: "Delete", danger: true })) && void remove.run(c.id)} />}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Add rent, electricity, internet and subscriptions once. They are added to every month by themselves.</p>
          )
        }
      </Loaded>
    </section>
  );
}
