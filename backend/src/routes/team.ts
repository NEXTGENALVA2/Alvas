import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "../lib/prisma.ts";
import { badRequest, notFound } from "../lib/errors.ts";
import { audit } from "../lib/audit.ts";
import { IdParam } from "./_shared.ts";
import { assertMonth, createPayroll, monthRange, payPayslip, payslipView, recalculatePayroll, thisMonth, updatePayslip } from "../services/payroll.ts";

const paisa = (taka: number | undefined | null) => (taka == null ? undefined : Math.round(taka * 100));
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const EmployeeFields = z.object({
  name: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(30).nullish(),
  email: z.string().trim().email().nullish().or(z.literal("")),
  title: z.string().trim().max(60).nullish(),
  department: z.string().trim().max(60).nullish(),
  userId: z.string().nullish().describe("Their Dakghor login, for commission on orders they place"),
  joinedAt: z.coerce.date().optional(),
  salaryType: z.enum(["monthly", "daily"]),
  baseSalary: z.number().min(0).max(10_000_000).describe("Monthly salary, or day rate for daily workers, in taka"),
  allowance: z.number().min(0).max(1_000_000),
  commissionPerOrder: z.number().min(0).max(100_000),
  payMethod: z.enum(["cash", "bkash", "nagad", "bank"]).nullish(),
  payAccount: z.string().trim().max(80).nullish(),
  note: z.string().trim().max(500).nullish(),
});

/** Create needs defaults; an edit (no defaults) only changes what was sent. */
const EmployeeBody = EmployeeFields.extend({
  salaryType: EmployeeFields.shape.salaryType.default("monthly"),
  baseSalary: EmployeeFields.shape.baseSalary.default(0),
  allowance: EmployeeFields.shape.allowance.default(0),
  commissionPerOrder: EmployeeFields.shape.commissionPerOrder.default(0),
});

const employeeData = (b: Partial<z.infer<typeof EmployeeFields>>) => ({
  name: b.name,
  phone: b.phone === undefined ? undefined : b.phone || null,
  email: b.email === undefined ? undefined : b.email || null,
  title: b.title === undefined ? undefined : b.title || null,
  department: b.department === undefined ? undefined : b.department || null,
  userId: b.userId === undefined ? undefined : b.userId || null,
  joinedAt: b.joinedAt,
  salaryType: b.salaryType,
  baseSalaryPaisa: paisa(b.baseSalary),
  allowancePaisa: paisa(b.allowance),
  commissionPerOrderPaisa: paisa(b.commissionPerOrder),
  payMethod: b.payMethod === undefined ? undefined : b.payMethod || null,
  payAccount: b.payAccount === undefined ? undefined : b.payAccount || null,
  note: b.note === undefined ? undefined : b.note || null,
});

