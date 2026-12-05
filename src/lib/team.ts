import { addDays, daysInMonth, diffDays, formatShort } from "./dates";
import { breastfeedingPeriod, dependentChildCount, visaRenewalDue, yearsOfService } from "./labour-code";
import { computeLeaveStats, type LeaveStats } from "./leave";
import { computePayslip } from "./payroll";
import { payrollRulesFor, sickTiersOn } from "./policies";
import { requestsOf, sickMonth } from "./sick-pay";
import type { AppState, Employee, Holiday, PayrollRun, PolicyVersion, TeamRequest } from "./types";
import { unpaidLeaveMonth } from "./unpaid-leave";

/** The signed-in user's employee id: their profile and own requests stand in for this record. */
export const ME = "emp-me";

type TeamState = Pick<AppState, "team" | "teamRequests" | "requests" | "profile" | "settings" | "holidays" | "dependents"> & Partial<Pick<AppState, "policies">>;

/**
 * The team with the signed-in user's identity taken from their profile, and, when `settings` are
 * given, their carry-over from them (the one their own balance reads).
 */
export function employees(s: Pick<TeamState, "team" | "profile"> & Partial<Pick<TeamState, "settings">>): Employee[] {
  return s.team.map((e) =>
    e.id === ME
      ? {
          ...e,
          name: s.profile.name,
          initials: s.profile.initials,
          email: s.profile.email,
          phone: s.profile.phone,
          jobTitle: s.profile.jobTitle,
          department: s.profile.department,
          manager: s.profile.manager,
          location: s.profile.location,
          startDate: s.profile.startDate,
          // One birth date for the signed-in user: the Personal details "Birthday"
          birthDate: s.profile.birthday || undefined,
          carryoverDays: s.settings ? s.settings.carryoverDays : e.carryoverDays,
        }
      : e,
  );
}

/** Still on the payroll today: no departure, or a last day that hasn't passed yet. */
export function isCurrent(e: Pick<Employee, "departure">, today: string) {
  return !e.departure || e.departure.date >= today;
}

/**
 * Worked at least part of `month` ("YYYY-MM"): started by its end and hadn't left or reached
 * the end of the contract before it began. With both dates set, the earlier one counts.
 */
/** Someone's last day of employment: the earlier of their departure and contract end, if any. */
export function employmentEnd(e: Pick<Employee, "contractEnd" | "departure">): string | undefined {
  return [e.departure?.date, e.contractEnd].filter((d): d is string => !!d).sort()[0];
}

export function employedIn(e: Pick<Employee, "startDate" | "contractEnd" | "departure">, month: string) {
  const end = employmentEnd(e);
  return e.startDate.slice(0, 7) <= month && (!end || end.slice(0, 7) >= month);
}

/**
 * The part of `month` ("YYYY-MM") someone was employed, in calendar days: 1 for a full month,
 * 6/30 for someone who started on 25 November, 0 if they weren't employed at all. Payroll
 * pro-rates base salary and allowances by it.
 */
export function monthShare(e: Pick<Employee, "startDate" | "contractEnd" | "departure">, month: string) {
  if (!employedIn(e, month)) return 0;
  const total = daysInMonth(`${month}-01`);
  const end = employmentEnd(e);
  const first = e.startDate.slice(0, 7) === month ? Number(e.startDate.slice(8, 10)) : 1;
  const last = end && end.slice(0, 7) === month ? Number(end.slice(8, 10)) : total;
  return Math.max(0, last - first + 1) / total;
}

/**
 * Gives closed months that have no saved payslips a frozen set, worked out from the team as it
 * is now, with the sick leave past the art. 113 allowance and the approved unpaid leave found in
 * `requests` (everyone's, see allRequests; `holidays` for the days unpaid leave counts). Without
 * them a closed month's payslips would be recalculated on every view and change with each later
 * raise. Months that already have payslips are left exactly as they are. Each month is computed
 * with the payroll rules in force on its last day and the sick-pay bands of `policies`.
 */
