"use client";

import { useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { Form, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Table, Td, Tr } from "@/components/ui/table";
import { api } from "@/lib/api";
import { currencySymbol, day, isoDay, money } from "@/lib/format";
import { dayDate } from "@/lib/period";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import { BOOKS_DATA, type Expense, type ExpenseList } from "./types";

const FROM: Record<Expense["from"], string> = { payroll: "Salary", monthly: "Monthly bill", manual: "One-off" };

/** A category box with suggestions, shared by one-off costs and monthly bills. */
export function CategoryField({ id, categories, placeholder }: { id: string; categories: string[]; placeholder: string }) {
  return (
    <div>
      <TextField label="Category" name="category" list={id} required maxLength={60} placeholder={placeholder} />
      <datalist id={id}>
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
    </div>
  );
}

/** Money spent between two days, with a form to add more. */
export function Spending({ from, to, title }: { from: string; to: string; title: string }) {
  const { can, flag } = useSession();
  const editable = can("reports", "manage");
  const expenses = useApi<ExpenseList>(`/expenses?from=${from}&to=${to}`, { keep: true });
  const [today] = useState(() => isoDay(Date.now()));
  const add = useAction((v: Record<string, string>) => api.post("/expenses", { category: v.category, amount: Number(v.amount), spentAt: dayDate(v.spentAt).toISOString(), note: v.note || undefined }), { refresh: BOOKS_DATA, done: "Cost added." });
  const remove = useAction((id: string) => api.del(`/expenses/${id}`), { refresh: BOOKS_DATA, done: "Removed." });
  return (
    <section className="grid gap-4">
      <h2 className="text-lg">{title}</h2>
      {editable && (
        <Form className="items-end sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto_minmax(0,1.6fr)_auto]" onSubmit={async (v, form) => (await add.run(v)) !== undefined && form.reset()}>
          <CategoryField id="expense-categories" categories={expenses.data?.categories ?? []} placeholder="Packaging" />
          <TextField label={`Amount ${currencySymbol()}`} name="amount" type="number" min="0.01" step="0.01" required />
          <TextField key={`${from}${to}`} label="Date" name="spentAt" type="date" required max={today} defaultValue={to < today ? to : today} />
          <TextField label="Note" name="note" maxLength={300} placeholder="Optional" />
          <Button type="submit" busy={add.busy}>
            Add cost
          </Button>
        </Form>
      )}
      <Loaded query={expenses}>
        {({ items }) =>
          items.length ? (
            <Table head={["Date", "Category", "Note", "Kind", { label: "Amount", num: true }, { label: "Remove", hidden: true }]} caption={title}>
              {items.map((x) => (
                <Tr key={x.id}>
                  <Td muted className="max-lg:order-3">
                    {day(x.spentAt)}
                  </Td>
                  <Td className="max-lg:order-1">{x.category}</Td>
                  <Td muted className="max-lg:order-5 max-lg:col-span-2 max-lg:empty:hidden">
                    {x.note}
                  </Td>
                  <Td className="max-lg:order-4 max-lg:text-right">
                    <Chip tone="quiet">{FROM[x.from]}</Chip>
                  </Td>
                  <Td num className="max-lg:order-2">
                    {money(x.amountPaisa)}
                  </Td>
                  <Td className="text-right max-lg:order-6 max-lg:col-span-2 max-lg:empty:hidden">
                    {editable && flag("delete") && x.from !== "payroll" && (
                      <IconButton
                        icon="i-trash"
                        size={16}
                        label={x.from === "monthly" ? `Skip ${x.category} this month` : `Remove ${x.category}`}
                        busy={remove.busyOn(x.id)}
                        onClick={async () => (await confirmAction(x.from === "monthly" ? "Skip this bill for this month?" : "Remove this cost?", { body: `${x.category}, ${money(x.amountPaisa)}.`, action: x.from === "monthly" ? "Skip it" : "Remove", danger: true })) && void remove.run(x.id)}
                      />
                    )}
                  </Td>
                </Tr>
              ))}
            </Table>
          ) : (
            <p className="text-sm text-muted">No running costs here yet. Add rent, salaries, packaging and bills so the net profit is real.</p>
          )
        }
      </Loaded>
    </section>
  );
}
