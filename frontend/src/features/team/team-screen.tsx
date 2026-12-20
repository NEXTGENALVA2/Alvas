"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Loaded } from "@/components/ui/loaded";
import { Empty, Kpis, Page, PageHead } from "@/components/ui/page";
import { MonthNav, useMonth } from "@/components/ui/period";
import { Table, Td, Tr } from "@/components/ui/table";
import { Tabs } from "@/components/ui/tabs";
import { cn } from "@/lib/cn";
import { day, money, num } from "@/lib/format";
import { useApi } from "@/lib/query";
import { useSession } from "@/lib/session";
import { AdvanceDialog, EmployeeDialog } from "./employee-dialogs";
import { PayrollOfMonth } from "./payroll";
import { PAY_METHODS, type Employee, type Team } from "./types";

type Dialog = { kind: "person" | "advance"; employee?: Employee } | null;

export function TeamScreen({ tab: asked }: { tab?: string }) {
  const tab = asked === "payroll" ? "payroll" : "people";
  const { month, now } = useMonth();
  const editable = useSession().can("team", "manage");
  const team = useApi<Team>("/team/employees?all=true");
  const [dialog, setDialog] = useState<Dialog>(null);
  const add = editable && (
    <Button size="sm" icon="i-plus" onClick={() => setDialog({ kind: "person" })}>
      Add person
    </Button>
  );
  return (
    <Page>
      <PageHead title="Team and payroll" actions={tab === "payroll" ? <MonthNav month={month} now={now} /> : add}>
        Everyone who works for the shop, what they earn, advances, and each month&apos;s salaries. Paid salaries go into Monthly books by themselves.
      </PageHead>
      <Tabs
        label="Team"
        value={tab}
        items={[
          { key: "people", label: "People", href: "/team", count: team.data?.employees.filter((e) => e.active).length },
          { key: "payroll", label: "Payroll", href: "/team/payroll" },
        ]}
      />
      {tab === "payroll" ? <PayrollOfMonth month={month} editable={editable} /> : <Loaded query={team}>{(t) => (t.employees.length ? <People team={t} editable={editable} open={setDialog} /> : <Empty title="No one added yet" action={add}>Add the people who work for you: salary, allowance and commission per delivered order. Then make each month&apos;s payroll in one click.</Empty>)}</Loaded>}
      {dialog?.kind === "person" && <EmployeeDialog employee={dialog.employee} members={team.data?.members ?? []} onClose={() => setDialog(null)} />}
      {dialog?.kind === "advance" && dialog.employee && <AdvanceDialog employee={team.data?.employees.find((e) => e.id === dialog.employee?.id) ?? dialog.employee} onClose={() => setDialog(null)} />}
    </Page>
  );
}

/** Working days counted for someone paid by the day. */
const DAYS = 26;

function People({ team, editable, open }: { team: Team; editable: boolean; open: (d: Dialog) => void }) {
  const active = team.employees.filter((e) => e.active);
  const salaries = active.reduce((n, e) => n + e.baseSalaryPaisa * (e.salaryType === "daily" ? DAYS : 1) + e.allowancePaisa, 0);
  const loginOf = (e: Employee) => team.members.find((m) => m.userId === e.userId)?.name;
  return (
    <>
      <Kpis
        className="sm:grid-cols-3"
        items={[
          { label: "People on the team", value: num(active.length) },
          { label: "Salaries a month, about", value: money(salaries), note: active.some((e) => e.salaryType === "daily") ? `daily workers counted for ${DAYS} days` : undefined },
          { label: "Advances still owed", value: money(team.employees.reduce((n, e) => n + e.advanceOwedPaisa, 0)) },
        ]}
      />
      <Table head={["Name", { label: "Salary", num: true }, { label: "Allowance", num: true }, { label: "Commission", num: true }, { label: "Delivered this month", num: true }, { label: "Advance owed", num: true }, { label: "Actions", hidden: true }]} caption="People on the team">
        {team.employees.map((e) => (
          <Tr key={e.id} onOpen={editable ? () => open({ kind: "person", employee: e }) : undefined} className={cn(!e.active && "text-muted")}>
            <Td>
              <span className="flex flex-wrap items-center gap-2 font-medium">
                {e.name}
                {!e.active && <Chip tone="quiet">Left {day(e.leftAt)}</Chip>}
              </span>
              <span className="block text-xs text-muted">
                {[[e.title, e.department].filter(Boolean).join(", ") || "No title", e.payMethod && `paid by ${PAY_METHODS.find(([k]) => k === e.payMethod)?.[1] ?? e.payMethod}`, loginOf(e) && `login: ${loginOf(e)}`].filter(Boolean).join(" · ")}
              </span>
            </Td>
            <Td num>
              {money(e.baseSalaryPaisa)}
              <span className="block text-xs text-muted">{e.salaryType === "daily" ? "a day" : "a month"}</span>
            </Td>
            <Td num wideOnly>
              {e.allowancePaisa ? money(e.allowancePaisa) : "–"}
            </Td>
            <Td num wideOnly>
              {e.commissionPerOrderPaisa ? `${money(e.commissionPerOrderPaisa)} an order` : "–"}
            </Td>
            <Td num wideOnly>
              {e.userId ? `${num(e.deliveredThisMonth)} of ${num(e.ordersThisMonth)}` : <span className="font-sans text-xs text-muted">no login</span>}
            </Td>
            <Td num className="max-lg:text-left max-lg:text-xs">
              <span className="text-muted lg:hidden">Advance owed: </span>
              {e.advanceOwedPaisa ? money(e.advanceOwedPaisa) : "–"}
            </Td>
            <Td className="text-right whitespace-nowrap">
              {editable && (
                <>
                  <Button size="sm" variant="plain" onClick={() => open({ kind: "advance", employee: e })}>
                    Advance
                  </Button>
                  <Button size="sm" variant="plain" onClick={() => open({ kind: "person", employee: e })}>
                    Edit
                  </Button>
                </>
              )}
            </Td>
          </Tr>
        ))}
      </Table>
    </>
  );
}
