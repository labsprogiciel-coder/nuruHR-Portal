import { daysInMonth, formatLong } from "./dates";
import { annualEntitlement, dependentChildCount, SENIORITY_STEPS, SICK_PAY_TIERS, STATUTORY_ANNUAL_DAYS, type SickPayTier } from "./labour-code";
import { formatMoney } from "./money";
import { computePayslip, latestRunMonth, PAYROLL_RULES, statutoryPayroll } from "./payroll";
import type { TiersOn } from "./sick-pay";
import type {
  Dependent,
  Employee,
  LeaveRequest,
  PayrollPolicy,
  PayrollRun,
  PolicyRules,
  PolicyVersion,
  SeniorityStep,
  TeamRequest,
  Verification,
  VerificationBlock,
} from "./types";

/**
 * Company policies (PRO-262): the leave and payroll rules, versioned. A version is prepared as a
 * draft, sent for approval, and once approved applies from its `effectiveFrom` day. Nothing here
 * rewrites the past: closed payroll months keep their frozen payslips, and a draft that changes
 * payroll can't start in or before the latest validated month.
 *
 * The statutory figures stay in labour-code.ts and payroll.ts (PAYROLL_RULES): STATUTORY_RULES is
 * built from them and is what applies before any version is published.
 *
 * Leave years (OPEN DECISION, see docs/edge-cases.md): a leave year's days a year and carry-over
 * cap come from the version in force on 1 January of that year; seniority steps and sick-pay
 * bands come from the version in force on the day evaluated (today, or the first day of a sick
 * absence). A draft that changes the yearly figures from another day than 1 January only changes
 * them from the next 1 January (see leaveYearWarning).
 */

/** The bounds a policy can be set within, beyond the legal minimums. */
export const POLICY_LIMITS = {
  annualDaysMax: 60,
  carryoverMax: 30,
  seniorityYears: { min: 1, max: 50 },
  seniorityDays: { min: 1, max: 30 },
  /** Months of full or half sick pay a band can give */
  sickMonthsMax: 12,
  monthlyHoursMax: 744,
} as const;

/**
 * The carry-over cap before any policy says otherwise. The Labour Code sets none; ASSUMPTION (to
 * confirm with the product owner): a year's statutory leave.
 */
export const STATUTORY_CARRYOVER_MAX = 30;

export const VERIFICATION_BLOCKS: { block: VerificationBlock; label: string }[] = [
  { block: "cnss", label: "CNSS" },
  { block: "iuts", label: "IUTS" },
  { block: "time", label: "Working time & overtime" },
];

/** The statutory rules: Labour Code minimums and PAYROLL_RULES. A fresh copy each call. */
export function statutoryRules(): PolicyRules {
  return {
    leave: {
      annualDays: STATUTORY_ANNUAL_DAYS,
      carryoverMax: STATUTORY_CARRYOVER_MAX,
      seniorityExtra: [],
      sickPayTiers: SICK_PAY_TIERS.map((t) => ({ ...t })),
    },
    payroll: statutoryPayroll(),
    verification: {
      cnss: { verified: PAYROLL_RULES.cnss.verified },
      iuts: { verified: PAYROLL_RULES.iuts.verified },
      time: { verified: PAYROLL_RULES.time.verified },
    },
  };
}

/** What applies when no version is published. Read-only: copy it (statutoryRules) to edit. */
export const STATUTORY_RULES: Readonly<PolicyRules> = statutoryRules();

/** A deep copy of some rules, through JSON like the store's persistence. */
export const cloneRules = (r: PolicyRules): PolicyRules => JSON.parse(JSON.stringify(r)) as PolicyRules;

// ------------------------------------------------------------------ which version applies

const later = (a: PolicyVersion, b: PolicyVersion) => a.effectiveFrom > b.effectiveFrom || (a.effectiveFrom === b.effectiveFrom && a.version > b.version);

/**
 * The published version in force on `date` (YYYY-MM-DD): the latest `effectiveFrom` on or before
 * it, the higher version number on a tie. Null when none is: the statutory rules apply.
 */