export function freezeRuns(
  runs: Record<string, PayrollRun>,
  team: Employee[],
  requests: TeamRequest[] = [],
  holidays: Holiday[] = [],
  policies: readonly PolicyVersion[] = [],
): Record<string, PayrollRun> {
  const tiersOn = sickTiersOn(policies);
  return Object.fromEntries(
    Object.entries(runs).map(([month, run]) => [
      month,
      run.lines
        ? run
        : {
            ...run,
            lines: Object.fromEntries(
              team
                .filter((e) => employedIn(e, month))
                .map((e) => {
                  const own = requestsOf(requests, e.id);
                  const end = employmentEnd(e);
                  const sick = sickMonth(own, e.startDate, month, end, tiersOn);
                  const unpaid = unpaidLeaveMonth(own, holidays, month, e.startDate, end);
                  return [e.id, computePayslip(e, {}, 0, monthShare(e, month), sick, unpaid, payrollRulesFor(policies, month).payroll)];
                }),
            ),
          },
    ]),
  );
}

export type DepartmentSlice = { name: string; count: number; share: number; payroll: number; slot: number | null };

/** How many colours the chart palette has; departments beyond it are grouped as "Other". */
export const MAX_DEPARTMENT_SLICES = 8;

/**
 * Headcount and gross payroll by department, in alphabetical order so a department keeps its
 * place and colour when the numbers change. With more departments than colours, the smallest
 * ones are grouped into a final "Other" slice (slot null).
 */
