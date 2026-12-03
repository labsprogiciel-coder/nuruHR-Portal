import { addDays, addMonths, daysInMonth, isWeekend, rangeKeys } from "./dates";
import {
  CHILD_CARE_MAX_PERIODS,
  CHILD_CARE_MONTHS,
  CHILD_CARE_NOTICE_MONTHS,
  CHILD_CARE_SERIOUS_ILLNESS_MONTHS,
  lastDayAfterMonths,
  PAID_LEAVE_SUSPENSIONS_PER_YEAR,
  SPOUSE_CARE_MAX_MONTHS,
  SPOUSE_CARE_MONTHS,
  TRAINING_EVENT_DAYS,
  UNDER_18_AGE_LIMIT,
  UNDER_18_UNPAID_DAYS,
  SUSPENDING_TYPES,
  UNPAID_TYPES,
  yearsOfService,
} from "./labour-code";
import { countedDays, plural } from "./leave";
import { PAYROLL_RULES } from "./payroll";
import type { Holiday, LeaveRequest, LeaveType } from "./types";

/**
 * Rules for the unpaid leave types: Child care (art. 184), Spouse care (art. 109 point 15),
 * Training or event (art. 186) and Under-18 leave (art. 180 al. 2). The constants and the quotes
 * from the Code are in labour-code.ts.
 *
 * Blocking problems come back as `error`, information the employer may act on as `warning`. Only
 * approved and pending requests count; a declined or cancelled one never held any days.
 */

/** The request being made or edited. `submittedAt` is set once it has been sent. */
export type UnpaidDraft = Pick<LeaveRequest, "type" | "from" | "to"> & Partial<Pick<LeaveRequest, "seriousIllness" | "submittedAt">>;

/** The person's other requests, without the one being edited. */
export type OtherRequest = Pick<LeaveRequest, "type" | "status" | "from" | "to"> & Partial<Pick<LeaveRequest, "id">>;

export type UnpaidCheck = { error: string | null; warning: string | null };

const OK: UnpaidCheck = { error: null, warning: null };

/** Whether a type is unpaid leave, which payroll takes off the salary. */
export const isUnpaid = (type: LeaveType) => UNPAID_TYPES.includes(type);

const live = (r: OtherRequest) => r.status === "approved" || r.status === "pending";

/** One line on what the Code says about an unpaid type, shown under the type; null for the others. */
export function unpaidLeaveHint(type: LeaveType): string | null {
  const unpaid = "Unpaid · not taken from annual leave";
  switch (type) {
    case "Child care":
      return `${unpaid} · up to ${CHILD_CARE_MONTHS} months, renewable once; a year if the child is seriously ill. Ask a month ahead. Doesn’t count toward seniority or paid leave (art. 184, 109).`;
    case "Spouse care":
      return `${unpaid} · to assist a sick spouse, up to ${SPOUSE_CARE_MONTHS} months, renewable once. Doesn’t count toward seniority or paid leave (art. 109).`;
    case "Training or event":
      return `${unpaid} · up to ${TRAINING_EVENT_DAYS} working days a year for official training, a public-interest association or representing Burkina Faso, at the request of the ministry or body concerned (art. 186).`;
    case "Under-18 leave":
      return `${unpaid} · ${UNDER_18_UNPAID_DAYS} calendar days a year for workers under ${UNDER_18_AGE_LIMIT}, on top of paid leave (art. 180).`;
    default:
      return null;
  }
}

/** The last day one Child care request starting on `from` may run to: 6 months less a day, or 12 for a seriously ill child (art. 184). */
export function childCareLastDay(from: string, seriousIllness = false): string {
  return lastDayAfterMonths(from, seriousIllness ? CHILD_CARE_SERIOUS_ILLNESS_MONTHS : CHILD_CARE_MONTHS);
}

/** The last day one Spouse care request starting on `from` may run to: 3 months less a day (art. 109 point 15). */
export function spouseCareLastDay(from: string): string {
  return lastDayAfterMonths(from, SPOUSE_CARE_MONTHS);
}

/**
 * The requests of the draft's type that run back to back with it, the draft included, oldest
 * first: each starts on or before the day after the previous one ends. A renewal is a new request
 * that starts the day after the previous period ends.
 */