export function versionAt(versions: readonly PolicyVersion[] | undefined, date: string): PolicyVersion | null {
  let best: PolicyVersion | null = null;
  for (const v of versions ?? []) if (v.status === "published" && v.effectiveFrom <= date && (!best || later(v, best))) best = v;
  return best;
}

/** The rules in force on `date`; STATUTORY_RULES when no version is published by then. */
export function rulesAt(versions: readonly PolicyVersion[] | undefined, date: string): PolicyRules {
  return versionAt(versions, date)?.rules ?? STATUTORY_RULES;
}

/** The version number in force on `date`: 0 for the statutory rules. */
export const versionNumberAt = (versions: readonly PolicyVersion[] | undefined, date: string) => versionAt(versions, date)?.version ?? 0;

/** The published version that applies last (it may start in the future), or null. Drafts start from it. */
export function latestPublished(versions: readonly PolicyVersion[] | undefined): PolicyVersion | null {
  let best: PolicyVersion | null = null;
  for (const v of versions ?? []) if (v.status === "published" && (!best || later(v, best))) best = v;
  return best;
}

/** The one open draft: being prepared or waiting for approval. */
export const openDraft = (versions: readonly PolicyVersion[] | undefined) => versions?.find((v) => v.status === "draft" || v.status === "pending");

/** The number the next version takes: one more than any version so far, discarded ones included. */
export const nextVersionNumber = (versions: readonly PolicyVersion[] | undefined) => Math.max(0, ...(versions ?? []).map((v) => v.version)) + 1;

/** "v2"; 0 is the statutory rules; undefined a payroll month validated before versioning. */
export function versionLabel(n: number | undefined): string {
  if (n === undefined) return "rules before versioning";
  return n === 0 ? "statutory rules" : `v${n}`;
}

/** The last day of a payroll month "YYYY-MM": its rules are the ones in force that day. */
export const monthEnd = (month: string) => `${month}-${String(daysInMonth(`${month}-01`)).padStart(2, "0")}`;

/** The payroll rules for a month: in force on its last day. */
export const payrollRulesFor = (versions: readonly PolicyVersion[] | undefined, month: string) => rulesAt(versions, monthEnd(month));

/**
 * The rules a validated or paid month was computed with: its recorded version, or for a month
 * validated before versioning (no rulesVersion), the rules in force on its last day.
 */
export function runRules(versions: readonly PolicyVersion[] | undefined, run: Pick<PayrollRun, "month" | "rulesVersion">): PolicyRules {
  if (run.rulesVersion === undefined) return payrollRulesFor(versions, run.month);
  if (run.rulesVersion === 0) return STATUTORY_RULES;
  return versions?.find((v) => v.version === run.rulesVersion)?.rules ?? payrollRulesFor(versions, run.month);
}

/** The yearly leave figures (days a year, carry-over cap) of the leave year of `date`: the version in force on 1 January. */
export const leaveYearRules = (versions: readonly PolicyVersion[] | undefined, date: string) => rulesAt(versions, `${date.slice(0, 4)}-01-01`).leave;

/** The sick-pay bands in force on each day, for sick-pay.ts (read on an absence's first day). */
export const sickTiersOn =
  (versions: readonly PolicyVersion[] | undefined): TiersOn =>
  (date) =>
    rulesAt(versions, date).leave.sickPayTiers;

/** The carry-over the policy allows in the leave year of `today`. */
export const carryoverCap = (versions: readonly PolicyVersion[] | undefined, today: string) => leaveYearRules(versions, today).carryoverMax;

/**
 * A carry-over as the store saves it: between 0 and the policy's cap. The value already on file
 * stays as it is (set under an earlier, higher cap), so an unrelated edit doesn't rewrite it.
 */
export function boundedCarryover(value: number, onFile: number | undefined, cap: number): number {
  if (value === onFile) return value;
  if (!Number.isFinite(value)) return onFile ?? 0;
  return Math.min(Math.max(0, cap), Math.max(0, value));
}

// ------------------------------------------------------------------ legal minimums