export function departmentBreakdown(list: Pick<Employee, "department" | "monthlySalary" | "dependents" | "executive" | "allowances">[]): DepartmentSlice[] {
  const by = new Map<string, { count: number; payroll: number }>();
  for (const e of list) {
    const name = e.department.trim() || "No department";
    const d = by.get(name) ?? { count: 0, payroll: 0 };
    by.set(name, { count: d.count + 1, payroll: d.payroll + computePayslip(e).gross });
  }
  const all = [...by.entries()].map(([name, d]) => ({ name, ...d }));
  // Keep the largest when there are too many; ties go to the name that sorts first
  const kept = new Set(
    [...all]
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, all.length > MAX_DEPARTMENT_SLICES ? MAX_DEPARTMENT_SLICES - 1 : MAX_DEPARTMENT_SLICES)
      .map((d) => d.name),
  );
  const total = list.length || 1;
  const slices: DepartmentSlice[] = all
    .filter((d) => kept.has(d.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((d, i) => ({ ...d, share: d.count / total, slot: i + 1 }));
  const rest = all.filter((d) => !kept.has(d.name));
  if (rest.length) {
    const count = rest.reduce((n, d) => n + d.count, 0);
    slices.push({ name: `Other (${rest.length} departments)`, count, share: count / total, payroll: rest.reduce((n, d) => n + d.payroll, 0), slot: null });
  }
  return slices;
}

/** "AO" for "Amina Ouédraogo": first letters of the first two words. */
export function initialsOf(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

/** Every leave request in the company: the user's own (as ME) and their colleagues'. */
export function allRequests(s: Pick<TeamState, "requests" | "teamRequests">): TeamRequest[] {
  return [...s.requests.map((r) => ({ ...r, employeeId: ME })), ...s.teamRequests];
}

/**
 * An employee's leave balance under the Labour Code. Everyone shares the leave policy's yearly
 * allowance and seniority steps (policies.ts); carryover is per person, and the signed-in user's
 * own is `settings.carryoverDays`.
 * The young-mother bonus (art. 182) reads their sex, birth date and approved children.
 */
export function employeeLeaveStats(e: Employee, s: TeamState, today: string): LeaveStats {
  const own = e.id === ME;
  return computeLeaveStats(
    {
      requests: own ? s.requests : s.teamRequests.filter((r) => r.employeeId === e.id),
      settings: own ? s.settings : { ...s.settings, carryoverDays: e.carryoverDays },
      holidays: s.holidays,
      policies: s.policies,
      profile: { startDate: e.startDate, sex: e.sex, birthDate: e.birthDate, children: dependentChildCount(s.dependents, e.id) },
    },
    today,
  );
}

/** Approved leave covering `day`. */
export function isOff(requests: TeamRequest[], employeeId: string, day: string) {
  return requests.some((r) => r.employeeId === employeeId && r.status === "approved" && r.from <= day && r.to >= day);
}

/**
 * Where someone's trial stands on `today`: "running" up to its last day, then "ended" if they're
 * still employed after it (no departure on or before that day). Null with no trial, or once
 * they've left by its end. Nothing here changes the contract type: that's HR's call.
 */
export function trialStatus(e: Pick<Employee, "trialEnd" | "departure">, today: string): "running" | "ended" | null {
  if (!e.trialEnd || (e.departure && e.departure.date <= e.trialEnd)) return null;
  return e.trialEnd >= today ? "running" : "ended";
}

export type HrAlert = {
  id: string;
  employeeId: string;
  date: string;
  kind: "contract-end" | "contract-ended" | "trial-end" | "visa-renewal" | "anniversary" | "departure" | "breastfeeding-end";
  label: string;
};

/**
 * Whether a CDD's end has passed while the person is still employed (no departure on or before
 * that day): going on working makes it permanent (art. 59). Like trialStatus, nothing here
 * changes the contract type: that's HR's call.
 */
export function fixedTermOverrun(e: Pick<Employee, "contract" | "contractEnd" | "departure">, today: string): boolean {
  return e.contract === "CDD" && !!e.contractEnd && e.contractEnd < today && !(e.departure && e.departure.date <= e.contractEnd);
}

/**
 * Contract ends, trial periods ending, work visas due, breastfeeding breaks ending (art. 172, read
 * from `requests`) and work anniversaries in the next `withinDays`; also fixed-term contracts that
 * have already ended while the person kept working.
 */
export function hrAlerts(list: Employee[], today: string, withinDays = 60, requests: TeamRequest[] = []): HrAlert[] {
  const until = addDays(today, withinDays);
  const soon = (d?: string): d is string => !!d && d >= today && d <= until;
  const alerts: HrAlert[] = [];
  for (const e of list) {
    // Shown even when they're leaving soon: a departure after the end still means they worked past it
    if (fixedTermOverrun(e, today)) {
      alerts.push({
        id: `${e.id}-ended`,
        employeeId: e.id,
        date: e.contractEnd!,
        kind: "contract-ended",
        label: `Contract ended ${formatShort(e.contractEnd!)} · still working means permanent (art. 59)`,
      });
    }
    // A non-national's permanent contract needs its visa renewed every two years (art. 73)
    if (e.contract === "CDI" && e.nonNational && e.workVisaOn) {
      const due = visaRenewalDue(e.workVisaOn);
      if (due <= until) alerts.push({ id: `${e.id}-visa`, employeeId: e.id, date: due, kind: "visa-renewal", label: "Work visa renewal due (art. 73)" });
    }
    // A departure coming up stands in for the other alerts, the contract end among them
    if (soon(e.departure?.date)) {
      alerts.push({ id: `${e.id}-leaving`, employeeId: e.id, date: e.departure.date, kind: "departure", label: `Last day · ${e.departure.reason.toLowerCase()}` });
      continue;
    }
    if (soon(e.contractEnd)) {
      // A CDD can only go on in writing: a renewal (art. 59, 62), or it ends
      const label = e.contract === "CDD" ? "Contract ends · renew in writing or end it (art. 59, 62)" : `${e.contract} ends`;
      alerts.push({ id: `${e.id}-end`, employeeId: e.id, date: e.contractEnd, kind: "contract-end", label });
    }
    // Working on past the trial without a written renewal makes the contract permanent (art. 51)
    if (soon(e.trialEnd) && trialStatus(e, today) === "running") {
      alerts.push({ id: `${e.id}-trial`, employeeId: e.id, date: e.trialEnd, kind: "trial-end", label: "Trial ends · without a written decision, they become permanent" });
    }
    const breastfeeding = breastfeedingPeriod(requests.filter((r) => r.employeeId === e.id), today);
    if (breastfeeding && soon(breastfeeding.until)) {
      alerts.push({ id: `${e.id}-breastfeeding`, employeeId: e.id, date: breastfeeding.until, kind: "breastfeeding-end", label: "Breastfeeding breaks end" });
    }
    const years = yearsOfService(e.startDate, until);
    const anniversary = `${Number(e.startDate.slice(0, 4)) + years}${e.startDate.slice(4)}`;
    if (years > 0 && soon(anniversary)) {
      alerts.push({
        id: `${e.id}-anniversary`,
        employeeId: e.id,
        date: anniversary,
        kind: "anniversary",
        label: `${years} ${years === 1 ? "year" : "years"} at the company`,
      });
    }
  }
  return alerts.sort((a, b) => a.date.localeCompare(b.date));
}

/** "Today", "Tomorrow", "In 12 days". */
export function inDays(today: string, date: string) {
  const n = diffDays(today, date);
  return n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`;
}
