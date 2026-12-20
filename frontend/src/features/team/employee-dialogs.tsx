"use client";

import { useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { confirmAction } from "@/components/ui/confirm";
import { FieldRow, Form, SelectField, TextField } from "@/components/ui/form";
import { Actions, Modal } from "@/components/ui/modal";
import { Overline } from "@/components/ui/page";
import { api } from "@/lib/api";
import { currencySymbol, dayYear, isoDay, money, toTaka } from "@/lib/format";
import { dayDate } from "@/lib/period";
import { useAction } from "@/lib/query";
import { useSession } from "@/lib/session";
import { PAY_METHODS, TEAM_DATA, type Employee, type Team } from "./types";

/** Add someone, or change what they earn. */
export function EmployeeDialog({ employee: e, members, onClose }: { employee?: Employee; members: Team["members"]; onClose: () => void }) {
  const [daily, setDaily] = useState(e?.salaryType === "daily");
  const [today] = useState(() => isoDay(Date.now()));
  const save = useAction(
    (v: Record<string, string>) => {
      const body = {
        name: v.name,
        title: v.title,
        department: v.department,
        phone: v.phone,
        email: v.email,
        joinedAt: dayDate(v.joinedAt).toISOString(),
        salaryType: v.salaryType,
        baseSalary: Number(v.baseSalary) || 0,
        allowance: Number(v.allowance) || 0,
        userId: v.userId || null,
        commissionPerOrder: Number(v.commission) || 0,
        payMethod: v.payMethod || null,
        payAccount: v.payAccount,
        note: v.note,
      };
      return e ? api.patch(`/team/employees/${e.id}`, body) : api.post("/team/employees", body);
    },
    { refresh: TEAM_DATA, done: e ? "Saved." : "Added to the team." },
  );
  const leave = useAction((active: boolean) => api.patch(`/team/employees/${e?.id}`, { active }), { refresh: TEAM_DATA, done: (_r, active) => (active ? `${e?.name} is back on the team.` : `${e?.name} is marked as left.`) });
  const unit = currencySymbol();
  return (
    <Modal title={e ? `Edit ${e.name}` : "Add a person"} size="lg" onClose={onClose}>
      <Form onSubmit={async (v) => (await save.run(v)) !== undefined && onClose()}>
        <FieldRow>
          <TextField label="Name" name="name" required maxLength={80} defaultValue={e?.name} autoFocus={!e} />
          <TextField label="Job title" name="title" maxLength={60} defaultValue={e?.title ?? ""} placeholder="Customer care" />
          <TextField label="Phone" name="phone" type="tel" maxLength={30} defaultValue={e?.phone ?? ""} />
          <TextField label="Email" name="email" type="email" defaultValue={e?.email ?? ""} />
          <TextField label="Department" name="department" maxLength={60} defaultValue={e?.department ?? ""} placeholder="Optional" />
          <TextField label="Joined" name="joinedAt" type="date" required max={today} defaultValue={e ? isoDay(e.joinedAt) : today} />
        </FieldRow>
        <FieldRow cols={3}>
          <SelectField label="Paid by the" name="salaryType" value={daily ? "daily" : "monthly"} onChange={(ev) => setDaily(ev.target.value === "daily")} options={[["monthly", "Month"], ["daily", "Day"]]} />
          <TextField label={daily ? `Pay for a day ${unit}` : `Monthly salary ${unit}`} name="baseSalary" type="number" min={0} step="0.01" required defaultValue={toTaka(e?.baseSalaryPaisa)} />
          <TextField label={`Monthly allowance ${unit}`} name="allowance" type="number" min={0} step="0.01" defaultValue={e?.allowancePaisa ? toTaka(e.allowancePaisa) : ""} placeholder="0" />
        </FieldRow>
        <FieldRow>
          <SelectField label="Their login" name="userId" defaultValue={e?.userId ?? ""} placeholder="None" options={members.map((m) => [m.userId, `${m.name} (${m.email})`] as const)} help="Orders they place count towards commission." />
          <TextField label={`Commission for each delivered order ${unit}`} name="commission" type="number" min={0} step="0.01" defaultValue={e?.commissionPerOrderPaisa ? toTaka(e.commissionPerOrderPaisa) : ""} placeholder="0" />
          <SelectField label="Paid with" name="payMethod" defaultValue={e?.payMethod ?? ""} placeholder="Not set" options={PAY_METHODS} />
          <TextField label="Account or number" name="payAccount" maxLength={80} defaultValue={e?.payAccount ?? ""} />
        </FieldRow>
        <TextField label="Note" name="note" maxLength={500} defaultValue={e?.note ?? ""} placeholder="Optional" />
        <Actions>
          <Button type="submit" busy={save.busy}>
            {e ? "Save" : "Add person"}
          </Button>
          {e && (
            <Button
              variant={e.active ? "danger" : "plain"}
              busy={leave.busy}
              onClick={async () => {
                if (e.active && !(await confirmAction(`Mark ${e.name} as left?`, { body: "They leave the next payroll. Past payslips stay.", action: "Mark as left", danger: true }))) return;
                if ((await leave.run(!e.active)) !== undefined) onClose();
              }}
            >
              {e.active ? "Mark as left" : "Back on the team"}
            </Button>
          )}
        </Actions>
      </Form>
    </Modal>
  );
}

/** Salary paid early. The next payroll takes it back by itself. */
export function AdvanceDialog({ employee: e, onClose }: { employee: Employee; onClose: () => void }) {
  const { flag } = useSession();
  const [today] = useState(() => isoDay(Date.now()));
  const add = useAction((v: Record<string, string>) => api.post(`/team/employees/${e.id}/advances`, { amount: Number(v.amount), givenAt: dayDate(v.givenAt).toISOString(), note: v.note || undefined }), { refresh: TEAM_DATA, done: "Advance recorded." });
  const remove = useAction((id: string) => api.del(`/team/advances/${id}`), { refresh: TEAM_DATA, done: "Advance removed." });
  return (
    <Modal title={`Advance for ${e.name}`} onClose={onClose}>
      <Form onSubmit={async (v) => (await add.run(v)) !== undefined && onClose()}>
        <FieldRow>
          <TextField label={`Amount ${currencySymbol()}`} name="amount" type="number" min="0.01" step="0.01" required autoFocus />
          <TextField label="Given on" name="givenAt" type="date" required max={today} defaultValue={today} />
        </FieldRow>
        <TextField label="Note" name="note" maxLength={200} placeholder="Eid, medical" help="It is taken back from the next payroll by itself. You can change how much on the payslip." />
        <Actions>
          <Button type="submit" busy={add.busy}>
            Record advance
          </Button>
        </Actions>
      </Form>
      {e.advances.length > 0 && (
        <div className="mt-2 grid gap-1">
          <Overline>Earlier advances</Overline>
          <ul>
            {e.advances.map((a) => (
              <li key={a.id} className="flex min-h-11 items-center justify-between gap-3 border-b border-rule py-1 text-sm">
                <span>
                  {dayYear(a.givenAt)}
                  {a.note && <span className="text-muted">, {a.note}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <span className="fig">{money(a.amountPaisa)}</span>
                  {a.recovered ? <Chip tone="ok">Paid back</Chip> : flag("delete") && <IconButton icon="i-trash" size={16} label={`Remove the advance of ${money(a.amountPaisa)}`} busy={remove.busyOn(a.id)} onClick={() => void remove.run(a.id)} />}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