const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const isHalf = (n: number) => Number.isInteger(n * 2);
const isRate = (n: unknown) => isNum(n) && n >= 0 && n <= 1;
const RATE = "A rate is between 0% and 100%.";

/**
 * What's wrong with some rules, by field path ("leave.annualDays", "payroll.iuts.brackets.2.0"…),
 * with the reason in words. Empty when they can be published. The legal minimums are the Labour
 * Code's (art. 113, 180, 181); the payroll checks keep the computation sound.
 */
export function validatePolicy(rules: PolicyRules): Record<string, string> {
  const errors: Record<string, string> = {};
  const add = (path: string, reason: string) => {
    if (!errors[path]) errors[path] = reason;
  };
  const { leave, payroll } = rules;

  // Leave
  if (!isNum(leave.annualDays) || leave.annualDays < STATUTORY_ANNUAL_DAYS) add("leave.annualDays", `The Labour Code sets at least ${STATUTORY_ANNUAL_DAYS} days (art. 180).`);
  else if (leave.annualDays > POLICY_LIMITS.annualDaysMax) add("leave.annualDays", `At most ${POLICY_LIMITS.annualDaysMax} days.`);
  else if (!isHalf(leave.annualDays)) add("leave.annualDays", "Whole or half days only.");
  if (!isNum(leave.carryoverMax) || leave.carryoverMax < 0 || leave.carryoverMax > POLICY_LIMITS.carryoverMax)
    add("leave.carryoverMax", `Between 0 and ${POLICY_LIMITS.carryoverMax} days.`);
  else if (!isHalf(leave.carryoverMax)) add("leave.carryoverMax", "Whole or half days only.");
  const seen = new Set<number>();
  leave.seniorityExtra.forEach((s, i) => {
    const { min, max } = POLICY_LIMITS.seniorityYears;
    if (!isNum(s.years) || !Number.isInteger(s.years) || s.years < min || s.years > max) add(`leave.seniorityExtra.${i}.years`, `Whole years, from ${min} to ${max}.`);
    else if (seen.has(s.years)) add(`leave.seniorityExtra.${i}.years`, `There is already a step at ${s.years} years.`);
    else seen.add(s.years);
    const d = POLICY_LIMITS.seniorityDays;
    if (!isNum(s.days) || !isHalf(s.days) || s.days < d.min || s.days > d.max) add(`leave.seniorityExtra.${i}.days`, `From ${d.min} to ${d.max} days, whole or half.`);
  });
  if (leave.sickPayTiers.length !== SICK_PAY_TIERS.length) add("leave.sickPayTiers", "The five bands of art. 113 are kept.");
  SICK_PAY_TIERS.forEach((legal, i) => {
    const t = leave.sickPayTiers[i];
    if (!t) return;
    if (t.minYears !== legal.minYears || t.maxYears !== legal.maxYears) add(`leave.sickPayTiers.${i}`, "The bands' years of service are set by art. 113.");
    for (const k of ["fullMonths", "halfMonths"] as const) {
      const n = t[k];
      const what = k === "fullMonths" ? "full pay" : "half pay";
      if (!isNum(n) || !Number.isInteger(n)) add(`leave.sickPayTiers.${i}.${k}`, "Whole months only.");
      else if (n < legal[k]) add(`leave.sickPayTiers.${i}.${k}`, `The Labour Code sets at least ${legal[k]} ${legal[k] === 1 ? "month" : "months"} on ${what} here (art. 113).`);
      else if (n > POLICY_LIMITS.sickMonthsMax) add(`leave.sickPayTiers.${i}.${k}`, `At most ${POLICY_LIMITS.sickMonthsMax} months.`);
    }
  });

  // CNSS
  const { cnss, iuts, time } = payroll;
  if (!isNum(cnss.ceiling) || cnss.ceiling <= 0) add("payroll.cnss.ceiling", "The ceiling is an amount above 0.");
  if (!isRate(cnss.employee)) add("payroll.cnss.employee", RATE);
  for (const k of ["pension", "family", "workAccidents"] as const) if (!isRate(cnss.employer[k])) add(`payroll.cnss.employer.${k}`, RATE);

  // IUTS
  for (const k of ["staff", "executive"] as const) if (!isRate(iuts.abatement[k])) add(`payroll.iuts.abatement.${k}`, RATE);
  if (!iuts.brackets.length) add("payroll.iuts.brackets", "The scale needs at least one band.");
  let lower = 0;
  iuts.brackets.forEach(([upper, rate], i) => {
    const last = i === iuts.brackets.length - 1;
    if (last && upper !== null) add(`payroll.iuts.brackets.${i}.0`, "The last band has no upper bound.");
    else if (!last && upper === null) add(`payroll.iuts.brackets.${i}.0`, "Only the last band has no upper bound.");
    else if (upper !== null) {
      if (!isNum(upper) || upper <= lower) add(`payroll.iuts.brackets.${i}.0`, "Each band ends above the one before.");
      else lower = upper;
    }
    if (!isRate(rate)) add(`payroll.iuts.brackets.${i}.1`, RATE);
  });
  if (iuts.familyReduction.length !== 5) add("payroll.iuts.familyReduction", "One rate for 0, 1, 2, 3 and 4 or more dependents.");
  iuts.familyReduction.forEach((r, i) => {
    if (!isRate(r)) add(`payroll.iuts.familyReduction.${i}`, RATE);
    else if (i === 0 && r !== 0) add("payroll.iuts.familyReduction.0", "No dependents, no reduction.");
    else if (i > 0 && isNum(iuts.familyReduction[i - 1]) && r < iuts.familyReduction[i - 1]) add(`payroll.iuts.familyReduction.${i}`, "More dependents can't lower the reduction.");
  });
  for (const k of ["housing", "transport", "function"] as const) {
    const e = iuts.exempt[k];
    if (!isRate(e.share)) add(`payroll.iuts.exempt.${k}.share`, RATE);
    if (!isNum(e.cap) || e.cap < 0) add(`payroll.iuts.exempt.${k}.cap`, "The cap is 0 or more.");
  }

  // Working time
  if (!isNum(time.monthlyHours) || time.monthlyHours <= 0 || time.monthlyHours > POLICY_LIMITS.monthlyHoursMax)
    add("payroll.time.monthlyHours", "Hours a month are above 0.");
  for (const k of ["first", "beyond"] as const) if (!isNum(time.overtime[k]) || time.overtime[k] < 0 || time.overtime[k] > 5) add(`payroll.time.overtime.${k}`, "A premium is 0% or more (at most 500%).");
  if (time.daysPerMonth !== PAYROLL_RULES.time.daysPerMonth) add("payroll.time.daysPerMonth", `Fixed at ${PAYROLL_RULES.time.daysPerMonth}: it isn't a policy setting.`);
  return errors;
}

