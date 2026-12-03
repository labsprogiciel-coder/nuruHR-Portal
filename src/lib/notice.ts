import { addDays, addMonths, diffDays } from "./dates";
import { lastDayAfterMonths } from "./labour-code";
import { currentPayElements, hasLeaveAllowance, payElements } from "./leave-allowance";
import { normalizeSlip, PAYROLL_RULES } from "./payroll";
import type { DepartureNotice, DepartureReason, Employee, LeaveRequest, PayrollRun, TrialCategory } from "./types";

/**
 * Notice and departure under the Labour Code (art. 75–90). Pure rules for the departure dialog,
 * the employee file and the payroll rules dialog. Everything here is an estimate for HR to check:
 * the final settlement (solde de tout compte) is confirmed with an accountant or labour lawyer.
 */
export const NOTICE_RULES = {
  verified: false,
  /** Art. 76: paid by the hour or the day */
  hourlyDays: 8,
  /** Art. 76: workers other than cadre, agent de maîtrise, technicien */
  staffMonths: 1,
  /** Art. 76: cadre, agent de maîtrise, technicien et assimilés */
  supervisorMonths: 3,
  /** Art. 77: working days off per week of notice, on full pay, to look for a job */
  freeDaysPerWeek: 2,
  /** Art. 84: irregular dismissal, months of average pay owed to the worker */
  irregularDismissalMonths: 3,
  /** Art. 84: resignation not in writing, months of average pay owed to the employer */
  irregularResignationMonths: 1,
  /** Art. 85, 88: months averaged for the salaire global mensuel moyen */
  averageMonths: 6,
  /** Art. 87: caps on damages, in months of average pay */
  damagesCapWorker: 6,
  damagesCapEmployer: 24,
  /** Art. 89: claims are time-barred this many years after the end of the working relationship */
  limitationYears: 5,
  /** Art. 90: notify at least this many days before annual leave starts */
  leaveNoticeDays: 15,
  /** Art. 90: the surcharge for a worker paid by the hour, day or week */
  leaveSurchargeHourlyDays: 8,
  /** Art. 90: the surcharge for a worker paid by the month */
  leaveSurchargeMonths: 1,
} as const;

export type Initiator = "employer" | "employee";

/** Who ends the contract: the employer for a dismissal, the worker for a resignation; nobody alone otherwise. */
export function departureInitiator(reason: DepartureReason): Initiator | null {
  if (reason === "Dismissal" || reason === "Serious misconduct") return "employer";
  if (reason === "Resignation") return "employee";
  return null;
}

type Facts = Pick<Employee, "contract" | "trialEnd">;

/**
 * A CDI ended by one party needs a written notification stating the reason (art. 75), even for
 * serious misconduct (art. 79 waives the notice, not the letter). During the trial either party
 * can end it without notice (art. 52), so a departure on or before the trial's last day isn't one.
 */
export function writtenNotificationApplies(e: Facts, reason: DepartureReason, lastDay: string): boolean {
  const inTrial = !!e.trialEnd && !!lastDay && lastDay <= e.trialEnd;
  return e.contract === "CDI" && departureInitiator(reason) !== null && !inTrial;
}

/** Notice is owed on a CDI ended by one party (art. 75), except for serious misconduct (art. 79). */
export function noticeApplies(e: Facts, reason: DepartureReason, lastDay: string): boolean {
  return writtenNotificationApplies(e, reason, lastDay) && reason !== "Serious misconduct";
}

/** A notice length: days, or calendar months */
export type NoticeSpan = { days: number } | { months: number };

export type NoticeLength = NoticeSpan & {
  /** The category isn't set on the file: staff (1 month) is assumed, to verify */
  assumed: boolean;
};

/** Art. 76: 8 days paid by the hour or day, 1 month for staff, 3 months for cadre and supervisors. No category: 1 month, assumed. */
export function noticeLength(category: TrialCategory | undefined): NoticeLength {
  if (category === "hourly") return { days: NOTICE_RULES.hourlyDays, assumed: false };
  if (category === "supervisor") return { months: NOTICE_RULES.supervisorMonths, assumed: false };
  return { months: NOTICE_RULES.staffMonths, assumed: !category };
}

/**
 * The category that sets the notice (art. 76) and the art. 90 surcharge basis: the one stored on
 * the notice when the departure was recorded, so a later edit of the employee's category doesn't
 * change it. Older records, and records made while the file had no category, fall back to the
 * employee's current category (undefined: staff, assumed). No migration: the field is optional.
 */
export function noticeCategory(e: Pick<Employee, "category">, n: Pick<DepartureNotice, "category">): TrialCategory | undefined {
  return n.category ?? e.category;
}

