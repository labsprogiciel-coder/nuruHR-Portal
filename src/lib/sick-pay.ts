import { addDays, daysInMonth, rangeKeys } from "./dates";
import { SICK_PAY_DAYS_PER_MONTH, SICK_PAY_TIERS, sickPayQuota, sickPayTier, type SickPayTier } from "./labour-code";
import type { LeaveRequest, TeamRequest } from "./types";

/**
 * Sick pay under art. 113 of the Labour Code, worked out from approved "Sick" requests.
 *
 * ASSUMPTIONS (to confirm with an accountant):
 * - Sick absence is counted in calendar days, from the request's first to last day (the period on
 *   the medical certificate), not the working days the request counts for leave.
 * - Overlapping or back-to-back sick requests are one absence; a day is never counted twice.
 * - The tier is set by completed years of service on the first day of each absence (sickPayTier),
 *   leaving out approved Child care and Spouse care leave before it (art. 109, see serviceYears).
 * - Within a calendar year, days are paid in order: full pay while the days already used that year
 *   are below the full-pay quota of the absence's tier, then half pay up to full + half, then
 *   nothing. "The total of these payments is the maximum the worker can claim during a calendar
 *   year" (art. 113), so the count starts again on 1 January.
 * - A day of half pay takes off half a day's salary, an unpaid day a full day's, each at the monthly
 *   salary ÷ 30, like the payroll's unpaid absence.
 */

/** What the sick-pay rules read from a request. */
export type SickRequest = Pick<LeaveRequest, "type" | "status" | "from" | "to"> & { id?: string };

export type SickPay = "full" | "half" | "unpaid";
export type SickDay = { date: string; pay: SickPay; tier: SickPayTier };
export type SickSplit = { full: number; half: number; unpaid: number };

const NONE: SickSplit = { full: 0, half: 0, unpaid: 0 };

/**
 * The art. 113 bands in force on a day: the leave policy's (see sickTiersOn in policies.ts), the
 * legal ones by default. The bands of an absence are read on its first day, like its tier.
 */
export type TiersOn = (date: string) => readonly SickPayTier[];
const LEGAL: TiersOn = () => SICK_PAY_TIERS;

/** One employee's requests, out of everyone's (see allRequests). */
export function requestsOf<T extends Pick<TeamRequest, "employeeId">>(requests: T[], employeeId: string): T[] {
  return requests.filter((r) => r.employeeId === employeeId);
}

/**
 * Approved sick requests merged into absences, oldest first: requests that overlap or follow on
 * the next day (an extended certificate) make one absence.
 */
export function sickAbsences(requests: SickRequest[]): { from: string; to: string }[] {
  const sick = requests
    .filter((r) => r.type === "Sick" && r.status === "approved" && r.from && r.to >= r.from)
    .map((r) => ({ from: r.from, to: r.to }))
    .sort((a, b) => a.from.localeCompare(b.from));
  const merged: { from: string; to: string }[] = [];
  for (const r of sick) {
    const last = merged[merged.length - 1];
    if (last && r.from <= addDays(last.to, 1)) {
      if (r.to > last.to) last.to = r.to;
    } else merged.push({ ...r });
  }
  return merged;
}

/** Every sick day in `year`, oldest first, with how it is paid. */
export function sickDays(requests: SickRequest[], startDate: string | undefined, year: number, tiersOn: TiersOn = LEGAL): SickDay[] {
  // Days before someone started are not theirs to be paid for, nor count against the allowance
  const first = startDate && startDate > `${year}-01-01` ? startDate : `${year}-01-01`;
  const last = `${year}-12-31`;
  const days: SickDay[] = [];
  for (const a of sickAbsences(requests)) {
    if (a.to < first || a.from > last) continue;
    // The tier is read on the absence's own first day, even when it began the year before
    const tier = sickPayTier(startDate, a.from, requests, tiersOn(a.from));
    const quota = sickPayQuota(tier);
    for (const date of rangeKeys(a.from < first ? first : a.from, a.to > last ? last : a.to)) {
      const used = days.length;
      days.push({ date, tier, pay: used < quota.full ? "full" : used < quota.full + quota.half ? "half" : "unpaid" });
    }
  }
  return days;
}