export function careRun(draft: Pick<UnpaidDraft, "type" | "from" | "to">, others: OtherRequest[]): { from: string; to: string }[] {
  const same = others.filter((r) => r.type === draft.type && live(r) && r.from && r.to >= r.from);
  const run = [{ from: draft.from, to: draft.to }];
  // Walk back from the draft, then forward, so a draft slotted between two periods joins both
  const before = () => same.find((r) => r.to < run[0].from && addDays(r.to, 1) >= run[0].from);
  const after = () => same.find((r) => r.from > run[run.length - 1].to && r.from <= addDays(run[run.length - 1].to, 1));
  for (let r = before(); r; r = before()) run.unshift({ from: r.from, to: r.to });
  for (let r = after(); r; r = after()) run.push({ from: r.from, to: r.to });
  return run;
}

/** The day a request was made: when it was sent, or `today` for a new one. */
const filedOn = (draft: UnpaidDraft, today: string) => draft.submittedAt?.slice(0, 10) || today;

/**
 * Art. 184. Blocking: a request longer than 6 months (12 for a seriously ill child), or a third
 * period in a row (renewable once). Warning: asked less than a month before it starts, unless the
 * child is seriously ill, so the employer isn't bound to grant it.
 * ASSUMPTIONS (to confirm with a labour lawyer): a month is a calendar month (asked on 15 March
 * for 15 April is in time); "renewable once" means at most two back-to-back periods, the renewal
 * starting the day after the first ends, and each period may be the long one if the child is
 * seriously ill. `notice` false leaves the notice out, for leave HR records once it is agreed: the
 * employee may have asked on paper long before, and the employer has accepted it anyway.
 */
export function childCareCheck(
  draft: UnpaidDraft,
  others: OtherRequest[],
  today: string,
  format: (key: string) => string = (k) => k,
  notice = true,
): UnpaidCheck {
  const serious = !!draft.seriousIllness;
  const last = childCareLastDay(draft.from, serious);
  if (draft.to > last) {
    return { error: `At most ${serious ? "1 year" : `${CHILD_CARE_MONTHS} months`} per request: end by ${format(last)} (art. 184).`, warning: null };
  }
  if (careRun(draft, others).length > CHILD_CARE_MAX_PERIODS) {
    return { error: "Renewable once: this would be a third period in a row (art. 184).", warning: null };
  }
  const askBy = addMonths(draft.from, -CHILD_CARE_NOTICE_MONTHS);
  const warning =
    notice && !serious && filedOn(draft, today) > askBy
      ? `Asked less than a month before it starts (by ${format(askBy)}): the employer may refuse (art. 184).`
      : null;
  return { error: null, warning };
}

/**
 * Art. 109 point 15: at most 3 months per request, and 6 months in all for a request and its
 * renewal back to back.
 * ASSUMPTION (to confirm with a labour lawyer): back-to-back requests are one absence, renewed;
 * its whole length is checked against the 6 months, however many requests it is split into.
 */
export function spouseCareCheck(draft: UnpaidDraft, others: OtherRequest[], format: (key: string) => string = (k) => k): UnpaidCheck {
  const last = spouseCareLastDay(draft.from);
  if (draft.to > last) return { error: `At most ${SPOUSE_CARE_MONTHS} months per request: end by ${format(last)} (art. 109).`, warning: null };
  const run = careRun(draft, others);
  const runLast = lastDayAfterMonths(run[0].from, SPOUSE_CARE_MAX_MONTHS);
  if (run[run.length - 1].to > runLast) {
    return { error: `Renewable once: ${SPOUSE_CARE_MAX_MONTHS} months in a row at most, to ${format(runLast)} (art. 109).`, warning: null };
  }
  return OK;
}

/** The part of a request from `from` to `to` inside `year`, or null. */
function clip(r: { from: string; to: string }, year: number): { from: string; to: string } | null {
  const from = r.from > `${year}-01-01` ? r.from : `${year}-01-01`;
  const to = r.to < `${year}-12-31` ? r.to : `${year}-12-31`;
  return from <= to ? { from, to } : null;
}