// ------------------------------------------------------------------ what changed

export type RuleChange = { key: string; label: string; from: string; to: string };

const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const months = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;
const money = (n: number) => formatMoney(n);

/** "Less than 1 year", "1–5 years", "16 years and more" */
export function bandLabel(t: Pick<SickPayTier, "minYears" | "maxYears">): string {
  if (t.maxYears === 0) return "Less than 1 year";
  if (t.maxYears === null) return `${t.minYears} years and more`;
  return `${t.minYears}–${t.maxYears} years`;
}

/** "+1 day after 10 years, +3 days after 15 years", or "None". */
export function stepsLabel(steps: readonly SeniorityStep[]): string {
  if (!steps.length) return "None";
  return [...steps]
    .sort((a, b) => a.years - b.years)
    .map((s) => `+${days(s.days)} after ${s.years} years`)
    .join(", ");
}

/** "0 – 30 000 FCFA at 0%", "Above 250 000 FCFA at 25%" */
function bandText(brackets: PayrollPolicy["iuts"]["brackets"], i: number): string {
  const [upper, rate] = brackets[i];
  const lower = i === 0 ? 0 : (brackets[i - 1][0] ?? 0);
  return upper === null ? `Above ${money(lower)} at ${pct(rate)}` : `${money(lower)} – ${money(upper)} at ${pct(rate)}`;
}

