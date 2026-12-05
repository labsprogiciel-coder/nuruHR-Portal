import { addDays, addMonths, daysInMonth, diffDays, rangeKeys } from "./dates";
import type { Dependent, Employee, FixedTermContract, FixedTermExemption, LeaveRequest, LeaveType, SeniorityStep, TrialCategory } from "./types";

/**
 * Leave rules from the Burkina Faso Labour Code: Loi n° 013-2026/ALP du 6 mai 2026, promulgated by
 * décret n° 2026-0613/PF on 25 May 2026. It repeals Loi n° 028-2008/AN (art. 440).
 * These are statutory minimums; a contract or collective agreement may be more generous,
 * which is why the leave policy (policies.ts) can raise the yearly allowance, seniority steps
 * and sick pay above them but not below.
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
export const SENIORITY_STEPS: readonly SeniorityStep[] = [
  { years: 20, days: 2 },
  { years: 25, days: 4 },
  { years: 30, days: 6 },
];

/** Absences for family events affecting the employee's household aren't deducted, up to this many working days a year (art. 183). */
export const FAMILY_EVENT_DAYS = 15;

/** Maternity leave: 14 weeks, starting 8 to 4 weeks before the expected due date (art. 169). */
export const MATERNITY_WEEKS = 14;
/** It can be extended by up to 3 weeks for a certified illness caused by the pregnancy or the birth (art. 169). */
export const MATERNITY_EXTENSION_WEEKS = 3;

/**
 * Maternity leave in detail (art. 169–172).
 * Art. 169 al. 1: the leave starts "au plus tôt huit semaines et au plus tard quatre semaines avant
 * la date présumée de l'accouchement". Al. 2: "Toutefois, la femme enceinte peut bénéficier du congé
 * de maternité au plus tard deux semaines avant la date présumée de l'accouchement, après avis d'un
 * médecin attesté par un certificat médical." Al. 3: "La femme ne peut bénéficier d'un congé de
 * maternité de plus de dix semaines à partir de la date effective de l'accouchement, sauf cas
 * d'accouchement avant la date présumée ou de départ en congé de maternité moins de quatre semaines
 * avant la date présumée de l'accouchement conformément à l'alinéa 2 ci-dessus."
 * Art. 170 (pay during the 14 weeks: social security, with the employer paying the part not
 * subject to contributions) is not modelled here; payroll is unchanged.
 */
export const MATERNITY_EARLIEST_WEEKS_BEFORE = 8;
export const MATERNITY_LATEST_WEEKS_BEFORE = 4;
/** With a doctor's certificate (art. 169 al. 2) */
export const MATERNITY_CERTIFIED_LATEST_WEEKS_BEFORE = 2;
/** At most 10 weeks of leave from the actual birth, with the al. 3 exceptions */
export const MATERNITY_POST_BIRTH_WEEKS = 10;
/** "Il ne peut en outre, même avec son accord, l'employer dans les six semaines qui suivent son accouchement." (art. 171) */
export const POST_BIRTH_NO_WORK_WEEKS = 6;
/** Breastfeeding breaks: 15 months from her return to work, 1 h 30 in all per working day, paid (art. 172). */
export const BREASTFEEDING_MONTHS = 15;
export const BREASTFEEDING_MINUTES_PER_DAY = 90;

/** What the maternity rules read on a request. */
export type MaternityFacts = {
  from: string;
  to: string;
  dueDate?: string;
  lateStartCertified?: boolean;
  extensionWeeks?: number;
  birthDate?: string;
};

/** Extension weeks as a whole number from 0 to MATERNITY_EXTENSION_WEEKS. */
export function maternityExtension(weeks: number | undefined): number {
  return Math.min(MATERNITY_EXTENSION_WEEKS, Math.max(0, Math.floor(weeks ?? 0)));
}

/**
 * The first and last allowed start for a due date: 8 to 4 weeks before it, or up to 2 weeks
 * before it with a doctor's certificate (art. 169 al. 1–2).
 */