/** "8 days", "1 month", "3 months" */
export function noticeLengthLabel(length: NoticeSpan): string {
  if ("days" in length) return `${length.days} ${length.days === 1 ? "day" : "days"}`;
  return `${length.months} ${length.months === 1 ? "month" : "months"}`;
}

/**
 * Last day of the notice. It runs from the day the notification is handed over (art. 75), which
 * counts as its first day: 8 days end on handover + 7; a month ends the day before the same date
 * the next month (Nov 20 → Dec 19). When the target month has no such day (1 month from Jan 31,
 * Jan 30 or Jan 29 in a common year), it ends on that month's last day, as for the trial (art. 49).
 * ASSUMPTION (to verify): the Code doesn't say whether the handover day counts; we count it.
 */
export function noticeEnd(notifiedOn: string, length: NoticeSpan): string {
  if ("days" in length) return addDays(notifiedOn, length.days - 1);
  return lastDayAfterMonths(notifiedOn, length.months);
}

/**
 * Working days off owed during the notice to look for a job (art. 77): 2 for each full week (7
 * calendar days) of notice served, from the notification to the last day worked or the end of the
 * notice, whichever comes first. An entitlement count, not a schedule.
 * ASSUMPTION (to verify): partial weeks are not counted (a 31-day month gives 8 days, 6 days of
 * notice give none); the Code doesn't say how a part week is rounded.
 */
export function freeDaysOff(from: string, to: string): number {
  const days = diffDays(from, to) + 1;
  if (days <= 0) return 0;
  return Math.floor(days / 7) * NOTICE_RULES.freeDaysPerWeek;
}

/**
 * Calendar days of notice not observed (art. 78): from the day after the last day worked to the
 * end of the notice. A last day before the notification counts the whole notice as not observed.
 */
export function noticeShortfall(notifiedOn: string, lastDay: string, length: NoticeSpan): number {
  const end = noticeEnd(notifiedOn, length);
  const served = lastDay < notifiedOn ? addDays(notifiedOn, -1) : lastDay;
  return Math.max(0, diffDays(served, end));
}

export type AveragePay = {
  /** Salaire global mensuel moyen, FCFA, rounded */
  monthly: number;
  /** Full months with a frozen payslip that were averaged; 0 for the fallback */
  months: number;
  /** No frozen full-month payslip in the window: base salary plus allowances from the file */
  fallback: boolean;
  /** Hired inside the 6-month window, so the average runs since hire (art. 85) */
  sinceHire: boolean;
};

/**
 * The average global monthly pay (art. 85, 88): the average over the last 6 calendar months
 * before the month of `endDate`, or since hire when they have less service (only months with a
 * payslip count, so this follows). Each month counts the same pay elements as the leave allowance
 * (leave-allowance.ts): base, allowances other than transport, overtime and bonus, from the
 * payslips frozen when a month is validated. With none, the current salary plus allowances.
 * ASSUMPTION (to verify): transport is left out as an expense reimbursement; a month worked only
 * in part (the month of hire) is left out so it doesn't pull the average down; the month of
 * departure isn't counted.
 */
export function averageMonthlyPay(
  e: Pick<Employee, "id" | "monthlySalary" | "allowances"> & Partial<Pick<Employee, "startDate">>,
  runs: Record<string, PayrollRun>,
  endDate: string,
): AveragePay {
  const endMonth = endDate.slice(0, 7);
  const firstMonth = addMonths(`${endMonth}-01`, -NOTICE_RULES.averageMonths).slice(0, 7);
  const sinceHire = !!e.startDate && e.startDate.slice(0, 7) > firstMonth;
  const totals: number[] = [];
  for (const [month, run] of Object.entries(runs)) {
    const line = run.lines?.[e.id];
    if (!line || month < firstMonth || month >= endMonth) continue;
    const slip = normalizeSlip(line);
    if (slip.share !== undefined && slip.share < 1) continue;
    totals.push(payElements(slip));
  }
  if (!totals.length) return { monthly: Math.round(currentPayElements(e)), months: 0, fallback: true, sinceHire };
  return { monthly: Math.round(totals.reduce((a, b) => a + b, 0) / totals.length), months: totals.length, fallback: false, sinceHire };
}

/** A day's pay from the monthly average, on a 30-day month like the rest of payroll. */
export const dailyPay = (monthly: number) => monthly / PAYROLL_RULES.time.daysPerMonth;

type Leave = Pick<LeaveRequest, "id" | "type" | "status" | "from" | "to">;