const EXEMPT_LABELS = { housing: "housing", transport: "transport", function: "function" } as const;

/** Every figure of some rules, with its label and value in words, for diffRules. */
export function describeRules(r: PolicyRules): { key: string; label: string; value: string }[] {
  const out: { key: string; label: string; value: string }[] = [];
  const add = (key: string, label: string, value: string) => out.push({ key, label, value });
  const { leave, payroll } = r;
  add("leave.annualDays", "Paid leave a year", days(leave.annualDays));
  add("leave.carryoverMax", "Carry-over at most", days(leave.carryoverMax));
  add("leave.seniorityExtra", "Company seniority steps", stepsLabel(leave.seniorityExtra));
  SICK_PAY_TIERS.forEach((legal, i) => {
    const t = leave.sickPayTiers[i];
    add(`leave.sickPayTiers.${i}`, `Sick pay, ${bandLabel(legal).toLowerCase()}`, t ? `${months(t.fullMonths)} full + ${months(t.halfMonths)} half pay` : "—");
  });
  const { cnss, iuts, time } = payroll;
  add("payroll.cnss.ceiling", "CNSS monthly ceiling", money(cnss.ceiling));
  add("payroll.cnss.employee", "CNSS employee rate", pct(cnss.employee));
  add("payroll.cnss.employer.pension", "CNSS employer rate, pension", pct(cnss.employer.pension));
  add("payroll.cnss.employer.family", "CNSS employer rate, family benefits", pct(cnss.employer.family));
  add("payroll.cnss.employer.workAccidents", "CNSS employer rate, work accidents", pct(cnss.employer.workAccidents));
  add("payroll.iuts.abatement.staff", "IUTS flat deduction, staff", pct(iuts.abatement.staff));
  add("payroll.iuts.abatement.executive", "IUTS flat deduction, executives", pct(iuts.abatement.executive));
  iuts.brackets.forEach((_, i) => add(`payroll.iuts.brackets.${i}`, `IUTS band ${i + 1}`, bandText(iuts.brackets, i)));
  iuts.familyReduction.forEach((rate, i) => {
    if (i > 0) add(`payroll.iuts.familyReduction.${i}`, `Family reduction, ${i === iuts.familyReduction.length - 1 ? `${i}+` : i} ${i === 1 ? "dependent" : "dependents"}`, pct(rate));
  });
  for (const k of ["housing", "transport", "function"] as const) {
    add(`payroll.iuts.exempt.${k}.share`, `Tax-free ${EXEMPT_LABELS[k]} allowance, share of base salary`, pct(iuts.exempt[k].share));
    add(`payroll.iuts.exempt.${k}.cap`, `Tax-free ${EXEMPT_LABELS[k]} allowance, monthly cap`, money(iuts.exempt[k].cap));
  }
  add("payroll.time.monthlyHours", "Hours a month", `${time.monthlyHours} hours`);
  add("payroll.time.overtime.first", "Overtime premium, first hours", `+${pct(time.overtime.first)}`);
  add("payroll.time.overtime.beyond", "Overtime premium, beyond", `+${pct(time.overtime.beyond)}`);
  add("payroll.time.daysPerMonth", "Days a month (unpaid days)", days(time.daysPerMonth));
  return out;
}

/**
 * What changes from `a` to `b`, in words, in the order of the editors. Verification is metadata
 * and isn't a change. A band only one side has shows as "—" on the other.
 */
export function diffRules(a: PolicyRules, b: PolicyRules): RuleChange[] {
  const before = new Map(describeRules(a).map((x) => [x.key, x]));
  const after = describeRules(b);
  const changes: RuleChange[] = [];
  const seen = new Set<string>();
  for (const x of after) {
    seen.add(x.key);
    const old = before.get(x.key);
    if (!old || old.value !== x.value) changes.push({ key: x.key, label: x.label, from: old?.value ?? "—", to: x.value });
  }
  for (const [key, x] of before) if (!seen.has(key)) changes.push({ key, label: x.label, from: x.value, to: "—" });
  return changes;
}