export function maternityStartWindow(dueDate: string, lateStartCertified = false): { earliest: string; latest: string } {
  const latestWeeks = lateStartCertified ? MATERNITY_CERTIFIED_LATEST_WEEKS_BEFORE : MATERNITY_LATEST_WEEKS_BEFORE;
  return { earliest: addDays(dueDate, -7 * MATERNITY_EARLIEST_WEEKS_BEFORE), latest: addDays(dueDate, -7 * latestWeeks) };
}

/**
 * "Start between Dec 21, 2026 and Jan 18, 2027 (art. 169)" when the start is outside the window;
 * null when it's inside, or with no due date (requests saved before the due date was asked for).
 * `format` turns a date key into the text shown.
 */
export function maternityStartProblem(
  r: Pick<MaternityFacts, "from" | "dueDate" | "lateStartCertified">,
  format: (key: string) => string = (k) => k,
): string | null {
  if (!r.dueDate || !r.from) return null;
  const { earliest, latest } = maternityStartWindow(r.dueDate, r.lateStartCertified);
  return r.from < earliest || r.from > latest ? `Start between ${format(earliest)} and ${format(latest)} (art. 169)` : null;
}

/** Last day of a maternity leave starting on `from`: 14 weeks less a day, plus any extension weeks. */
export function maternityEnd(from: string, extensionWeeks = 0): string {
  return addDays(from, 7 * (MATERNITY_WEEKS + maternityExtension(extensionWeeks)) - 1);
}

/**
 * Whether the leave started less than 4 weeks before the due date under a doctor's certificate,
 * one of the two exceptions to the 10-week limit (art. 169 al. 3).
 * ASSUMPTION (to confirm with a labour lawyer): the exception needs both the certificate and a
 * start actually later than 4 weeks before the due date; with no due date on file, the
 * certificate alone counts.
 */
export function lateCertifiedStart(r: Pick<MaternityFacts, "from" | "dueDate" | "lateStartCertified">): boolean {
  if (!r.lateStartCertified) return false;
  return !r.dueDate || r.from > maternityStartWindow(r.dueDate).latest;
}

/**
 * The last day of leave allowed after the birth: birth date + 10 weeks − 1 day, plus the extension
 * weeks for a certified illness.
 * ASSUMPTION (to confirm with a labour lawyer): the 10 weeks count from the day of the birth
 * included, and an extension for illness adds to them as it adds to the 14 weeks.
 */
export function postBirthLimitEnd(birthDate: string, extensionWeeks = 0): string {
  return addDays(birthDate, 7 * (MATERNITY_POST_BIRTH_WEEKS + maternityExtension(extensionWeeks)) - 1);
}

/**
 * The last day of the 6 weeks after the birth in which she can't be employed (art. 171), and so
 * the day before her earliest return.
 * ASSUMPTION (to confirm with a labour lawyer): counted like the 10 weeks, from the day of the
 * birth included: born on 1 March, she can be back on 12 April.
 */
export function noWorkUntil(birthDate: string): string {
  return addDays(birthDate, 7 * POST_BIRTH_NO_WORK_WEEKS - 1);
}

export type BirthCheck = {
  /** The leave runs past the 10 weeks after the birth (art. 169 al. 3): the day it should end */
  tooLongUntil: string | null;
  /** The leave ends inside the 6 weeks after the birth (art. 171): her earliest return */
  earliestReturn: string | null;
  /** The end date that settles both, or null when nothing needs changing */
  adjustedEnd: string | null;
};

/**
 * What a recorded birth means for the end of the leave. Information only: HR decides.
 * The 10-week limit doesn't apply when the birth came before the due date or the leave started
 * late under a doctor's certificate (art. 169 al. 3).
 * ASSUMPTION: with no due date on file, the birth isn't known to be early, so the limit applies.
 */