export type LeaveSurcharge = {
  amount: number;
  /** "8 days' pay" for a worker paid by the hour or day, "1 month's pay" otherwise */
  basis: string;
  /** The category isn't set on the file: paid by the month is assumed, to verify */
  assumed: boolean;
  /** Notified less than 15 days before the leave, or during it */
  when: "before" | "during";
  leave: Leave;
};

/**
 * Art. 90: a party ending the contract must notify it at least 15 days before the worker leaves
 * on annual leave, and not during it. Otherwise the notice indemnity grows by 8 days' pay (paid by
 * the hour, day or week) or 1 month's pay (paid by the month). Only approved annual leave counts,
 * and only leave the worker would still have gone on: it must start by `endsOn`, the end of the
 * working relationship (the last day worked or the end of the notice, whichever comes first).
 * ASSUMPTION (to verify): category "hourly" stands for paid by the hour, day or week; everyone
 * else, and a category not set, is paid by the month.
 */
export function leaveSurcharge(
  e: Pick<Employee, "category">,
  leave: Leave[],
  notifiedOn: string,
  endsOn: string,
  averageMonthly: number,
): LeaveSurcharge | null {
  const annual = leave.filter(hasLeaveAllowance).sort((a, b) => a.from.localeCompare(b.from));
  const during = annual.find((r) => r.from <= notifiedOn && notifiedOn <= r.to && r.from <= endsOn);
  const before = annual.find((r) => r.from > notifiedOn && r.from <= endsOn && diffDays(notifiedOn, r.from) < NOTICE_RULES.leaveNoticeDays);
  const hit = during ?? before;
  if (!hit) return null;
  const hourly = e.category === "hourly";
  const amount = hourly ? Math.round(dailyPay(averageMonthly) * NOTICE_RULES.leaveSurchargeHourlyDays) : averageMonthly * NOTICE_RULES.leaveSurchargeMonths;
  return {
    amount,
    basis: hourly ? `${NOTICE_RULES.leaveSurchargeHourlyDays} days' pay` : `${NOTICE_RULES.leaveSurchargeMonths} month's pay`,
    assumed: !e.category,
    when: during ? "during" : "before",
    leave: hit,
  };
}

/**
 * Art. 78: the indemnity for the notice not observed, as an estimate. A notice in months is
 * pro-rated over its real length, so a whole month not observed costs exactly a month of pay
 * whatever the month's length; an 8-day notice costs average pay ÷ 30 a day.
 * ASSUMPTION (to verify): art. 78 owes the pay and benefits of all kinds the worker would have had;
 * we use the art. 85 average (transport and benefits in kind left out) as that pay.
 */
export function noticeIndemnity(averageMonthly: number, notifiedOn: string, length: NoticeSpan, shortfallDays: number): number {
  if (shortfallDays <= 0) return 0;
  if ("days" in length) return Math.round(dailyPay(averageMonthly) * shortfallDays);
  const totalDays = diffDays(notifiedOn, noticeEnd(notifiedOn, length)) + 1;
  return Math.round((averageMonthly * length.months * Math.min(shortfallDays, totalDays)) / totalDays);
}

export type Irregularity = {
  /** Who pays the sum */
  owedBy: Initiator;
  /** Months of average pay (art. 84) */
  months: number;
  amount: number;
  /** What the notification lacks */
  missing: ("writing" | "reason")[];
};

/**
 * Art. 83, 84: an ending is irregular when it isn't notified in writing or the letter doesn't
 * state the reason (art. 75). A legitimate but irregular dismissal owes the worker 3 months of
 * average pay; a resignation not notified in writing owes the employer 1 month. Serious misconduct
 * is a dismissal too: it still needs the written, reasoned letter. The Code sets no sum for a
 * written resignation without its reason, so none is returned for it.
 */
export function irregularity(input: { initiator: Initiator; inWriting: boolean; reasonStated: boolean; averageMonthly: number }): Irregularity | null {
  const { initiator, inWriting, reasonStated, averageMonthly } = input;
  if (initiator === "employer") {
    const missing = [!inWriting ? "writing" : null, !reasonStated ? "reason" : null].filter((m): m is "writing" | "reason" => !!m);
    if (!missing.length) return null;
    const months = NOTICE_RULES.irregularDismissalMonths;
    return { owedBy: "employer", months, amount: months * averageMonthly, missing };
  }
  if (inWriting) return null;
  const months = NOTICE_RULES.irregularResignationMonths;
  return { owedBy: "employee", months, amount: months * averageMonthly, missing: ["writing"] };
}