/** Which areas a change touches: leave (yearly figures or the rest) and payroll. */
export function changedAreas(a: PolicyRules, b: PolicyRules) {
  const keys = diffRules(a, b).map((c) => c.key);
  return {
    leave: keys.some((k) => k.startsWith("leave.")),
    leaveYear: keys.some((k) => k === "leave.annualDays" || k === "leave.carryoverMax"),
    payroll: keys.some((k) => k.startsWith("payroll.")),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * `rules` with each payroll block's verification taken from `base` when the block is unchanged,
 * and reset to unverified when it changed: a check made against other figures no longer holds.
 */
export function carryVerification(rules: PolicyRules, base: PolicyRules): PolicyRules {
  const verification = { ...rules.verification };
  for (const { block } of VERIFICATION_BLOCKS) {
    verification[block] = same(rules.payroll[block], base.payroll[block]) ? { ...base.verification[block] } : { verified: false };
  }
  return { ...rules, verification };
}

/**
 * The versions after recording a check of one payroll block on the version in force `today`.
 * The check also goes to every published version scheduled after it whose figures for that block
 * are the same (they were checked too), and the open draft follows for an unchanged block.
 * Null when no version is in force (only the statutory rules apply).
 */
export function applyVerification(
  versions: readonly PolicyVersion[],
  today: string,
  block: VerificationBlock,
  check: Verification,
): PolicyVersion[] | null {
  const inForce = versionAt(versions, today);
  if (!inForce) return null;
  const checked = inForce.rules.payroll[block];
  const stamp = (v: PolicyVersion): PolicyVersion => ({ ...v, rules: { ...v.rules, verification: { ...v.rules.verification, [block]: { ...check } } } });
  const next = versions.map((v) =>
    v.id === inForce.id || (v.status === "published" && later(v, inForce) && same(v.rules.payroll[block], checked)) ? stamp(v) : v,
  );
  const draft = openDraft(next);
  if (!draft) return next;
  const base = baseRules(next.filter((x) => x.id !== draft.id));
  return next.map((v) => (v.id === draft.id ? { ...v, rules: carryVerification(v.rules, base) } : v));
}

/** Scheduled published versions that change a block's figures from the version in force: they need their own check. */
export function laterVersionsChanging(versions: readonly PolicyVersion[], today: string, block: VerificationBlock): PolicyVersion[] {
  const inForce = versionAt(versions, today);
  if (!inForce) return [];
  return versions.filter((v) => v.status === "published" && later(v, inForce) && !same(v.rules.payroll[block], inForce.rules.payroll[block]));
}

/** "To verify" while any payroll block in force isn't verified (IUTS shows as provisional on payslips). */
export const isVerified = (rules: PolicyRules, block: VerificationBlock) => !!rules.verification?.[block]?.verified;

/** The figures the verification dialog records. */
export type VerificationInput = Required<Pick<Verification, "by" | "against" | "on">>;

// ------------------------------------------------------------------ drafts

export type DraftContext = {
  today: string;
  versions: readonly PolicyVersion[];
  payrollRuns: Record<string, PayrollRun>;
};

const nextMonthOf = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

/**
 * Why a draft can't apply from its `effectiveFrom`, or null. It must be a real day, today or
 * later, and not before the latest published version's; when it changes payroll rules, not in or
 * before the latest validated payroll month, since closed months are never recomputed.
 */
export function effectiveDateProblem(draft: Pick<PolicyVersion, "id" | "effectiveFrom" | "rules">, ctx: DraftContext): string | null {
  const d = draft.effectiveFrom;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d ?? "") || Number.isNaN(Date.parse(d))) return "Pick the day these rules apply from.";
  if (d < ctx.today) return "Rules never change the past: pick today or a later day.";
  const others = ctx.versions.filter((v) => v.id !== draft.id);
  const latest = latestPublished(others);
  if (latest && d < latest.effectiveFrom) return `Version ${latest.version} applies from ${formatLong(latest.effectiveFrom)}: pick that day or later.`;
  const closed = latestRunMonth(ctx.payrollRuns);
  if (closed && d.slice(0, 7) <= closed && changedAreas(baseRules(others), draft.rules).payroll) {
    return `Payroll for ${monthTitle(closed)} is already validated: payroll changes can apply from ${formatLong(`${nextMonthOf(closed)}-01`)}.`;
  }
  return null;
}