export function birthCheck(r: MaternityFacts): BirthCheck {
  if (!r.birthDate) return { tooLongUntil: null, earliestReturn: null, adjustedEnd: null };
  const early = !!r.dueDate && r.birthDate < r.dueDate;
  const limit = postBirthLimitEnd(r.birthDate, r.extensionWeeks);
  const tooLongUntil = !early && !lateCertifiedStart(r) && r.to > limit ? limit : null;
  const lastNoWork = noWorkUntil(r.birthDate);
  const earliestReturn = r.to < lastNoWork ? addDays(lastNoWork, 1) : null;
  return { tooLongUntil, earliestReturn, adjustedEnd: tooLongUntil ?? (earliestReturn ? lastNoWork : null) };
}

/** Approved maternity leave covering `date`. */
export function onMaternityLeave(
  requests: Pick<LeaveRequest, "type" | "status" | "from" | "to">[],
  date: string,
): boolean {
  return !!date && requests.some((r) => r.type === "Maternity" && r.status === "approved" && r.from <= date && r.to >= date);
}

/** `date` falls in the 6 weeks after a birth recorded on an approved maternity leave (art. 171). */
export function inPostBirthWeeks(
  requests: Pick<LeaveRequest, "type" | "status" | "birthDate">[],
  date: string,
): boolean {
  return (
    !!date &&
    requests.some((r) => r.type === "Maternity" && r.status === "approved" && !!r.birthDate && r.birthDate <= date && date <= noWorkUntil(r.birthDate))
  );
}

/**
 * The breastfeeding period after her latest approved maternity leave that has ended: from her
 * return (the day after the leave ends) to 15 months less a day later (art. 172). Null when no
 * such leave has ended, or when `today` is past the period.
 * ASSUMPTION: months are calendar months, like the trial; from 30 November, the period ends on
 * the last day of February.
 */
export function breastfeedingPeriod(
  requests: Pick<LeaveRequest, "type" | "status" | "to">[],
  today: string,
): { from: string; until: string } | null {
  const ended = requests
    .filter((r) => r.type === "Maternity" && r.status === "approved" && r.to < today)
    .sort((a, b) => b.to.localeCompare(a.to))[0];
  if (!ended) return null;
  const from = addDays(ended.to, 1);
  const until = lastDayAfterMonths(from, BREASTFEEDING_MONTHS);
  return today <= until ? { from, until } : null;
}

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
  // Art. 184 and art. 109 point 15 give their lengths in months: calendar time
  "Child care": "calendar",
  "Spouse care": "calendar",
  // Art. 186: "quinze jours ouvrables"
  "Training or event": "working",
  // Art. 180 al. 2: "trente jours calendaires"
  "Under-18 leave": "calendar",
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
  // Unpaid leave never comes off the annual allowance; see the unpaid-leave constants below
  "Child care": false,
  "Spouse care": false,
  "Training or event": false,
  "Under-18 leave": false,
};

/**
 * Unpaid leave (congé sans solde) and unpaid authorised absences. None comes off the annual
 * allowance; payroll takes the days off the salary (see unpaidLeaveDeduction in payroll.ts) and the
 * request rules are in unpaid-leave.ts.
 *
 * Art. 184: any employee can take six months of unpaid leave, renewable once, to look after their
 * child. The employer grants it provided the request was made at least one month before it starts.
 * If the child is seriously ill, the leave can be one year, renewable once, and the one-month notice
 * doesn't apply.
 */
export const CHILD_CARE_MONTHS = 6;
export const CHILD_CARE_SERIOUS_ILLNESS_MONTHS = 12;
/** "Renewable once": the first period and one renewal, back to back */
export const CHILD_CARE_MAX_PERIODS = 2;
export const CHILD_CARE_NOTICE_MONTHS = 1;

/** Art. 109 point 15: the contract is suspended while the employee assists their sick spouse, up to three months renewable once. */
export const SPOUSE_CARE_MONTHS = 3;
export const SPOUSE_CARE_MAX_MONTHS = 2 * SPOUSE_CARE_MONTHS;