/** Days a request counts for in `year`, as the leave balance counts them (countedDays). */
function daysInYear(r: Pick<LeaveRequest, "type" | "from" | "to">, year: number, holidays: Holiday[]): number {
  const part = clip(r, year);
  return part ? countedDays(r.type, part.from, part.to, holidays).length : 0;
}

const yearsOf = (r: { from: string; to: string }) => {
  const out: number[] = [];
  for (let y = Number(r.from.slice(0, 4)); y <= Number(r.to.slice(0, 4)); y++) out.push(y);
  return out;
};

/** Days of `type` already approved or pending in `year`. */
function usedInYear(others: OtherRequest[], type: LeaveType, year: number, holidays: Holiday[]): number {
  return others.filter((r) => r.type === type && live(r)).reduce((n, r) => n + daysInYear(r, year, holidays), 0);
}

/** The types whose absences count toward art. 186's three suspensions a year: paid leave, and Training or event. */
const SUSPENSION_TYPES: readonly LeaveType[] = ["Annual leave", "Half-day leave", "Training or event"];

/**
 * Separate absences of paid leave (Annual leave and Half-day leave) and Training or event in
 * `year`, the draft included when given.
 * ASSUMPTION (to confirm with a labour lawyer): requests with only weekends and public holidays
 * between them are one absence (leave to Friday, training from Monday), and an absence counts in
 * every year it touches.
 */
export function paidLeaveSuspensions(others: OtherRequest[], year: number, holidays: Holiday[], draft?: Pick<UnpaidDraft, "from" | "to">): number {
  const off = new Set(holidays.map((h) => h.date));
  const list = [
    ...others.filter((r) => SUSPENSION_TYPES.includes(r.type) && live(r) && r.from && r.to >= r.from).map((r) => ({ from: r.from, to: r.to })),
    ...(draft ? [{ from: draft.from, to: draft.to }] : []),
  ].sort((a, b) => a.from.localeCompare(b.from));
  const merged: { from: string; to: string }[] = [];
  for (const r of list) {
    const last = merged[merged.length - 1];
    const joined = last && (r.from <= last.to || rangeKeys(addDays(last.to, 1), addDays(r.from, -1)).every((d) => isWeekend(d) || off.has(d)));
    if (last && joined) {
      if (r.to > last.to) last.to = r.to;
    } else merged.push({ ...r });
  }
  return merged.filter((a) => clip(a, year)).length;
}

/**
 * Art. 186. Blocking: more than 15 working days of Training or event in a calendar year, approved
 * and pending together. Warning: with this request, the year has more than three separate absences
 * of paid leave and Training or event ("ne peuvent excéder trois fois dans la même année civile").
 * ASSUMPTION (to confirm with a labour lawyer): the three-times limit reads as separate absences in
 * the calendar year, paid leave (Annual leave and Half-day leave) included; it is a warning, since
 * the paid leave itself isn't refused for it, and only shown on Training or event requests.
 */
export function trainingCheck(draft: UnpaidDraft, others: OtherRequest[], holidays: Holiday[]): UnpaidCheck {
  for (const year of yearsOf(draft)) {
    const used = usedInYear(others, "Training or event", year, holidays);
    const mine = daysInYear(draft, year, holidays);
    if (used + mine > TRAINING_EVENT_DAYS) {
      const left = Math.max(0, TRAINING_EVENT_DAYS - used);
      return { error: `At most ${TRAINING_EVENT_DAYS} working days a year (art. 186): ${plural(left, "day", "days")} left in ${year}.`, warning: null };
    }
  }
  const over = yearsOf(draft).find((y) => paidLeaveSuspensions(others, y, holidays, draft) > PAID_LEAVE_SUSPENSIONS_PER_YEAR);
  return {
    error: null,
    warning: over
      ? `This makes more than ${PAID_LEAVE_SUSPENSIONS_PER_YEAR} separate absences of paid leave and training or events in ${over}; the Code allows ${PAID_LEAVE_SUSPENSIONS_PER_YEAR} (art. 186).`
      : null,
  };
}

/**
 * Art. 180 al. 2. Blocking: no birth date on file, 18 or over on the first day, or more than 30
 * calendar days in a calendar year across their requests.
 * ASSUMPTION (to confirm with a labour lawyer): the age is read on the first day of the leave, and
 * the 30 days are per calendar year, counted like other calendar-day leave (public holidays left
 * out).
 */