const monthTitle = (month: string) => formatLong(`${month}-01`).replace(/ \d+,/, "");

/** The rules a new draft starts from and is compared with: the latest published version's, or the statutory ones. */
export const baseRules = (versions: readonly PolicyVersion[] | undefined): PolicyRules => latestPublished(versions)?.rules ?? STATUTORY_RULES;

/**
 * A warning (not an error) for a draft changing days a year or the carry-over cap from another day
 * than 1 January: those follow the version in force on 1 January, so they only change from the
 * next one.
 */
export function leaveYearWarning(draft: Pick<PolicyVersion, "effectiveFrom" | "rules">, base: PolicyRules): string | null {
  if (!draft.effectiveFrom || draft.effectiveFrom.slice(5) === "01-01" || !changedAreas(base, draft.rules).leaveYear) return null;
  const next = Number(draft.effectiveFrom.slice(0, 4)) + 1;
  return `Days a year and carry-over follow the rules in force on 1 January: they change from 1 January ${next}. Seniority and sick pay change from ${formatLong(draft.effectiveFrom)}.`;
}

/**
 * Why a draft can't be sent for approval, in the order to fix them; empty when it can. `reason`
 * is the one typed in the send dialog, the draft's own otherwise.
 */
export function submitProblems(draft: PolicyVersion, ctx: DraftContext, reason = draft.reason ?? ""): string[] {
  const problems: string[] = [];
  if (Object.keys(validatePolicy(draft.rules)).length) problems.push("Some figures are below the legal minimum or out of range: fix the fields marked in red.");
  if (!diffRules(baseRules(ctx.versions.filter((v) => v.id !== draft.id)), draft.rules).length) problems.push("This draft doesn't change anything yet.");
  const date = effectiveDateProblem(draft, ctx);
  if (date) problems.push(date);
  if (!reason.trim()) problems.push("Say why the rules change.");
  return problems;
}

/** The default first day of a new draft: the next 1 January, when yearly leave figures change. */
export const defaultEffectiveFrom = (today: string) => `${Number(today.slice(0, 4)) + 1}-01-01`;

// ------------------------------------------------------------------ impact

export type ImpactRow = {
  employeeId: string;
  name: string;
  /** Yearly leave (allowance + bonuses) on the effective day, under the current and the draft rules */
  leave: { current: number; draft: number };
  seniority: { current: number; draft: number };
  /** Estimated monthly net pay with no inputs (no overtime, bonus or absence) */
  net: { current: number; draft: number };
  employerCost: { current: number; draft: number };
  changed: boolean;
};

export type Impact = {
  /** The day evaluated: the draft's first day */
  on: string;
  rows: ImpactRow[];
  /** Employees whose leave or pay changes */
  affected: number;
  /** Extra leave days across the team in the leave year of `on` */
  extraLeaveDays: number;
  /** Change in the team's monthly net pay, and in what it costs the company */
  netPayChange: number;
  employerCostChange: number;
};

const employedInMonth = (e: Pick<Employee, "startDate" | "contractEnd" | "departure">, month: string) => {
  const end = [e.departure?.date, e.contractEnd].filter((d): d is string => !!d).sort()[0];
  return !!e.startDate && e.startDate.slice(0, 7) <= month && (!end || end.slice(0, 7) >= month);
};

/**
 * What a draft would change for each employee employed in its first month, against `inForce`
 * (the rules it replaces, see baseRules): their yearly leave on the effective day (the draft's days
 * a year only count from a 1 January, see leaveYearWarning), their seniority bonus, and their
 * estimated net pay for a month with no inputs. `team` is the whole team with the signed-in user's
 * file merged (employees() in team.ts); `requests` everyone's (allRequests), for the art. 109
 * suspensions; `dependents` the register, for the young-mother bonus.
 */