/**
 * Art. 186: unpaid authorised absences, up to fifteen working days ("jours ouvrables") a year, not
 * deducted from paid leave, to (1) attend an official training course or cultural or sports
 * education, (2) represent a recognised public-interest association or take part in its
 * activities, (3) represent Burkina Faso in an international sports or cultural competition. They
 * are granted at the request of the competent ministry or an authorised body. "Les suspensions de
 * contrat résultant du congé payé et de l'application des points 1 à 3 ci-dessus cités, ne peuvent
 * excéder trois fois dans la même année civile."
 */
export const TRAINING_EVENT_DAYS = 15;
export const PAID_LEAVE_SUSPENSIONS_PER_YEAR = 3;

/**
 * Art. 180 al. 2: workers under eighteen are entitled, if they ask, to thirty calendar days of
 * unpaid leave a year, whatever their length of service, on top of their paid leave.
 */
export const UNDER_18_AGE_LIMIT = 18;
export const UNDER_18_UNPAID_DAYS = 30;

/** The unpaid leave types, which payroll takes off the salary. */
export const UNPAID_TYPES: readonly LeaveType[] = ["Child care", "Spouse care", "Training or event", "Under-18 leave"];

/**
 * Art. 109: the contract is suspended during art. 184 leave (point 6) and while assisting a sick
 * spouse (point 15). Its last paragraphs leave the periods under points 6 and 15, among others, out
 * of the service counted for seniority and out of the service that earns paid leave.
 */
export const SUSPENDING_TYPES: readonly LeaveType[] = ["Child care", "Spouse care"];

/**
 * Calendar days from `from` to `to` (inclusive) covered by approved Child care or Spouse care
 * leave. A day covered by two requests counts once.
 * ASSUMPTION (to confirm with a labour lawyer): the suspension runs every calendar day of the
 * request, public holidays included, since it is a period of the contract and not days of leave.
 */
export function suspendedDays(requests: Pick<LeaveRequest, "type" | "status" | "from" | "to">[], from: string, to: string): number {
  if (!from || !to || to < from) return 0;
  const days = new Set<string>();
  for (const r of requests) {
    if (r.status !== "approved" || !SUSPENDING_TYPES.includes(r.type) || !r.from || r.to < r.from) continue;
    const a = r.from > from ? r.from : from;
    const b = r.to < to ? r.to : to;
    if (a <= b) for (const d of rangeKeys(a, b)) days.add(d);
  }
  return days.size;
}

/**
 * Whole years of service on `today` for seniority: years since the real start date, with `today`
 * moved back by the days of approved Child care and Spouse care leave before it, which don't count
 * as service (art. 109). Moving the end rather than the start keeps the anniversary on the real
 * start date, so a suspension across 29 February can't cost a completed year. The real start date
 * stays on file and is what "years at the company" shows.
 */
export function serviceYears(startDate: string, requests: Pick<LeaveRequest, "type" | "status" | "from" | "to">[], today: string): number {
  if (!startDate) return 0;
  return yearsOfService(startDate, addDays(today, -suspendedDays(requests, startDate, addDays(today, -1))));
}

/**
 * The seniority bonus for `years` of service: the larger of the legal step reached (art. 181) and
 * the company step reached (`extra`, from the leave policy). Company steps don't add to the legal
 * ones: 21 years with a company step of +1 after 10 years is still +2.
 */