export function under18Check(draft: UnpaidDraft, others: OtherRequest[], birthDate: string | undefined, holidays: Holiday[]): UnpaidCheck {
  if (!birthDate) return { error: "No birth date on file: under-18 leave needs one (art. 180).", warning: null };
  if (yearsOfService(birthDate, draft.from) >= UNDER_18_AGE_LIMIT) {
    return { error: `Only for workers under ${UNDER_18_AGE_LIMIT} on the first day of leave (art. 180).`, warning: null };
  }
  for (const year of yearsOf(draft)) {
    const used = usedInYear(others, "Under-18 leave", year, holidays);
    if (used + daysInYear(draft, year, holidays) > UNDER_18_UNPAID_DAYS) {
      const left = Math.max(0, UNDER_18_UNPAID_DAYS - used);
      return { error: `At most ${UNDER_18_UNPAID_DAYS} calendar days a year (art. 180): ${plural(left, "day", "days")} left in ${year}.`, warning: null };
    }
  }
  return OK;
}

/**
 * The art. 180, 184, 186 and 109 checks for a request of an unpaid type; nothing for the other
 * types, or while the dates are incomplete (the form says so itself). `recorded` is leave HR records
 * once agreed, which skips the art. 184 notice (see childCareCheck).
 */
export function unpaidLeaveCheck(
  draft: UnpaidDraft,
  others: OtherRequest[],
  ctx: { today: string; holidays: Holiday[]; birthDate?: string; format?: (key: string) => string; recorded?: boolean },
): UnpaidCheck {
  if (!isUnpaid(draft.type) || !draft.from || !draft.to || draft.to < draft.from) return OK;
  switch (draft.type) {
    case "Child care":
      return childCareCheck(draft, others, ctx.today, ctx.format, !ctx.recorded);
    case "Spouse care":
      return spouseCareCheck(draft, others, ctx.format);
    case "Training or event":
      return trainingCheck(draft, others, ctx.holidays);
    case "Under-18 leave":
      return under18Check(draft, others, ctx.birthDate, ctx.holidays);
    default:
      return OK;
  }
}

/**
 * Days of approved unpaid leave in a payroll month ("YYYY-MM"), which payroll takes off the salary
 * at a thirtieth each, for the part of the month they were employed, from `startDate` to `lastDay`
 * (see employmentEnd), like sickMonth. Child care and Spouse care suspend the contract (art. 109),
 * so every calendar day counts, public holidays included, as suspendedDays counts them; the other
 * types count their days as the request does (countedDays). A day covered twice counts once.
 * A month whose employed days are all on unpaid leave counts as the full 30, so nothing of the base
 * salary is paid, even in February or in a month with a public holiday.
 * ASSUMPTIONS (to confirm with an accountant): a public holiday inside a suspension isn't paid,
 * while one inside Training or event or Under-18 leave is (it isn't a day of that leave); a month
 * of unpaid leave is a whole month's salary, the payroll month being 30 days.
 */
export function unpaidLeaveMonth(
  requests: Pick<LeaveRequest, "type" | "status" | "from" | "to">[],
  holidays: Holiday[],
  month: string,
  startDate?: string,
  lastDay?: string,
): number {
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(daysInMonth(monthStart)).padStart(2, "0")}`;
  const from = startDate && startDate > monthStart ? startDate : monthStart;
  const to = lastDay && lastDay < monthEnd ? lastDay : monthEnd;
  if (from > to) return 0;
  const days = new Set<string>();
  for (const r of requests) {
    if (r.status !== "approved" || !isUnpaid(r.type) || !r.from || r.to < r.from) continue;
    const a = r.from > from ? r.from : from;
    const b = r.to < to ? r.to : to;
    if (a > b) continue;
    for (const d of SUSPENDING_TYPES.includes(r.type) ? rangeKeys(a, b) : countedDays(r.type, a, b, holidays)) days.add(d);
  }
  const employed = rangeKeys(from, to).length;
  return days.size === employed ? Math.max(employed, PAYROLL_RULES.time.daysPerMonth) : days.size;
}
