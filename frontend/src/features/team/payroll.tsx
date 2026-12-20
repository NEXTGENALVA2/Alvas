"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Chip, type Tone } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { Form, Input, Select, TextField } from "@/components/ui/form";
import { Loaded } from "@/components/ui/loaded";
import { Empty, Kpis } from "@/components/ui/page";
import { Table, Td, Tr } from "@/components/ui/table";
import { toastError } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { currencySymbol, day, money, num, plural, titleCase, toTaka } from "@/lib/format";
import { monthName } from "@/lib/period";
import { useAction, useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import { PAY_METHODS, TEAM_DATA, type Payroll, type Payslip } from "./types";

const TONE: Record<string, Tone> = { draft: "warn", approved: "line", paid: "ok" };
type Editable = "absentDays" | "daysWorked" | "overtime" | "bonus" | "deduction" | "advance";

/** One month of salaries: make the draft, correct it, approve it, pay it. */
export function PayrollOfMonth({ month, editable }: { month: string; editable: boolean }) {
  const payroll = useApi<Payroll>(`/team/payroll?month=${month}`, { keep: true });
  const make = useAction((workingDays: number) => api.post("/team/payroll", { month, workingDays }), { refresh: TEAM_DATA, done: "Draft ready. Check it, then approve." });
  return (
    <Loaded query={payroll}>
      {(p) => (
        <div className={cn("grid gap-8 transition-opacity", payroll.isPlaceholderData && "opacity-60")}>
          {p.run ? (
            <Run payroll={p} run={p.run} editable={editable} />
          ) : (
            <Empty
              title={`No payroll for ${monthName(month)} yet`}
              action={
                editable && (
                  <Form className="flex flex-wrap items-end gap-2" onSubmit={(v) => void make.run(Number(v.days))}>
                    <TextField label="Working days" name="days" type="number" min={1} max={31} required defaultValue={26} className="w-32" />
                    <Button type="submit" busy={make.busy}>
                      Make payroll
                    </Button>
                  </Form>
                )
              }
            >
              It works out everyone&apos;s salary, allowance, commission on delivered orders and advances to take back. You can correct every line before paying.
            </Empty>
          )}
          {p.history.length > 0 && <History rows={p.history} current={month} />}
        </div>
      )}
    </Loaded>
  );
}

function Run({ payroll: p, run, editable }: { payroll: Payroll; run: NonNullable<Payroll["run"]>; editable: boolean }) {
  const { workspace, flag } = useSession();
  const owner = workspace.role === "OWNER";
  const [method, setMethod] = useState("cash");
  const draft = run.status === "draft";
  const { totals: t } = p;
  const refresh = { refresh: TEAM_DATA };
  const again = useAction(() => api.post(`/team/payroll/${run.id}/recalculate`), { ...refresh, done: "Worked out again from today's salaries and orders." });
  const status = useAction((next: "draft" | "approved") => api.post(`/team/payroll/${run.id}/status`, { status: next }), { ...refresh, done: (_r, next) => (next === "approved" ? "Approved. Now pay everyone, or one by one." : "Back to draft.") });
  const payAll = useAction(() => api.post(`/team/payroll/${run.id}/pay-all`, { method }), { ...refresh, done: "Everyone is marked as paid. The salaries are in Monthly books." });
  const payOne = useAction((id: string) => api.post(`/team/payslips/${id}/pay`, { method }), { ...refresh, done: "Paid." });
  const remove = useAction(() => api.del(`/team/payroll/${run.id}`), { ...refresh, done: "Payroll deleted." });
  const change = useAction((id: string, field: Editable, value: number) => api.patch(`/team/payslips/${id}`, { [field]: value }), refresh);
  const left = t.people - t.paid;
  const num2 = (label: string) => ({ label, num: true });
  const edit = (s: Payslip, field: Editable, value: number, label: string) =>
    draft && editable ? <Cell key={`${field}${value}`} value={value} label={`${label} for ${s.name}`} onSave={(v) => void change.run(s.id, field, v)} /> : null;
  const taka = (s: Payslip, field: "overtime" | "bonus" | "deduction" | "advance", paisa: number, label: string) => edit(s, field, Number(toTaka(paisa)), label) ?? (paisa ? money(paisa) : "–");
  return (
    <section className="grid gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg">Payroll for {monthName(p.month)}</h2>
        <Chip tone={TONE[run.status]}>{titleCase(run.status)}</Chip>
        <span className="text-sm text-muted">{plural(run.workingDays, "working day")}</span>
      </div>
      <Kpis
        className="sm:grid-cols-4"
        items={[
          { label: "People", value: num(t.people) },
          { label: "Salaries", value: money(t.grossPaisa) },
          { label: "Advances taken back", value: money(t.advancePaisa) },
          { label: "To pay out", value: money(t.netPaisa), note: t.paidPaisa ? `${money(t.paidPaisa)} paid already` : undefined },
        ]}
      />
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          {draft && (
            <>
              {owner && (
                <Button size="sm" busy={status.busy} onClick={() => void status.run("approved")}>
                  Approve
                </Button>
              )}
              <Button size="sm" variant="quiet" busy={again.busy} onClick={async () => (await confirmAction("Work it all out again?", { body: "The bonuses, deductions and absent days you typed in are kept. Advances are worked out fresh.", action: "Work out again" })) && void again.run()}>
                Work out again
              </Button>
              {!owner && <span className="text-sm text-muted">The owner approves it before anyone is paid.</span>}
            </>
          )}
          {!draft && left > 0 && (
            <>
              <Select className="w-auto" aria-label="Paid with" value={method} onChange={(e) => setMethod(e.target.value)} options={PAY_METHODS} />
              <Button size="sm" busy={payAll.busy} onClick={async () => (await confirmAction(`Mark ${plural(left, "salary", "salaries")} as paid?`, { body: `${money(t.netPaisa - t.paidPaisa)} goes into Monthly books as salary cost. This records the payment; it does not send the money.`, action: "Mark as paid" })) && void payAll.run()}>
                Pay everyone
              </Button>
              {owner && t.paid === 0 && (
                <Button size="sm" variant="plain" busy={status.busy} onClick={() => void status.run("draft")}>
                  Back to draft
                </Button>
              )}
            </>
          )}
          {owner && flag("delete") && t.paid === 0 && (
            <Button size="sm" variant="plain" className="text-error" onClick={async () => (await confirmAction(`Delete the payroll for ${monthName(p.month)}?`, { body: "You can make it again afterwards.", action: "Delete", danger: true })) && void remove.run()}>
              Delete
            </Button>
          )}
        </div>
      )}
      <Table scroll className="min-w-[1060px]" head={["Name", num2("Basic"), num2("Absent days"), num2("Allowance"), num2("Commission"), num2(`Overtime ${currencySymbol()}`), num2(`Bonus ${currencySymbol()}`), num2(`Deduction ${currencySymbol()}`), num2(`Advance ${currencySymbol()}`), num2("Take-home"), { label: "Payment", hidden: true }]} caption={`Payslips for ${monthName(p.month)}`}>
        {p.payslips.map((s) => (
          <Tr key={s.id}>
            <Td className="whitespace-nowrap">
              <span className="font-medium">{s.name}</span>
              <span className="block text-xs text-muted">{s.title}</span>
            </Td>
            <Td num>
              {money(s.basePaisa)}
              {s.salaryType === "daily" && <span className="mt-1 flex items-center justify-end gap-1 font-sans text-xs text-muted">{edit(s, "daysWorked", s.daysWorked ?? 0, "Days worked") ?? num(s.daysWorked)} days</span>}
            </Td>
            <Td num>
              {s.salaryType === "daily" ? "–" : (edit(s, "absentDays", s.absentDays, "Absent days") ?? (s.absentDays || "–"))}
              {s.absentDeductionPaisa > 0 && <span className="block text-xs text-error">{money(-s.absentDeductionPaisa)}</span>}
            </Td>
            <Td num>{s.allowancePaisa ? money(s.allowancePaisa) : "–"}</Td>
            <Td num>
              {s.commissionPaisa ? money(s.commissionPaisa) : "–"}
              {s.commissionOrders > 0 && <span className="block text-xs text-muted">{plural(s.commissionOrders, "order")}</span>}
            </Td>
            <Td num>{taka(s, "overtime", s.overtimePaisa, "Overtime")}</Td>
            <Td num>{taka(s, "bonus", s.bonusPaisa, "Bonus")}</Td>
            <Td num>{taka(s, "deduction", s.deductionPaisa, "Deduction")}</Td>
            <Td num>{taka(s, "advance", s.advancePaisa, "Advance taken back")}</Td>
            <Td num className="font-semibold">
              {money(s.netPaisa)}
            </Td>
            <Td className="text-right whitespace-nowrap">
              {s.paidAt ? (
                <Chip tone="ok" icon="i-check">
                  Paid {day(s.paidAt)}
                </Chip>
              ) : (
                !draft &&
                editable && (
                  <Button size="sm" variant="quiet" busy={payOne.busyOn(s.id)} onClick={() => void payOne.run(s.id)}>
                    Pay
                  </Button>
                )
              )}
              <Button size="sm" variant="plain" onClick={() => void api.openHtml(`/team/payslips/${s.id}/print`).catch(toastError)}>
                Payslip
              </Button>
            </Td>
          </Tr>
        ))}
      </Table>
    </section>
  );
}