export function seniorityBonusDays(years: number, extra: readonly SeniorityStep[] = []): number {
  return Math.max(0, ...[...SENIORITY_STEPS, ...extra].filter((s) => years >= s.years).map((s) => s.days));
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
 * by full months of service in the year they were hired, less the art. 109 reduction for unpaid
 * leave, plus the seniority bonus and the young-mother bonus. Neither bonus is pro-rated in the
 * hiring year.
 * Both bonuses are "jours ouvrables" (working days) in the Code, while annual leave is counted in
 * calendar days; like seniority, the young-mother days are simply added to the calendar-day
 * allowance. That simplification is to be confirmed with an accountant.
 *
 * `requests` are the employee's own. Approved Child care and Spouse care leave (art. 109 points 6
 * and 15) doesn't earn paid leave and doesn't count for seniority:
 * - ASSUMPTION (to confirm with an accountant): the allowance loses yearlyDays ÷ 12 for every 30
 *   calendar days of such leave in the leave year (booked ahead included), pro rata and rounded to
 *   the nearest half day like the hiring-year pro-rating; never below 0. 60 days off with 30 days a
 *   year takes off 5.
 * - The seniority bonus reads serviceYears, which leaves those days out.
 *
 * `yearlyDays` is the leave policy's yearly allowance for the leave year (the version in force on
 * 1 January), `seniorityExtra` the company seniority steps in force on `today` (see policies.ts).
 */
export function annualEntitlement(
  yearlyDays: number,
  startDate: string | undefined,
  today: string,
  mother?: YoungMotherFacts,
  requests: Pick<LeaveRequest, "type" | "status" | "from" | "to">[] = [],
  seniorityExtra: readonly SeniorityStep[] = [],
) {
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
  const off = suspendedDays(requests, `${year}-01-01`, `${year}-12-31`);
  const unpaidLeave = Math.min(base, unpaidLeaveReduction(yearlyDays, off));
  base -= unpaidLeave;
  const seniority = startDate ? seniorityBonusDays(serviceYears(startDate, requests, today), seniorityExtra) : 0;
  const youngMother = notYetHired ? 0 : youngMotherBonusDays(mother, today);
  return { base, seniority, youngMother, unpaidLeave, total: base + seniority + youngMother };
}

/** What `daysOff` calendar days of art. 109 suspension take off a yearly allowance of `yearlyDays` (see annualEntitlement). */
export function unpaidLeaveReduction(yearlyDays: number, daysOff: number): number {
  return Math.round(((yearlyDays / 12) * (Math.max(0, daysOff) / 30)) * 2) / 2;
}

/**
 * Trial period (engagement à l'essai). It must be in writing, as its own contract or a clause of
 * the employment contract; without that the contract is permanent (art. 48). Its maximum length
 * depends on the worker's category (art. 49):
 */
/** "huit jours pour le travailleur dont le salaire est fixé à l'heure ou à la journée" */
export const TRIAL_DAYS_HOURLY = 8;
/** "un mois pour le travailleur autre que le cadre, l'agent de maîtrise, le technicien et assimilés" */
export const TRIAL_MONTHS_STAFF = 1;
/** "trois mois pour le cadre, l'agent de maîtrise, le technicien et assimilés" */
export const TRIAL_MONTHS_SUPERVISOR = 3;

/**
 * The trial can be renewed only once, for the same length (art. 49). Either party can end it at
 * any time without notice or severance, unless agreed otherwise (art. 52). Working on past its
 * end without a written renewal makes the contract permanent from the start of the trial (art. 51).
 */
export const TRIAL_MAX_RENEWALS = 1;

const TRIAL_LENGTH: Record<TrialCategory, { days: number } | { months: number }> = {
  hourly: { days: TRIAL_DAYS_HOURLY },
  staff: { months: TRIAL_MONTHS_STAFF },
  supervisor: { months: TRIAL_MONTHS_SUPERVISOR },
};

/**
 * Last day of `periods` back-to-back trial lengths from `start`: start + length − 1 day. Months
 * are calendar months; when the target month has no such day (a 1-month trial from 31 January),
 * the trial ends on that month's last day.
 */
export function trialLastDay(start: string, category: TrialCategory, periods = 1): string {
  const length = TRIAL_LENGTH[category];
  if ("days" in length) return addDays(start, length.days * periods - 1);
  return lastDayAfterMonths(start, length.months * periods);
}

/**
 * Last day of a period of `months` calendar months from `start`: start + months − 1 day. When the
 * target month has no such day (one month from 31 January), the period ends on that month's last
 * day.
 */