/** How many of `days` fall between `from` and `to` (inclusive), by pay. */
export function splitDays(days: SickDay[], from: string, to: string): SickSplit {
  const split = { ...NONE };
  for (const d of days) if (d.date >= from && d.date <= to) split[d.pay]++;
  return split;
}

/**
 * An employee's sick days in a payroll month ("YYYY-MM"), by pay. Only days they were employed
 * count: from their start date (see sickDays) to `lastDay` (the earlier of departure and contract end, see
 * employmentEnd), the same days monthShare pays for.
 */
export function sickMonth(requests: SickRequest[], startDate: string | undefined, month: string, lastDay?: string, tiersOn: TiersOn = LEGAL): SickSplit {
  const from = `${month}-01`;
  const end = `${month}-${String(daysInMonth(from)).padStart(2, "0")}`;
  const to = lastDay && lastDay < end ? lastDay : end;
  return splitDays(sickDays(requests, startDate, Number(month.slice(0, 4)), tiersOn), from, to);
}

export type SickYear = SickSplit & {
  year: number;
  /** The tier that applies to an absence starting on `today` */
  tier: SickPayTier;
  /** Calendar days of approved sick leave in the year, booked ahead included */
  used: number;
  fullLeft: number;
  halfLeft: number;
};

/** Where an employee stands for sick pay in `today`'s calendar year. */
export function sickYear(requests: SickRequest[], startDate: string | undefined, today: string, tiersOn: TiersOn = LEGAL): SickYear {
  const year = Number(today.slice(0, 4));
  const days = sickDays(requests, startDate, year, tiersOn);
  const tier = sickPayTier(startDate, today, requests, tiersOn(today));
  const quota = sickPayQuota(tier);
  const used = days.length;
  return {
    year,
    tier,
    used,
    ...splitDays(days, `${year}-01-01`, `${year}-12-31`),
    fullLeft: Math.max(0, quota.full - used),
    halfLeft: Math.max(0, quota.full + quota.half - Math.max(used, quota.full)),
  };
}

/**
 * How the days of a sick request from `from` to `to` would be paid, alongside the employee's
 * other requests. `excludeId` leaves out the request being edited. Days another approved sick
 * request already covers still count here, since this certificate covers them too.
 */
export function requestSickPay(
  requests: SickRequest[],
  startDate: string | undefined,
  range: { from: string; to: string },
  excludeId?: string,
  tiersOn: TiersOn = LEGAL,
): SickSplit {
  if (!range.from || !range.to || range.to < range.from) return { ...NONE };
  const others = requests.filter((r) => !excludeId || r.id !== excludeId);
  const all: SickRequest[] = [...others, { type: "Sick", status: "approved", from: range.from, to: range.to }];
  const split = { ...NONE };
  for (let y = Number(range.from.slice(0, 4)); y <= Number(range.to.slice(0, 4)); y++) {
    const s = splitDays(sickDays(all, startDate, y, tiersOn), range.from, range.to);
    split.full += s.full;
    split.half += s.half;
    split.unpaid += s.unpaid;
  }
  return split;
}

/**
 * What a month's sick days take off the salary: half a day's pay for each half-pay day, a full
 * day's for each unpaid day, at the monthly salary ÷ 30. Before the cap computePayslip applies.
 */
export function sickDeduction(monthlySalary: number, split: Pick<SickSplit, "half" | "unpaid">): number {
  const day = monthlySalary / SICK_PAY_DAYS_PER_MONTH;
  return Math.round(split.half * 0.5 * day + split.unpaid * day);
}

/** "Paid in full: 3 days · half pay: 2 days · unpaid: 1 day", leaving out the parts at zero. */
export function sickSplitLabel(s: SickSplit): string {
  const d = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  return [s.full ? `Paid in full: ${d(s.full)}` : "", s.half ? `half pay: ${d(s.half)}` : "", s.unpaid ? `unpaid: ${d(s.unpaid)}` : ""]
    .filter(Boolean)
    .join(" · ")
    .replace(/^./, (c) => c.toUpperCase());
}