/** A number in the table that is saved when the person leaves it or presses Enter. */
function Cell({ value, label, onSave }: { value: number; label: string; onSave: (value: number) => void }) {
  return (
    <Input
      small
      type="number"
      min={0}
      step="any"
      aria-label={label}
      defaultValue={value || ""}
      placeholder="0"
      className="ml-auto w-20 text-right font-mono"
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      onBlur={(e) => {
        const next = Math.max(0, Number(e.target.value) || 0);
        if (next !== value) onSave(next);
      }}
    />
  );
}

function History({ rows, current }: { rows: Payroll["history"]; current: string }) {
  return (
    <section className="grid gap-2">
      <h2 className="text-lg">Past months</h2>
      <Table head={["Month", "Status", { label: "People", num: true }, { label: "Salaries", num: true }, { label: "Take-home", num: true }]} caption="Past payrolls">
        {rows.map((h) => {
          const href = `/team/payroll?m=${h.month}`;
          return (
            <Tr key={h.month} href={href} selected={h.month === current}>
              <Td>
                <Link href={href} scroll={false}>
                  {monthName(h.month)}
                </Link>
              </Td>
              <Td className="max-lg:text-right">
                <Chip tone={TONE[h.status]}>{titleCase(h.status)}</Chip>
              </Td>
              <Td num wideOnly>
                {num(h.people)}
              </Td>
              <Td num wideOnly>
                {money(h.grossPaisa)}
              </Td>
              <Td num className="max-lg:text-left">
                {money(h.netPaisa)}
              </Td>
            </Tr>
          );
        })}
      </Table>
    </section>
  );
}