export function lastDayAfterMonths(start: string, months: number): string {
  const same = addMonths(start, months);
  // addMonths clamps to the month's last day when the day doesn't exist there
  const clamped = Number(start.slice(8, 10)) > daysInMonth(`${same.slice(0, 7)}-01`);
  return clamped ? same : addDays(same, -1);
}

/** Calendar days in the initial trial (before any renewal), from `start`. */
export function trialLengthDays(start: string, category: TrialCategory): number {
  return diffDays(start, trialLastDay(start, category)) + 1;
}

/**
 * The latest day the trial may end: the initial length (art. 49), doubled by the one written
 * renewal (art. 49), plus any extension the parties agreed for a suspension (art. 50). The
 * extension equals the suspension in calendar days, which may not exceed the trial's length, so
 * it is capped at trialLengthDays.
 */
export function latestTrialEnd(start: string, category: TrialCategory, opts: { renewed?: boolean; extensionDays?: number } = {}): string {
  const end = trialLastDay(start, category, opts.renewed ? 1 + TRIAL_MAX_RENEWALS : 1);
  const extension = Math.min(Math.max(0, Math.floor(opts.extensionDays ?? 0)), trialLengthDays(start, category));
  return addDays(end, extension);
}

/**
 * Fixed-term contracts (contrat de travail à durée déterminée, CDD), art. 56–71.
 * A CDD has an end fixed in advance by both parties; a contract for a specific job whose length
 * can't be known precisely, or one that ends with a future event of unknown date, is fixed-term
 * too (art. 56). Seasonal contracts end with the season (art. 57–58).
 *
 * Art. 59: "Le contrat de travail à durée déterminée ne peut être conclu avec le même travailleur
 * plus de trois fois ou renouvelé plus de deux fois. Le renouvellement du contrat de travail à durée
 * déterminée ou la prolongation de sa durée équivaut à la conclusion d'un nouveau contrat. La
 * poursuite des services au-delà des cas prévus à l'alinéa 1 constitue de plein droit l'exécution
 * d'un contrat de travail à durée indéterminée."
 */
export const CDD_MAX_CONTRACTS = 3;
export const CDD_MAX_RENEWALS = 2;
/** "Sauf lorsque son terme est imprécis, [le CDD] ne peut être conclu pour une durée supérieure à deux ans." (art. 61) */
export const CDD_MAX_MONTHS = 24;

/** The art. 60 cases, with the short label used on pills and the longer one in the select. */
export const EXEMPTIONS: { value: FixedTermExemption; short: string; label: string }[] = [
  { value: "one-day", short: "One day", label: "Job of one day or less, paid by the hour or day" },
  { value: "activity-peak", short: "Activity peak", label: "Extra staff for a temporary rise in activity" },
  { value: "replacement", short: "Replacement", label: "Replacing a worker whose contract is suspended" },
  { value: "seasonal", short: "Seasonal", label: "Seasonal work" },
  { value: "sector", short: "Sector", label: "Sector where permanent contracts aren't usual" },
];

export const exemptionLabel = (v: FixedTermExemption) => EXEMPTIONS.find((x) => x.value === v)?.short ?? v;

export type FixedTermCount = { contracts: number; renewals: number; overLimit: boolean };

/**
 * Where an employee stands against the art. 59 limits.
 * ASSUMPTION (to confirm with a labour lawyer): entries recorded under an art. 60 exemption are
 * left out entirely. Among the others, a renewal (or extension) counts as a renewal and also as a
 * contract, since art. 59 al. 2 treats it as the conclusion of a new contract. So at most 3
 * counted entries in all, of which at most 2 renewals.
 */
export function fixedTermCount(entries: Pick<FixedTermContract, "kind" | "exemption">[] | undefined): FixedTermCount {
  const counted = (entries ?? []).filter((x) => !x.exemption);
  const contracts = counted.length;
  const renewals = counted.filter((x) => x.kind === "renewal").length;
  return { contracts, renewals, overLimit: contracts > CDD_MAX_CONTRACTS || renewals > CDD_MAX_RENEWALS };
}