/** Art. 81: severance per the collective agreement on a dismissal; not due for serious misconduct. No amount is worked out. */
export function severanceNote(reason: DepartureReason): string | null {
  if (reason === "Dismissal") return "Severance pay (indemnité de licenciement) due, at the rate of your collective agreement or, failing that, the regulations (art. 81).";
  if (reason === "Serious misconduct") return "No severance pay for serious misconduct (art. 81), subject to the court's assessment (art. 79).";
  return null;
}

/** Art. 87: caps on the damages a court can award for an abusive ending. Information only, on a dismissal. */
export function damagesCaps(reason: DepartureReason, averageMonthly: number): { worker: number; employer: number } | null {
  if (reason !== "Dismissal") return null;
  return { worker: NOTICE_RULES.damagesCapWorker * averageMonthly, employer: NOTICE_RULES.damagesCapEmployer * averageMonthly };
}

/** Art. 89: claims for severance, end-of-contract and irregularity indemnities, and damages, are time-barred 5 years after the last day. */
export function limitationDate(departureDate: string): string {
  return addMonths(departureDate, 12 * NOTICE_RULES.limitationYears);
}

export type NoticeSummary = {
  initiator: Initiator;
  pay: AveragePay;
  /** Null for serious misconduct: no notice (art. 79) */
  notice: {
    length: NoticeLength;
    end: string;
    /** Working days off owed to look for a job (art. 77) */
    freeDays: number;
    /** Calendar days not observed (art. 78) */
    shortfallDays: number;
    /** Art. 78: owed by the initiator for the days not observed; null when nothing is owed */
    indemnity: { owedBy: Initiator; amount: number } | null;
    /** A dismissed worker left early for a new job: they owe nothing (art. 77); the employer is assumed to owe nothing for the rest, to verify */
    leftEarlyForNewJob: boolean;
  } | null;
  surcharge: (LeaveSurcharge & { owedBy: Initiator }) | null;
  irregularity: Irregularity | null;
  /** A resignation in writing that doesn't state its reason: art. 75 asks for it, no sum is set */
  resignationReasonMissing: boolean;
  severance: string | null;
  damagesCaps: { worker: number; employer: number } | null;
};

/**
 * Everything the departure dialog and the employee file show about a CDI ended by one party, or
 * null when no written notification is required (art. 75).
 */
export function noticeSummary(input: {
  employee: Pick<Employee, "id" | "contract" | "trialEnd" | "category" | "monthlySalary" | "allowances"> & Partial<Pick<Employee, "startDate">>;
  reason: DepartureReason;
  lastDay: string;
  notice: DepartureNotice;
  runs: Record<string, PayrollRun>;
  leave: Leave[];
}): NoticeSummary | null {
  const { employee: e, reason, lastDay, notice: n, runs, leave } = input;
  const initiator = departureInitiator(reason);
  if (!initiator || !writtenNotificationApplies(e, reason, lastDay)) return null;
  const pay = averageMonthlyPay(e, runs, lastDay);
  let notice: NoticeSummary["notice"] = null;
  let surcharge: NoticeSummary["surcharge"] = null;
  if (noticeApplies(e, reason, lastDay)) {
    const category = noticeCategory(e, n);
    const length = noticeLength(category);
    const end = noticeEnd(n.notifiedOn, length);
    const shortfallDays = noticeShortfall(n.notifiedOn, lastDay, length);
    const leftEarly = initiator === "employer" && !!n.leftEarlyForNewJob;
    const servedTo = lastDay < end ? lastDay : end;
    notice = {
      length,
      end,
      freeDays: freeDaysOff(n.notifiedOn, servedTo),
      shortfallDays,
      indemnity: shortfallDays > 0 && !leftEarly ? { owedBy: initiator, amount: noticeIndemnity(pay.monthly, n.notifiedOn, length, shortfallDays) } : null,
      leftEarlyForNewJob: leftEarly && shortfallDays > 0,
    };
    const s = leaveSurcharge({ category }, leave, n.notifiedOn, servedTo, pay.monthly);
    surcharge = s ? { ...s, owedBy: initiator } : null;
  }
  return {
    initiator,
    pay,
    notice,
    surcharge,
    irregularity: irregularity({ initiator, inWriting: n.inWriting, reasonStated: n.reasonStated, averageMonthly: pay.monthly }),
    resignationReasonMissing: initiator === "employee" && n.inWriting && !n.reasonStated,
    severance: severanceNote(reason),
    damagesCaps: damagesCaps(reason, pay.monthly),
  };
}

/** "the employer" / "the worker" */
export const partyLabel = (p: Initiator) => (p === "employer" ? "the employer" : "the worker");
/** The other party: who receives what `p` owes */
export const otherParty = (p: Initiator): Initiator => (p === "employer" ? "employee" : "employer");
