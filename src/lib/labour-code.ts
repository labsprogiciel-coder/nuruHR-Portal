import type { Dependent, Employee, LeaveType } from "./types";

/**
 * Leave rules from the Burkina Faso Labour Code: Loi n° 013-2026/ALP du 6 mai 2026, promulgated by
 * décret n° 2026-0613/PF on 25 May 2026. It repeals Loi n° 028-2008/AN (art. 440).
 * These are statutory minimums; a contract or collective agreement may be more generous,
 * which is why the yearly allowance in Settings can go above 30 days but not below.
 */
export const LABOUR_CODE = {
  country: "Burkina Faso",
  name: "Burkina Faso Labour Code",
  reference: "Loi n° 013-2026/ALP",
} as const;

/** Paid leave accrues at 2.5 calendar days per month of actual service (art. 180)… */
export const ANNUAL_DAYS_PER_MONTH = 2.5;
/** …so a full year of service earns 30 calendar days. */
export const STATUTORY_ANNUAL_DAYS = 12 * ANNUAL_DAYS_PER_MONTH;

/** Extra working days after 20, 25 and 30 years with the same employer (art. 181). */
const SENIORITY_STEPS: [years: number, days: number][] = [
  [30, 6],
  [25, 4],
  [20, 2],
];

/** Absences for family events affecting the employee's household aren't deducted, up to this many working days a year (art. 183). */
export const FAMILY_EVENT_DAYS = 15;

/** Maternity leave: 14 weeks, starting 8 to 4 weeks before the expected due date (art. 169). */
export const MATERNITY_WEEKS = 14;
/** It can be extended by up to 3 weeks for a certified illness caused by the pregnancy or the birth (art. 169). */
export const MATERNITY_EXTENSION_WEEKS = 3;

/**
 * Women employees or apprentices under 22 get 2 extra working days per dependent child, and
 * their leave pay rises with them (art. 182). See youngMotherBonusDays.
 */
export const YOUNG_MOTHER_DAYS_PER_CHILD = 2;
/** The art. 182 age limit: "âgées de moins de vingt-deux ans". */
export const YOUNG_MOTHER_AGE_LIMIT = 22;

/**
 * How each leave type is counted. Annual and maternity leave run in calendar days (weekends
 * included); everything else counts working days. Public holidays are never counted.
 */
export const COUNTED_IN: Record<LeaveType, "calendar" | "working"> = {
  "Annual leave": "calendar",
  Sick: "working",
  "Family event": "working",
  Maternity: "calendar",
  "Half-day leave": "working",
  Personal: "working",
};

/**
 * Whether a type is taken from the annual allowance. Sick and maternity leave suspend the
 * contract instead; family events are free up to FAMILY_EVENT_DAYS a year (see leave.ts).
 */
export const DEDUCTED: Record<LeaveType, boolean> = {
  "Annual leave": true,
  Sick: false,
  "Family event": false,
  Maternity: false,
  "Half-day leave": true,
  Personal: true,
};

export function seniorityBonusDays(years: number): number {
  return SENIORITY_STEPS.find(([min]) => years >= min)?.[1] ?? 0;
}

/** Whole years of service on `today`. */
export function yearsOfService(startDate: string, today: string): number {
  if (!startDate || startDate > today) return 0;
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - sy - (tm < sm || (tm === sm && td < sd) ? 1 : 0);
}

/**
 * Whether someone born on `birthDate` counts as "under 22" for the leave year of `today`.
 * ASSUMPTION (to confirm with an accountant): the age is taken on 1 January of the leave year,
 * so the bonus holds for the whole year even if she turns 22 during it. Change it here only.
 */
export function underYoungMotherAge(birthDate: string, today: string): boolean {
  // Full years on 1 January (yearsOfService counts whole years between two dates)
  return yearsOfService(birthDate, `${today.slice(0, 4)}-01-01`) < YOUNG_MOTHER_AGE_LIMIT;
}

/**
 * Her "enfants à charge" for art. 182. ASSUMPTION (to confirm with an accountant): a child in
 * the family register that HR approved. Deliberately not tied to the "counts for IUTS" switch,
 * which is a tax decision.
 */
export function dependentChildCount(dependents: Pick<Dependent, "employeeId" | "relationship" | "status">[], employeeId: string): number {
  return dependents.filter((d) => d.employeeId === employeeId && d.relationship === "child" && d.status === "approved").length;
}

/** What the young-mother rule needs to know about someone. Unknown sex or birth date: the rule doesn't apply. */
export type YoungMotherFacts = Partial<Pick<Employee, "sex" | "birthDate">> & { children?: number };

/**
 * Extra days under art. 182: YOUNG_MOTHER_DAYS_PER_CHILD per dependent child for a woman under
 * 22 (see underYoungMotherAge). It applies whatever the contract type, since the article covers
 * both employees and apprentices.
 */
export function youngMotherBonusDays(p: YoungMotherFacts | undefined, today: string): number {
  if (!p || p.sex !== "female" || !p.birthDate || !p.children) return 0;
  return underYoungMotherAge(p.birthDate, today) ? YOUNG_MOTHER_DAYS_PER_CHILD * p.children : 0;
}

/**
 * Days the employee is entitled to in `today`'s calendar year: the yearly allowance, pro-rated
 * by full months of service in the year they were hired, plus the seniority bonus and the
 * young-mother bonus. Neither bonus is pro-rated in the hiring year.
 * Both bonuses are "jours ouvrables" (working days) in the Code, while annual leave is counted in
 * calendar days; like seniority, the young-mother days are simply added to the calendar-day
 * allowance. That simplification is to be confirmed with an accountant.
 */
export function annualEntitlement(yearlyDays: number, startDate: string | undefined, today: string, mother?: YoungMotherFacts) {
  const year = Number(today.slice(0, 4));
  // Not started by the end of the leave year: nothing yet, young-mother days included
  const notYetHired = !!startDate && Number(startDate.slice(0, 4)) > year;
  let base = yearlyDays;
  if (startDate && Number(startDate.slice(0, 4)) === year) {
    const month = Number(startDate.slice(5, 7)) - 1;
    const fullMonths = 12 - month - (Number(startDate.slice(8, 10)) > 1 ? 1 : 0);
    base = Math.round(((yearlyDays * Math.max(0, fullMonths)) / 12) * 2) / 2;
  } else if (notYetHired) {
    base = 0;
  }
  const seniority = startDate ? seniorityBonusDays(yearsOfService(startDate, today)) : 0;
  const youngMother = notYetHired ? 0 : youngMotherBonusDays(mother, today);
  return { base, seniority, youngMother, total: base + seniority + youngMother };
}