export function impactOf(
  draft: Pick<PolicyVersion, "effectiveFrom" | "rules">,
  inForce: PolicyRules,
  team: readonly Employee[],
  ctx: { requests?: readonly (LeaveRequest & Partial<Pick<TeamRequest, "employeeId">>)[]; dependents?: readonly Dependent[] } = {},
): Impact {
  const on = draft.effectiveFrom;
  const month = on.slice(0, 7);
  const yearly = on.slice(5) === "01-01" ? draft.rules.leave.annualDays : inForce.leave.annualDays;
  const rows: ImpactRow[] = team
    .filter((e) => employedInMonth(e, month))
    .map((e) => {
      const own = (ctx.requests ?? []).filter((r) => r.employeeId === e.id);
      const mother = { sex: e.sex, birthDate: e.birthDate, children: dependentChildCount([...(ctx.dependents ?? [])], e.id) };
      const before = annualEntitlement(inForce.leave.annualDays, e.startDate, on, mother, own, inForce.leave.seniorityExtra);
      const after = annualEntitlement(yearly, e.startDate, on, mother, own, draft.rules.leave.seniorityExtra);
      const slipBefore = computePayslip(e, {}, 0, 1, undefined, 0, inForce.payroll);
      const slipAfter = computePayslip(e, {}, 0, 1, undefined, 0, draft.rules.payroll);
      const row = {
        employeeId: e.id,
        name: e.name,
        leave: { current: before.total, draft: after.total },
        seniority: { current: before.seniority, draft: after.seniority },
        net: { current: slipBefore.net, draft: slipAfter.net },
        employerCost: { current: slipBefore.employerCost, draft: slipAfter.employerCost },
      };
      return { ...row, changed: row.leave.current !== row.leave.draft || row.net.current !== row.net.draft || row.employerCost.current !== row.employerCost.draft };
    });
  const sum = (f: (r: ImpactRow) => number) => rows.reduce((n, r) => n + f(r), 0);
  return {
    on,
    rows,
    affected: rows.filter((r) => r.changed).length,
    extraLeaveDays: sum((r) => r.leave.draft - r.leave.current),
    netPayChange: sum((r) => r.net.draft - r.net.current),
    employerCostChange: sum((r) => r.employerCost.draft - r.employerCost.current),
  };
}

// ------------------------------------------------------------------ the first version

/**
 * v17: the rules in use before policies were versioned become version 1, published: the yearly
 * allowance that was in Settings (never below the legal 30 days) and the statutory rest. It
 * applies from 1 January 2026, or from the first payroll month when payroll was run earlier, so
 * every month already closed falls under it.
 */
export function firstVersion(opts: { contractDays?: number; payrollRuns?: Record<string, PayrollRun>; preparedBy: string; at: string }): PolicyVersion {
  const rules = statutoryRules();
  const days = Number(opts.contractDays);
  rules.leave.annualDays = Number.isFinite(days) ? Math.min(POLICY_LIMITS.annualDaysMax, Math.max(STATUTORY_ANNUAL_DAYS, Math.round(days * 2) / 2)) : STATUTORY_ANNUAL_DAYS;
  const first = Object.keys(opts.payrollRuns ?? {}).sort()[0];
  const effectiveFrom = first && `${first}-01` < "2026-01-01" ? `${first}-01` : "2026-01-01";
  return {
    id: "pol-1",
    version: 1,
    status: "published",
    effectiveFrom,
    rules,
    reason: "The rules in use before policies were versioned.",
    preparedBy: opts.preparedBy,
    preparedAt: opts.at,
    approvedBy: opts.preparedBy,
    publishedAt: opts.at,
  };
}

/** The legal seniority steps (art. 181), shown locked above the company's in the editor. */
export const LEGAL_SENIORITY_STEPS = SENIORITY_STEPS;