/**
 * Whether one more counted entry would pass the art. 59 limits: a new contract (3 already
 * counted) or a renewal (3 contracts, or 2 renewals, already counted).
 */
export function fixedTermAtLimit(entries: Pick<FixedTermContract, "kind" | "exemption">[] | undefined): boolean {
  const list = entries ?? [];
  return fixedTermCount([...list, { kind: "contract" }]).overLimit || fixedTermCount([...list, { kind: "renewal" }]).overLimit;
}

/**
 * The latest `to` allowed for an entry starting on `from` (art. 61).
 * ASSUMPTION (to confirm with a labour lawyer): the two years apply to each contract, renewal or
 * extension on its own, counted as 24 calendar months less a day (from 1 March 2026: 29 February
 * 2028). An entry whose end isn't fixed in advance has no limit.
 */
export function fixedTermLastDay(from: string): string {
  return lastDayAfterMonths(from, CDD_MAX_MONTHS);
}

/** "At most 2 years (art. 61)" when the entry runs past fixedTermLastDay; null otherwise. */
export function fixedTermLengthProblem(e: Pick<FixedTermContract, "from" | "to">): string | null {
  return e.from && e.to && e.to > fixedTermLastDay(e.from) ? "At most 2 years (art. 61)" : null;
}

/**
 * The latest run of fixed-term entries without a break: the entries, oldest first, that each
 * start at most one day after the previous one ends.
 * ASSUMPTION: a single day off between two contracts (ends on the 31st, the next starts on the
 * 2nd) doesn't break the run; two or more days do. An entry with no fixed end runs until `today`.
 * This is shown as information only: the Code limits each contract to two years (art. 61), not
 * the run.
 */
export function currentRun<T extends Pick<FixedTermContract, "from" | "to">>(entries: T[] | undefined, today: string): T[] {
  const sorted = [...(entries ?? [])].sort((a, b) => a.from.localeCompare(b.from));
  if (!sorted.length) return [];
  let start = sorted.length - 1;
  while (start > 0) {
    const prev = sorted[start - 1];
    const prevEnd = prev.to ?? (today > prev.from ? today : prev.from);
    // diffDays 1: back to back; 2: one day off
    if (diffDays(prevEnd, sorted[start].from) > 2) break;
    start--;
  }
  return sorted.slice(start);
}

/**
 * Calendar months from `from` to `to`, both included, to one decimal: whole months, then the
 * days left over as a share of 30. 1 March to 31 May is 3; 17 November to 31 December the next
 * year is 13.5.
 */
export function monthsSpan(from: string, to: string): number {
  if (to < from) return 0;
  let months = 0;
  while (lastDayAfterMonths(from, months + 1) <= to) months++;
  const rest = months ? diffDays(lastDayAfterMonths(from, months), to) : diffDays(from, to) + 1;
  return Math.round((months + rest / 30) * 10) / 10;
}

/** Months covered by the current run (see currentRun), up to its last day or `today` if open. */
export function runMonths(entries: Pick<FixedTermContract, "from" | "to">[] | undefined, today: string): number {
  const run = currentRun(entries, today);
  if (!run.length) return 0;
  const last = run[run.length - 1];
  return monthsSpan(run[0].from, last.to ?? (today > last.from ? today : last.from));
}

/** The CDD, its renewal or extension must be in writing; without it the contract is permanent (art. 62). */
export const UNSIGNED_WARNING = "Not signed: counts as permanent (art. 62)";

/**
 * Non-nationals: a CDD needs the labour inspectorate's visa before work starts (art. 63–65); it
 * is treated as granted with no answer within 15 days, and without it the contract is void. A
 * permanent contract (CDI) needs it too, renewed every two years (art. 73).
 */
export const VISA_SILENCE_DAYS = 15;
export const CDI_VISA_YEARS = 2;

