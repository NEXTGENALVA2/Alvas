import { prisma } from "../lib/prisma.ts";
import { badRequest, conflict, notFound } from "../lib/errors.ts";
import { zonedStart } from "../routes/accounts.ts";
import type { Employee, Payslip } from "../generated/prisma/client.ts";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const assertMonth = (m: string) => {
  if (!MONTH.test(m)) throw badRequest("Use a month like 2026-12");
  return m;
};
export const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
export const nextMonth = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 1)).toISOString().slice(0, 7);
export const prevMonth = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
export const thisMonth = (tz: string) => new Date().toLocaleDateString("en-CA", { timeZone: tz }).slice(0, 7);
/** Start of the month and start of the next one, as instants in the shop's time zone. */
export const monthRange = (month: string, tz: string) => ({ start: zonedStart(`${month}-01`, tz), end: zonedStart(`${nextMonth(month)}-01`, tz) });

// ---------- monthly costs ----------

/**
 * Post every monthly cost as an expense for each month it is due, up to today. Safe to run any number of times:
 * an expense per cost per month is unique. A cost due on the 31st falls on the last day of shorter months.
 */
export async function postRecurringCosts(workspaceId: string) {
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: ws.timezone });
  const now = today.slice(0, 7);
  const costs = await prisma.recurringCost.findMany({ where: { workspaceId, active: true } });
  let posted = 0;
  for (const c of costs) {
    const last = c.endMonth && c.endMonth < now ? c.endMonth : now;
    // Never back-post more than a year at once.
    const floor = `${Number(now.slice(0, 4)) - 1}${now.slice(4)}`;
    let m = c.startMonth < floor ? floor : c.startMonth;
    for (let guard = 0; m <= last && guard < 24; m = nextMonth(m), guard++) {
      const day = `${m}-${String(Math.min(c.dayOfMonth, daysIn(m))).padStart(2, "0")}`;
      if (day > today) break;
      const res = await prisma.expense.createMany({
        data: [{ workspaceId, category: c.category, amountPaisa: c.amountPaisa, note: c.vendor ? `${c.name} (${c.vendor})` : c.name, spentAt: new Date(zonedStart(day, ws.timezone).getTime() + 12 * 3600_000), recurringId: c.id, month: m }],
        skipDuplicates: true,
      });
      posted += res.count;
    }
  }
  return posted;
}

// ---------- payroll ----------

interface SlipInput {
  absentDays?: number;
  daysWorked?: number | null;
  bonusPaisa?: number;
  overtimePaisa?: number;
  deductionPaisa?: number;
  advancePaisa?: number;
}

/** Days of the month the person was on the team (joined late or left early gets a part salary). */
function daysEmployed(e: Pick<Employee, "joinedAt" | "leftAt">, month: string, tz: string) {
  const { start, end } = monthRange(month, tz);
  const from = Math.max(start.getTime(), e.joinedAt.getTime());
  const to = Math.min(end.getTime(), e.leftAt ? e.leftAt.getTime() : end.getTime());
  return Math.max(0, Math.min(daysIn(month), Math.round((to - from) / 86400_000)));
}

/** Work out one payslip. Monthly pay is cut per unpaid day absent; daily workers are paid per day worked. */
export function computeSlip(e: Employee, month: string, tz: string, workingDays: number, commissionOrders: number, input: SlipInput, advanceOwed: number) {
  const dim = daysIn(month);
  const employed = daysEmployed(e, month, tz);
  let base: number, absentDeduction = 0, daysWorked: number | null = null;
  const absentDays = Math.max(0, input.absentDays ?? 0);
  if (e.salaryType === "daily") {
    daysWorked = input.daysWorked ?? Math.round((workingDays * employed) / dim);
    base = Math.round(e.baseSalaryPaisa * daysWorked);
  } else {
    base = Math.round((e.baseSalaryPaisa * employed) / dim);
    absentDeduction = Math.round((e.baseSalaryPaisa / Math.max(1, workingDays)) * absentDays);
  }
  const allowance = employed ? Math.round((e.allowancePaisa * employed) / dim) : 0;
  const commission = commissionOrders * e.commissionPerOrderPaisa;
  const bonus = Math.max(0, input.bonusPaisa ?? 0), overtime = Math.max(0, input.overtimePaisa ?? 0), deduction = Math.max(0, input.deductionPaisa ?? 0);
  const gross = Math.max(0, base - absentDeduction + allowance + commission + bonus + overtime - deduction);
  const advance = Math.min(gross, Math.max(0, input.advancePaisa ?? advanceOwed));
  return {
    basePaisa: base, daysWorked, absentDays, absentDeductionPaisa: absentDeduction, allowancePaisa: allowance,
    commissionOrders, commissionPaisa: commission, bonusPaisa: bonus, overtimePaisa: overtime, deductionPaisa: deduction,
    advancePaisa: advance, grossPaisa: gross, netPaisa: gross - advance,
  };
}

