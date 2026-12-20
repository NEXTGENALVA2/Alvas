/** Answers of the team and payroll API. Money is whole paisa. */

export interface Advance {
  id: string;
  amountPaisa: number;
  givenAt: string;
  note: string | null;
  recovered: boolean;
}
export interface Employee {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  title: string | null;
  department: string | null;
  userId: string | null;
  joinedAt: string;
  leftAt: string | null;
  active: boolean;
  salaryType: "monthly" | "daily";
  /** A month's salary, or one day's pay. */
  baseSalaryPaisa: number;
  allowancePaisa: number;
  commissionPerOrderPaisa: number;
  payMethod: string | null;
  payAccount: string | null;
  note: string | null;
  advanceOwedPaisa: number;
  advances: Advance[];
  ordersThisMonth: number;
  deliveredThisMonth: number;
}
export interface Team {
  month: string;
  members: { userId: string; name: string; email: string }[];
  employees: Employee[];
}

export interface Payslip {
  id: string;
  name: string;
  title: string | null;
  salaryType: "monthly" | "daily";
  daysWorked: number | null;
  basePaisa: number;
  absentDays: number;
  absentDeductionPaisa: number;
  allowancePaisa: number;
  commissionPaisa: number;
  commissionOrders: number;
  overtimePaisa: number;
  bonusPaisa: number;
  deductionPaisa: number;
  advancePaisa: number;
  netPaisa: number;
  paidAt: string | null;
}
export interface Payroll {
  month: string;
  run: { id: string; status: "draft" | "approved" | "paid"; workingDays: number } | null;
  payslips: Payslip[];
  totals: { grossPaisa: number; netPaisa: number; paidPaisa: number; advancePaisa: number; people: number; paid: number };
  history: { month: string; status: string; people: number; grossPaisa: number; netPaisa: number }[];
}

export const PAY_METHODS = [
  ["cash", "Cash"],
  ["bkash", "bKash"],
  ["nagad", "Nagad"],
  ["bank", "Bank"],
] as const;

/** Cached data that changes when salaries do. */
export const TEAM_DATA = ["team", "accounts", "expenses", "reports"];