export default async function teamRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tzOf = async (ws: string) => (await prisma.workspace.findUniqueOrThrow({ where: { id: ws }, select: { timezone: true } })).timezone;

  // ---------- employees ----------
  r.get("/team/employees", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], querystring: z.object({ all: z.coerce.boolean().default(false) }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const [rows, members] = await Promise.all([
      prisma.employee.findMany({ where: { workspaceId: ws, ...(req.query.all ? {} : { active: true }) }, include: { advances: { orderBy: { givenAt: "desc" } } }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
      prisma.membership.findMany({ where: { workspaceId: ws }, include: { user: { select: { id: true, name: true, email: true } } } }),
    ]);
    const month = thisMonth(await tzOf(ws));
    const { start, end } = monthRange(month, await tzOf(ws));
    const ordersBy = await prisma.order.groupBy({ by: ["createdById"], where: { workspaceId: ws, createdByType: "HUMAN", deletedAt: null, createdAt: { gte: start, lt: end } }, _count: true });
    const delivered = await prisma.order.groupBy({ by: ["createdById"], where: { workspaceId: ws, createdByType: "HUMAN", deletedAt: null, status: "DELIVERED", createdAt: { gte: start, lt: end } }, _count: true });
    return {
      month,
      members: members.map((m) => ({ userId: m.userId, name: m.user.name, email: m.user.email, role: m.role })),
      employees: rows.map((e) => {
        const owed = e.advances.filter((a) => !a.recoveredRunId).reduce((n, a) => n + a.amountPaisa, 0);
        return {
          id: e.id, name: e.name, phone: e.phone, email: e.email, title: e.title, department: e.department, userId: e.userId, joinedAt: e.joinedAt, leftAt: e.leftAt, active: e.active,
          salaryType: e.salaryType, baseSalaryPaisa: e.baseSalaryPaisa, allowancePaisa: e.allowancePaisa, commissionPerOrderPaisa: e.commissionPerOrderPaisa, payMethod: e.payMethod, payAccount: e.payAccount, note: e.note,
          advanceOwedPaisa: owed,
          advances: e.advances.slice(0, 10).map((a) => ({ id: a.id, amountPaisa: a.amountPaisa, givenAt: a.givenAt, note: a.note, recovered: !!a.recoveredRunId })),
          ordersThisMonth: e.userId ? (ordersBy.find((o) => o.createdById === e.userId)?._count ?? 0) : null,
          deliveredThisMonth: e.userId ? (delivered.find((o) => o.createdById === e.userId)?._count ?? 0) : null,
        };
      }),
    };
  });

  r.post("/team/employees", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], body: EmployeeBody } }, async (req, reply) => {
    if (req.body.userId && !(await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: req.body.userId, workspaceId: req.ctx.workspaceId } } }))) throw badRequest("That login is not in this workspace");
    const d = employeeData(req.body);
    const e = await prisma.employee.create({ data: { ...d, name: req.body.name, workspaceId: req.ctx.workspaceId } });
    await audit(req.ctx.workspaceId, req.ctx.userId, "employee.create", "Employee", e.id);
    return reply.code(201).send(e);
  });

  r.patch("/team/employees/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], params: IdParam, body: EmployeeFields.partial().extend({ active: z.boolean().optional(), leftAt: z.coerce.date().nullish() }) } }, async (req) => {
    const e = await prisma.employee.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!e) throw notFound("Employee");
    const { active, leftAt, ...rest } = req.body;
    if (rest.userId && !(await prisma.membership.findUnique({ where: { userId_workspaceId: { userId: rest.userId, workspaceId: req.ctx.workspaceId } } }))) throw badRequest("That login is not in this workspace");
    const d = Object.fromEntries(Object.entries(employeeData(rest)).filter(([, v]) => v !== undefined));
    return prisma.employee.update({
      where: { id: e.id },
      data: { ...d, ...(active === false ? { active: false, leftAt: leftAt ?? e.leftAt ?? new Date() } : active === true ? { active: true, leftAt: null } : leftAt !== undefined ? { leftAt } : {}) },
    });
  });

  r.delete("/team/employees/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], params: IdParam } }, async (req) => {
    const e = await prisma.employee.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, include: { _count: { select: { payslips: true } } } });
    if (!e) throw notFound("Employee");
    // With payroll history the person is only marked as left, so old payslips stay readable.
    if (e._count.payslips) await prisma.employee.update({ where: { id: e.id }, data: { active: false, leftAt: e.leftAt ?? new Date() } });
    else await prisma.employee.delete({ where: { id: e.id } });
    return { ok: true, kept: e._count.payslips > 0 };
  });

  // ---------- salary advances ----------
  r.post("/team/employees/:id/advances", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], params: IdParam, body: z.object({ amount: z.number().positive().max(10_000_000), note: z.string().max(200).optional(), givenAt: z.coerce.date().optional() }) } }, async (req, reply) => {
    const e = await prisma.employee.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!e) throw notFound("Employee");
    const a = await prisma.salaryAdvance.create({ data: { workspaceId: req.ctx.workspaceId, employeeId: e.id, amountPaisa: Math.round(req.body.amount * 100), note: req.body.note, givenAt: req.body.givenAt ?? new Date() } });
    return reply.code(201).send(a);
  });

  r.delete("/team/advances/:id", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], params: IdParam } }, async (req) => {
    const a = await prisma.salaryAdvance.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!a) throw notFound("Advance");
    if (a.recoveredRunId) throw badRequest("This advance was already taken back in a payroll");
    await prisma.salaryAdvance.delete({ where: { id: a.id } });
    return { ok: true };
  });

  // ---------- payroll ----------
  r.get("/team/payroll", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], querystring: z.object({ month: z.string().optional() }) } }, async (req) => {
    const ws = req.ctx.workspaceId;
    const month = assertMonth(req.query.month ?? thisMonth(await tzOf(ws)));
    const run = await prisma.payrollRun.findUnique({ where: { workspaceId_month: { workspaceId: ws, month } }, include: { payslips: { include: { employee: true }, orderBy: { employee: { name: "asc" } } } } });
    const history = await prisma.payrollRun.findMany({ where: { workspaceId: ws }, include: { payslips: { select: { netPaisa: true, grossPaisa: true, paidAt: true } } }, orderBy: { month: "desc" }, take: 12 });
    const slips = run?.payslips.map(payslipView) ?? [];
    return {
      month,
      run: run ? { id: run.id, month: run.month, status: run.status, workingDays: run.workingDays, approvedAt: run.approvedAt, paidAt: run.paidAt, note: run.note } : null,
      payslips: slips,
      totals: { grossPaisa: slips.reduce((n, p) => n + p.grossPaisa, 0), netPaisa: slips.reduce((n, p) => n + p.netPaisa, 0), paidPaisa: slips.reduce((n, p) => n + p.paidPaisa, 0), advancePaisa: slips.reduce((n, p) => n + p.advancePaisa, 0), people: slips.length, paid: slips.filter((p) => p.paidAt).length },
      history: history.map((h) => ({ month: h.month, status: h.status, people: h.payslips.length, grossPaisa: h.payslips.reduce((n, p) => n + p.grossPaisa, 0), netPaisa: h.payslips.reduce((n, p) => n + p.netPaisa, 0) })),
    };
  });

  r.post("/team/payroll", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], body: z.object({ month: z.string(), workingDays: z.number().int().min(1).max(31).default(26) }) } }, async (req, reply) => {
    const run = await createPayroll(req.ctx.workspaceId, req.body.month, req.ctx.userId, req.body.workingDays);
    await audit(req.ctx.workspaceId, req.ctx.userId, "payroll.create", "PayrollRun", run.id, { month: run.month });
    return reply.code(201).send(run);
  });

  r.post("/team/payroll/:id/recalculate", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], params: IdParam } }, async (req) => recalculatePayroll(req.ctx.workspaceId, req.params.id));

  r.post("/team/payroll/:id/status", { onRequest: [app.member("OWNER")], schema: { tags: ["team"], params: IdParam, body: z.object({ status: z.enum(["draft", "approved"]) }) } }, async (req) => {
    const run = await prisma.payrollRun.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, include: { payslips: { select: { paidAt: true } } } });
    if (!run) throw notFound("Payroll");
    if (req.body.status === "draft" && run.payslips.some((p) => p.paidAt)) throw badRequest("Some salaries are already paid, so this payroll cannot go back to draft");
    const updated = await prisma.payrollRun.update({ where: { id: run.id }, data: { status: req.body.status, approvedAt: req.body.status === "approved" ? new Date() : null } });
    await audit(req.ctx.workspaceId, req.ctx.userId, `payroll.${req.body.status}`, "PayrollRun", run.id);
    return updated;
  });

  r.delete("/team/payroll/:id", { onRequest: [app.member("OWNER")], schema: { tags: ["team"], params: IdParam } }, async (req) => {
    const run = await prisma.payrollRun.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId } });
    if (!run) throw notFound("Payroll");
    if (run.status !== "draft") throw badRequest("Only a draft payroll can be deleted");
    await prisma.payrollRun.delete({ where: { id: run.id } });
    return { ok: true };
  });

  r.patch(
    "/team/payslips/:id",
    {
      onRequest: [app.member("ADMIN")],
      schema: { tags: ["team"], params: IdParam, body: z.object({ absentDays: z.number().min(0).max(31).optional(), daysWorked: z.number().min(0).max(31).nullish(), bonus: z.number().min(0).optional(), overtime: z.number().min(0).optional(), deduction: z.number().min(0).optional(), advance: z.number().min(0).optional(), note: z.string().max(300).nullish() }) },
    },
    async (req) => {
      const b = req.body;
      const p = await updatePayslip(req.ctx.workspaceId, req.params.id, { absentDays: b.absentDays, daysWorked: b.daysWorked, bonusPaisa: paisa(b.bonus), overtimePaisa: paisa(b.overtime), deductionPaisa: paisa(b.deduction), advancePaisa: paisa(b.advance), note: b.note });
      const full = await prisma.payslip.findUniqueOrThrow({ where: { id: p.id }, include: { employee: true } });
      return payslipView(full);
    },
  );

  r.post("/team/payslips/:id/pay", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], params: IdParam, body: z.object({ method: z.enum(["cash", "bkash", "nagad", "bank"]).optional() }).nullish() } }, async (req) => {
    const p = await payPayslip(req.ctx.workspaceId, req.params.id, req.body?.method, req.ctx.userId);
    return payslipView(await prisma.payslip.findUniqueOrThrow({ where: { id: p.id }, include: { employee: true } }));
  });

  r.post("/team/payroll/:id/pay-all", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], params: IdParam, body: z.object({ method: z.enum(["cash", "bkash", "nagad", "bank"]).optional() }).nullish() } }, async (req) => {
    const run = await prisma.payrollRun.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, include: { payslips: { where: { paidAt: null } } } });
    if (!run) throw notFound("Payroll");
    for (const p of run.payslips) await payPayslip(req.ctx.workspaceId, p.id, req.body?.method, req.ctx.userId);
    return { paid: run.payslips.length };
  });

  /** A printable payslip. */
  r.get("/team/payslips/:id/print", { onRequest: [app.member("ADMIN")], schema: { tags: ["team"], params: IdParam } }, async (req, reply) => {
    const p = await prisma.payslip.findFirst({ where: { id: req.params.id, workspaceId: req.ctx.workspaceId }, include: { employee: true, run: true, workspace: true } });
    if (!p) throw notFound("Payslip");
    const tk = (v: number) => `৳${(v / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
    const line = (l: string, v: number, minus = false) => (v ? `<tr><td>${l}</td><td>${minus ? "−" : ""}${tk(v)}</td></tr>` : "");
    const monthName = new Date(`${p.run.month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    reply.type("text/html").send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Payslip ${esc(p.employee.name)} ${p.run.month}</title>
      <style>body{font:14px system-ui,sans-serif;max-width:560px;margin:32px auto;color:#222}h1{font-size:20px;margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}td{padding:6px 0;border-bottom:1px solid #eee}td:last-child{text-align:right;font-variant-numeric:tabular-nums}.t td{font-weight:700;border-top:2px solid #222}.m{color:#666}</style></head>
      <body onload="print()"><h1>${esc(p.workspace.name)}</h1><p class="m">Payslip for ${monthName}</p>
      <p><strong>${esc(p.employee.name)}</strong>${p.employee.title ? `, ${esc(p.employee.title)}` : ""}<br><span class="m">${p.employee.salaryType === "daily" ? `Day rate ${tk(p.employee.baseSalaryPaisa)}, ${p.daysWorked ?? 0} days` : `Monthly salary ${tk(p.employee.baseSalaryPaisa)}`}</span></p>
      <table>${line("Basic pay", p.basePaisa)}${line(`Absent ${p.absentDays} days`, p.absentDeductionPaisa, true)}${line("Allowance", p.allowancePaisa)}${line(`Commission (${p.commissionOrders} delivered orders)`, p.commissionPaisa)}${line("Bonus", p.bonusPaisa)}${line("Overtime", p.overtimePaisa)}${line("Other deductions", p.deductionPaisa, true)}
      <tr><td><strong>Gross pay</strong></td><td><strong>${tk(p.grossPaisa)}</strong></td></tr>${line("Advance taken back", p.advancePaisa, true)}<tr class="t"><td>Take-home pay</td><td>${tk(p.netPaisa)}</td></tr></table>
      <p class="m">${p.paidAt ? `Paid on ${p.paidAt.toLocaleDateString("en-GB")}${p.payMethod ? ` by ${esc(p.payMethod)}` : ""}${p.employee.payAccount ? ` to ${esc(p.employee.payAccount)}` : ""}` : "Not paid yet"}${p.note ? `<br>${esc(p.note)}` : ""}</p>
      <p style="margin-top:48px;display:flex;justify-content:space-between"><span>Employer signature</span><span>Employee signature</span></p></body></html>`);
  });
}