/** Delivered orders this person placed in the month: the base for commission. */
async function deliveredOrdersBy(workspaceId: string, userId: string | null, month: string, tz: string) {
  if (!userId) return 0;
  const { start, end } = monthRange(month, tz);
  return prisma.order.count({ where: { workspaceId, createdById: userId, createdByType: "HUMAN", status: "DELIVERED", deletedAt: null, createdAt: { gte: start, lt: end } } });
}

const advanceOwed = async (employeeId: string, before: Date) =>
  (await prisma.salaryAdvance.aggregate({ where: { employeeId, recoveredRunId: null, givenAt: { lt: before } }, _sum: { amountPaisa: true } }))._sum.amountPaisa ?? 0;

/** People who were on the team at some point in the month. */
async function employeesFor(workspaceId: string, month: string, tz: string) {
  const { start, end } = monthRange(month, tz);
  return prisma.employee.findMany({ where: { workspaceId, joinedAt: { lt: end }, OR: [{ leftAt: null }, { leftAt: { gte: start } }] }, orderBy: { name: "asc" } });
}

export async function createPayroll(workspaceId: string, month: string, userId: string | null, workingDays = 26) {
  assertMonth(month);
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } });
  if (await prisma.payrollRun.findUnique({ where: { workspaceId_month: { workspaceId, month } } })) throw conflict(`Payroll for ${month} already exists`);
  const people = await employeesFor(workspaceId, month, ws.timezone);
  if (!people.length) throw badRequest("Add your team members first");
  const { end } = monthRange(month, ws.timezone);
  const run = await prisma.payrollRun.create({ data: { workspaceId, month, workingDays, createdById: userId } });
  for (const e of people) {
    const slip = computeSlip(e, month, ws.timezone, workingDays, await deliveredOrdersBy(workspaceId, e.userId, month, ws.timezone), {}, await advanceOwed(e.id, end));
    await prisma.payslip.create({ data: { workspaceId, runId: run.id, employeeId: e.id, payMethod: e.payMethod, ...slip } });
  }
  return run;
}

/** Change a draft payslip (days absent, bonus...) and work it out again. */
export async function updatePayslip(workspaceId: string, id: string, input: SlipInput & { note?: string | null }) {
  const p = await prisma.payslip.findFirst({ where: { id, workspaceId }, include: { run: true, employee: true } });
  if (!p) throw notFound("Payslip");
  if (p.run.status !== "draft") throw badRequest("Approved payroll cannot be changed. Move it back to draft first.");
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } });
  const merged: SlipInput = {
    absentDays: input.absentDays ?? p.absentDays,
    daysWorked: input.daysWorked === undefined ? p.daysWorked : input.daysWorked,
    bonusPaisa: input.bonusPaisa ?? p.bonusPaisa,
    overtimePaisa: input.overtimePaisa ?? p.overtimePaisa,
    deductionPaisa: input.deductionPaisa ?? p.deductionPaisa,
    advancePaisa: input.advancePaisa ?? p.advancePaisa,
  };
  const slip = computeSlip(p.employee, p.run.month, ws.timezone, p.run.workingDays, p.commissionOrders, merged, p.advancePaisa);
  return prisma.payslip.update({ where: { id }, data: { ...slip, note: input.note === undefined ? undefined : input.note } });
}