/** The day a CDI's work visa is due for renewal: two years after it was obtained (art. 73). */
export function visaRenewalDue(workVisaOn: string): string {
  return addMonths(workVisaOn, CDI_VISA_YEARS * 12);
}

/**
 * The first day of a new fixed-term contract for someone back on a CDD after another contract
 * type: today, unless their latest fixed-term entry is still running then (its next day).
 */
export function nextFixedTermFrom(entries: Pick<FixedTermContract, "from" | "to">[], today: string): string {
  const last = entries[entries.length - 1];
  if (!last) return today;
  const after = addDays(last.to ?? last.from, 1);
  return after > today ? after : today;
}

/**
 * Sick pay (art. 109 point 3, art. 113). An absence for a non-work illness or accident certified
 * by a doctor suspends the contract for up to a year; during it the employer pays the salary for
 * a time that depends on seniority in the company. A "month" here is 30 calendar days, like the
 * payroll's day rate (ASSUMPTION, to confirm with an accountant).
 */
export const SICK_PAY_DAYS_PER_MONTH = 30;

export type SickPayTier = {
  /** 1 to 5, in the order of art. 113 */
  tier: number;
  /** Completed years of service covered, inclusive; `maxYears` null for the last tier */
  minYears: number;
  maxYears: number | null;
  /** Months on full salary, then months on half salary */
  fullMonths: number;
  halfMonths: number;
};

/**
 * Art. 113: "moins d'un an": 1 month full, 1 half; "de un à cinq ans": 1 full, 3 half; "de six à
 * dix ans": 3 full, 3 half; "de onze à quinze ans": 4 full, 4 half; "plus de quinze ans": 5 full,
 * 5 half. Read in completed years: 0, 1–5, 6–10, 11–15, 16 and more.
 */
export const SICK_PAY_TIERS: readonly SickPayTier[] = [
  { tier: 1, minYears: 0, maxYears: 0, fullMonths: 1, halfMonths: 1 },
  { tier: 2, minYears: 1, maxYears: 5, fullMonths: 1, halfMonths: 3 },
  { tier: 3, minYears: 6, maxYears: 10, fullMonths: 3, halfMonths: 3 },
  { tier: 4, minYears: 11, maxYears: 15, fullMonths: 4, halfMonths: 4 },
  { tier: 5, minYears: 16, maxYears: null, fullMonths: 5, halfMonths: 5 },
];

/**
 * The art. 113 tier for someone on the first day of a sick absence, by completed years of service
 * (see serviceYears: approved Child care and Spouse care leave before that day doesn't count,
 * art. 109). ASSUMPTION (to confirm with an accountant): with no start date on file, the first
 * tier ("less than a year"), the least generous reading. `tiers` are the leave policy's bands in
 * force on `firstDay` (see policies.ts), the legal ones by default.
 */
export function sickPayTier(
  startDate: string | undefined,
  firstDay: string,
  requests: Pick<LeaveRequest, "type" | "status" | "from" | "to">[] = [],
  tiers: readonly SickPayTier[] = SICK_PAY_TIERS,
): SickPayTier {
  const years = startDate ? serviceYears(startDate, requests, firstDay) : 0;
  return [...tiers].reverse().find((t) => years >= t.minYears) ?? tiers[0];
}

/** Calendar days on full pay, and on half pay after them, for a tier. */
export function sickPayQuota(t: SickPayTier): { full: number; half: number } {
  return { full: t.fullMonths * SICK_PAY_DAYS_PER_MONTH, half: t.halfMonths * SICK_PAY_DAYS_PER_MONTH };
}

/** "1–5 years of service: 1 month full pay + 3 months half pay" */
export function sickPayTierLabel(t: SickPayTier): string {
  const years = t.maxYears === null ? `More than ${t.minYears - 1} years` : t.maxYears === 0 ? "Less than 1 year" : `${t.minYears}–${t.maxYears} years`;
  const months = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;
  return `${years} of service: ${months(t.fullMonths)} full pay + ${months(t.halfMonths)} half pay`;
}
