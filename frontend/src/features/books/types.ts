/** Answers of the report and monthly books API. Money is whole paisa. */

export interface ProfitLoss {
  from: string;
  to: string;
  currency: string;
  revenuePaisa: number;
  cogsPaisa: number;
  grossProfitPaisa: number;
  grossMarginPct: number;
  deliveryIncomePaisa: number;
  courierFeesPaisa: number;
  returns: { orders: number; courierFeesPaisa: number };
  adSpend: { totalPaisa: number; byPlatform: { provider: string; currency: string; spendMinor: number; counted: boolean }[] };
  expenses: { totalPaisa: number; byCategory: { category: string; amountPaisa: number }[] };
  taxCollectedPaisa: number;
  discountsPaisa: number;
  netProfitPaisa: number;
  orders: number;
  bySource: { source: string; orders: number; revenuePaisa: number; grossProfitPaisa: number }[];
  itemsWithoutCost: number;
  topProducts: { name: string; quantity: number; revenuePaisa: number; profitPaisa: number }[];
}

export interface MonthTotals {
  month: string;
  revenuePaisa: number;
  grossProfitPaisa: number;
  netProfitPaisa: number;
  orders: number;
}

export interface Expense {
  id: string;
  category: string;
  amountPaisa: number;
  note: string | null;
  spentAt: string;
  /** How it got here: typed in, a monthly bill, or a paid salary. */
  from: "manual" | "monthly" | "payroll";
}
export interface ExpenseList {
  items: Expense[];
  categories: string[];
}

export interface RecurringCost {
  id: string;
  name: string;
  category: string;
  amountPaisa: number;
  dayOfMonth: number;
  startMonth: string;
  vendor: string | null;
  active: boolean;
  lastPosted: string | null;
}

export interface MonthBooks {
  month: string;
  /** The month is not over yet. */
  partial: boolean;
  pl: ProfitLoss;
  prev: MonthTotals;
  costs: { salaryPaisa: number; monthlyPaisa: number; oneOffPaisa: number; totalPaisa: number; byCategory: { category: string; amountPaisa: number }[] };
  losses: {
    returnedOrders: number;
    returnedValuePaisa: number;
    returnCourierFeesPaisa: number;
    returnRatePct: number;
    cancelledOrders: number;
    discountsPaisa: number;
    belowCost: { name: string; quantity: number; lossPaisa: number }[];
    itemsWithoutCost: number;
  };
  payroll: { status: string; people: number; unpaid: number } | null;
}

/** Cached data that changes when money is recorded. */
export const BOOKS_DATA = ["accounts", "expenses", "costs", "reports"];
