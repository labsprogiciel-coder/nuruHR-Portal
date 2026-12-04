import { addDays, addMonths, diffDays } from "./dates";
import { normalizeSlip, PAYROLL_RULES } from "./payroll";
import type { Employee, LeaveRequest, PayrollRun, TeamRequest } from "./types";

/**
 * The leave allowance (allocation de congé, art. 194): paid before the worker leaves on annual
 * leave, at least the average of the salary and pay elements of art. 215 over the 12 months
 * before the leave starts. Tracking only: it never changes a payslip. To verify.
 */
export const LEAVE_ALLOWANCE_RULES = {
  verified: false,
  /** Months of history averaged (art. 194, 215) */
  months: 12,
  /** "Due soon" from this many days before the due date */
  soonDays: 3,
  /** The payroll page lists leave starting within this many days */
  horizonDays: 45,
} as const;

/** Approved annual leave: the only leave the allowance is tracked for. */
export const hasLeaveAllowance = (r: Pick<LeaveRequest, "status" | "type">) => r.status === "approved" && r.type === "Annual leave";

/** Calendar days from `from` to `to`, both included. */
export const calendarDays = (from: string, to: string) => Math.max(0, diffDays(from, to) + 1);

/**
 * The pay elements of one month for art. 215: base salary, allowances other than transport,
 * overtime and bonus. ASSUMPTION (to confirm with an accountant): the transport allowance is the
 * only one treated as an expense reimbursement and left out; the base counted is the one on the
 * payslip (pro-rated for a part month), before unpaid absence, sick or unpaid leave.
 */
export function payElements(s: ReturnType<typeof normalizeSlip>) {
  let allowances = 0;
  for (const [kind, amount] of Object.entries(s.allowances)) if (kind !== "transport") allowances += amount ?? 0;
  return s.base + allowances + s.overtime + s.bonus;
}

/** The same pay elements from the employee file: base salary plus allowances other than transport. */
export function currentPayElements(e: Pick<Employee, "monthlySalary" | "allowances">) {
  let allowances = 0;
  for (const [kind, amount] of Object.entries(e.allowances ?? {})) if (kind !== "transport") allowances += amount ?? 0;
  return e.monthlySalary + allowances;
}

export type LeaveAllowanceMinimum = {
  /** The minimum to pay, FCFA */
  minimum: number;
  /** Monthly average of the pay elements */
  monthlyAverage: number;
  /** Months with a frozen payslip that were averaged; 0 when the current salary was used */
  months: number;
  /** Calendar days of leave */
  days: number;
};

/**
 * The least the leave allowance can be for `leave` (art. 194, 215): the monthly average of the
 * employee's pay elements over the 12 calendar months before the month the leave starts, from the
 * frozen payslips of validated and paid months, averaged over the months that have one. With no
 * payslip in that window, the current base salary plus allowances other than transport.
 * ASSUMPTION (to confirm with an accountant): the allowance is the monthly average ÷ 30 for each
 * calendar day of leave (from and to included), rounded to the franc; the transport allowance is
 * left out as an expense reimbursement.
 */
export function leaveAllowanceMinimum(
  e: Pick<Employee, "id" | "monthlySalary" | "allowances">,
  runs: Record<string, PayrollRun>,
  leave: Pick<LeaveRequest, "from" | "to">,
): LeaveAllowanceMinimum {
  const startMonth = leave.from.slice(0, 7);
  const firstMonth = addMonths(`${startMonth}-01`, -LEAVE_ALLOWANCE_RULES.months).slice(0, 7);
  const totals: number[] = [];
  for (const [month, run] of Object.entries(runs)) {
    const line = run.lines?.[e.id];
    if (!line || month < firstMonth || month >= startMonth) continue;
    totals.push(payElements(normalizeSlip(line)));
  }
  const monthlyAverage = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : currentPayElements(e);
  const days = calendarDays(leave.from, leave.to);
  return {
    minimum: Math.round((monthlyAverage / PAYROLL_RULES.time.daysPerMonth) * days),
    monthlyAverage: Math.round(monthlyAverage),
    months: totals.length,
    days,
  };
}

/** The allowance is due by the day before the leave starts (art. 194: "before the worker leaves"). */
export const leaveAllowanceDue = (r: Pick<LeaveRequest, "from">) => addDays(r.from, -1);

export type LeaveAllowanceStatus =
  | { kind: "due"; due: string; daysLeft: number }
  | { kind: "due-soon"; due: string; daysLeft: number }
  /** The leave has started and nothing is recorded */
  | { kind: "late"; due: string }
  | { kind: "paid"; due: string; paidOn: string; late: boolean };

/** Where a leave's allowance stands on `today`. Paid late means paid on or after the first day of leave. */
export function leaveAllowanceStatus(r: Pick<LeaveRequest, "from" | "allowancePaidOn">, today: string): LeaveAllowanceStatus {
  const due = leaveAllowanceDue(r);
  if (r.allowancePaidOn) return { kind: "paid", due, paidOn: r.allowancePaidOn, late: r.allowancePaidOn >= r.from };
  if (today >= r.from) return { kind: "late", due };
  const left = diffDays(today, due);
  return left <= LEAVE_ALLOWANCE_RULES.soonDays ? { kind: "due-soon", due, daysLeft: left } : { kind: "due", due, daysLeft: left };
}

/**
 * The leave allowances to show on `today`: approved annual leave starting within the next 45
 * days (paid or not), and leave already started without a recorded payment. Soonest first.
 */
export function leaveAllowanceList(requests: TeamRequest[], today: string): TeamRequest[] {
  const horizon = addDays(today, LEAVE_ALLOWANCE_RULES.horizonDays);
  return requests
    .filter((r) => hasLeaveAllowance(r) && (r.from > today ? r.from <= horizon : !r.allowancePaidOn))
    .sort((a, b) => a.from.localeCompare(b.from));
}

/** Unpaid allowances due within 3 days or late on `today`, for the overview. */
export function leaveAllowanceAttention(requests: TeamRequest[], today: string): TeamRequest[] {
  return leaveAllowanceList(requests, today).filter((r) => {
    const k = leaveAllowanceStatus(r, today).kind;
    return k === "due-soon" || k === "late";
  });
}

/** Why a payment can't be recorded, or null: an amount of zero or more, a day that isn't in the future. */
export function leaveAllowanceError(paidOn: string, amount: number, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return "Enter the day it was paid.";
  if (paidOn > today) return "It can't be in the future.";
  if (!Number.isFinite(amount) || amount < 0) return "Enter an amount of zero or more.";
  return null;
}

/**
 * v16: approved annual leave that started before `today` with nothing recorded is assumed paid on
 * the day before it started, at the minimum, so old data doesn't show as late. Everything else is
 * returned as it is.
 */
export function withAssumedAllowances<R extends LeaveRequest>(
  requests: R[],
  employeeOf: (r: R) => Pick<Employee, "id" | "monthlySalary" | "allowances"> | undefined,
  runs: Record<string, PayrollRun>,
  today: string,
): R[] {
  return requests.map((r) => {
    if (!hasLeaveAllowance(r) || r.allowancePaidOn || r.from >= today) return r;
    const e = employeeOf(r);
    if (!e) return r;
    return { ...r, allowancePaidOn: leaveAllowanceDue(r), allowanceAmount: leaveAllowanceMinimum(e, runs, r).minimum };
  });
}
