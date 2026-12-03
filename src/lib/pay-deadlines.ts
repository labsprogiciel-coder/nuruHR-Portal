import { addDays, addMonths, diffDays } from "./dates";
import type { PayrollRun } from "./types";

/**
 * Pay deadlines under the Labour Code. Monthly pay is made at the latest 8 days after the end of
 * the month worked (art. 218). Fortnightly, weekly and daily pay have shorter limits, but NuruHR
 * only pays monthly staff, so only the monthly rule is kept. To verify against the current text.
 */
export const PAY_DEADLINE_RULES = {
  verified: false,
  /** Days after the last day of the month worked (art. 218) */
  monthlyDays: 8,
  /** "Due soon" from this many days before the deadline */
  soonDays: 3,
} as const;

/** "2026-11" → "2026-11-30" */
export function lastDayOfMonth(month: string): string {
  return addDays(addMonths(`${month}-01`, 1), -1);
}

/** The last day to pay `month` ("YYYY-MM"): its last day + 8 days (art. 218), "YYYY-MM-DD". */
export function payDeadline(month: string): string {
  return addDays(lastDayOfMonth(month), PAY_DEADLINE_RULES.monthlyDays);
}

export type PayStatus =
  | { kind: "upcoming"; deadline: string; daysLeft: number }
  | { kind: "due-soon"; deadline: string; daysLeft: number }
  | { kind: "overdue"; deadline: string; daysOverdue: number }
  | { kind: "paid-on-time"; deadline: string; paidOn: string }
  | { kind: "paid-late"; deadline: string; paidOn: string; daysLate: number };

/** The day a run was marked paid, "YYYY-MM-DD", or null while it isn't paid. */
export function paidOn(run: Pick<PayrollRun, "status" | "paidAt"> | undefined): string | null {
  return run?.status === "paid" && run.paidAt ? run.paidAt.slice(0, 10) : null;
}

/**
 * Where `month`'s pay stands on `today` against the art. 218 deadline. A month counts as paid only
 * once its run is marked paid; a validated run is still unpaid. A paid run saved without a date is
 * read as paid on time.
 */
export function payStatus(month: string, run: Pick<PayrollRun, "status" | "paidAt"> | undefined, today: string): PayStatus {
  const deadline = payDeadline(month);
  if (run?.status === "paid") {
    const on = paidOn(run);
    if (!on) return { kind: "paid-on-time", deadline, paidOn: deadline };
    const late = diffDays(deadline, on);
    return late > 0 ? { kind: "paid-late", deadline, paidOn: on, daysLate: late } : { kind: "paid-on-time", deadline, paidOn: on };
  }
  const left = diffDays(today, deadline);
  if (left < 0) return { kind: "overdue", deadline, daysOverdue: -left };
  return left <= PAY_DEADLINE_RULES.soonDays ? { kind: "due-soon", deadline, daysLeft: left } : { kind: "upcoming", deadline, daysLeft: left };
}

/** The month before `today`'s: the latest month that has ended, so the latest one that should be paid. */
export function latestMonthToPay(today: string): string {
  return addMonths(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
}

/**
 * Whether the page should judge `month`'s pay against its deadline. A month with no run is only
 * judged from the latest month to pay on, and only when someone is on its payroll: months before
 * the company used the app were never run here, so they aren't reported as overdue.
 */
export function judgesPay(month: string, run: PayrollRun | undefined, today: string, hasStaff: boolean): boolean {
  return Boolean(run) || (hasStaff && month >= latestMonthToPay(today));
}

export type PayAttention = { month: string; status: Extract<PayStatus, { kind: "due-soon" | "overdue" }> };

/**
 * Months whose pay needs attention on `today`: the latest ended month when it is due soon or
 * overdue and not paid, and any other validated month still unpaid past its deadline. Oldest first.
 */
export function payAttention(runs: Record<string, PayrollRun>, today: string): PayAttention[] {
  const months = new Set([latestMonthToPay(today), ...Object.values(runs).filter((r) => r.status === "validated").map((r) => r.month)]);
  const out: PayAttention[] = [];
  for (const month of [...months].sort()) {
    if (month >= today.slice(0, 7)) continue;
    const status = payStatus(month, runs[month], today);
    if (status.kind === "due-soon" || status.kind === "overdue") out.push({ month, status });
  }
  return out;
}

/** Whether a "paid on" day is allowed for `month`: not in the future, not before the month's first day. */
export function payDateError(month: string, date: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Enter the day the salaries were paid.";
  if (date > today) return "It can't be in the future.";
  if (date < `${month}-01`) return "It can't be before the month started.";
  return null;
}