/** Recount commission and advances, and add anyone who joined since the draft was made. */
export async function recalculatePayroll(workspaceId: string, runId: string) {
  const run = await prisma.payrollRun.findFirst({ where: { id: runId, workspaceId }, include: { payslips: true } });
  if (!run) throw notFound("Payroll");
  if (run.status !== "draft") throw badRequest("Only a draft payroll can be recalculated");
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } });
  const { end } = monthRange(run.month, ws.timezone);
  for (const e of await employeesFor(workspaceId, run.month, ws.timezone)) {
    const cur = run.payslips.find((p) => p.employeeId === e.id);
    const orders = await deliveredOrdersBy(workspaceId, e.userId, run.month, ws.timezone);
    const owed = await advanceOwed(e.id, end);
    const slip = computeSlip(e, run.month, ws.timezone, run.workingDays, orders, cur ? { absentDays: cur.absentDays, daysWorked: cur.daysWorked, bonusPaisa: cur.bonusPaisa, overtimePaisa: cur.overtimePaisa, deductionPaisa: cur.deductionPaisa } : {}, owed);
    if (cur) await prisma.payslip.update({ where: { id: cur.id }, data: slip });
    else await prisma.payslip.create({ data: { workspaceId, runId: run.id, employeeId: e.id, payMethod: e.payMethod, ...slip } });
  }
  return run;
}

/**
 * Pay one payslip: records the salary as an expense in the payroll month (so profit and loss for that month is right),
 * and marks the advances it took back as recovered.
 */
export async function payPayslip(workspaceId: string, id: string, method: string | undefined, userId: string | null) {
  const p = await prisma.payslip.findFirst({ where: { id, workspaceId }, include: { run: true, employee: true } });
  if (!p) throw notFound("Payslip");
  if (p.run.status === "draft") throw badRequest("Approve the payroll before paying it");
  if (p.paidAt) return p;
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } });
  const { end } = monthRange(p.run.month, ws.timezone);
  const spentAt = new Date(Math.min(Date.now(), end.getTime() - 3600_000));
  const updated = await prisma.$transaction(async (tx) => {
    if (p.grossPaisa > 0) {
      await tx.expense.create({ data: { workspaceId, category: "Salary", amountPaisa: p.grossPaisa, note: `${p.employee.name}, ${p.run.month}${p.advancePaisa ? ` (incl. ${Math.round(p.advancePaisa / 100)} advance taken back)` : ""}`, spentAt, createdById: userId, payslipId: p.id } });
    }
    if (p.advancePaisa > 0) {
      // Mark advances recovered, oldest first, up to what this payslip took back.
      let left = p.advancePaisa;
      const open = await tx.salaryAdvance.findMany({ where: { employeeId: p.employeeId, recoveredRunId: null, givenAt: { lt: end } }, orderBy: { givenAt: "asc" } });
      for (const a of open) {
        if (left <= 0) break;
        if (a.amountPaisa <= left) {
          await tx.salaryAdvance.update({ where: { id: a.id }, data: { recoveredRunId: p.runId } });
          left -= a.amountPaisa;
        } else {
          // Part of this advance is taken back: split it so the rest stays owed.
          await tx.salaryAdvance.update({ where: { id: a.id }, data: { amountPaisa: left, recoveredRunId: p.runId } });
          await tx.salaryAdvance.create({ data: { workspaceId, employeeId: a.employeeId, amountPaisa: a.amountPaisa - left, givenAt: a.givenAt, note: a.note ? `${a.note} (rest)` : "Rest of advance" } });
          left = 0;
        }
      }
    }
    const slip = await tx.payslip.update({ where: { id }, data: { paidAt: new Date(), paidPaisa: p.netPaisa, payMethod: method ?? p.payMethod ?? p.employee.payMethod } });
    const unpaid = await tx.payslip.count({ where: { runId: p.runId, paidAt: null } });
    if (!unpaid) await tx.payrollRun.update({ where: { id: p.runId }, data: { status: "paid", paidAt: new Date() } });
    return slip;
  });
  return updated;
}

export function payslipView(p: Payslip & { employee: Pick<Employee, "id" | "name" | "title" | "salaryType" | "payMethod" | "payAccount"> }) {
  return {
    id: p.id, employeeId: p.employeeId, name: p.employee.name, title: p.employee.title, salaryType: p.employee.salaryType, payAccount: p.employee.payAccount,
    basePaisa: p.basePaisa, daysWorked: p.daysWorked, absentDays: p.absentDays, absentDeductionPaisa: p.absentDeductionPaisa, allowancePaisa: p.allowancePaisa,
    commissionOrders: p.commissionOrders, commissionPaisa: p.commissionPaisa, bonusPaisa: p.bonusPaisa, overtimePaisa: p.overtimePaisa, deductionPaisa: p.deductionPaisa,
    advancePaisa: p.advancePaisa, grossPaisa: p.grossPaisa, netPaisa: p.netPaisa, paidPaisa: p.paidPaisa, paidAt: p.paidAt, payMethod: p.payMethod ?? p.employee.payMethod, note: p.note,
  };
}
