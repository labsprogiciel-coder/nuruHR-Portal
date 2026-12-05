import { sickDeduction, type SickSplit } from "./sick-pay";
import type { Advance, AllowanceKind, Employee, PayrollInput, PayrollPolicy, PayrollRun } from "./types";

/**
 * Burkina Faso payroll parameters (private sector). Every figure is kept here so a change in
 * the law is a one-line edit. `verified` says how sure we are; anything not verified should be
 * checked against the current Code général des impôts, Labour Code and CNSS texts before real use.
 */
export const PAYROLL_RULES = {
  cnss: {
    // Décret n°2023-0129 (21.5% in total); ceiling raised to 800 000 FCFA by arrêté of August 2022.
    verified: true,
    ceiling: 800_000,
    employee: 0.055, // pension branch
    employer: { pension: 0.085, family: 0.06, workAccidents: 0.015 },
  },
  iuts: {
    // Monthly progressive scale. The first bands and the family reductions match several sources;
    // the full table could not be checked against the CGI annex.
    verified: false,
    /** Flat deduction for professional expenses, on base salary: non-executives / executives */
    abatement: { staff: 0.25, executive: 0.2 },
    /** [upper bound of the band in FCFA, rate]; the last band has no upper bound */
    brackets: [
      [30_000, 0],
      [50_000, 0.121],
      [80_000, 0.139],
      [120_000, 0.157],
      [170_000, 0.184],
      [250_000, 0.217],
      [Infinity, 0.25],
    ] as [number, number][],
    /** Reduction of the tax for 1, 2, 3 and 4+ dependents (CGI art. 113: at most 4 count) */
    familyReduction: [0, 0.08, 0.1, 0.12, 0.14],
    /**
     * Part of each allowance left out of IUTS: a share of base salary, up to a monthly cap.
     * The rest is taxed like salary. "other" allowances are fully taxable. To verify.
     */
    exempt: {
      housing: { share: 0.2, cap: 75_000 },
      transport: { share: 0.05, cap: 30_000 },
      function: { share: 0.05, cap: 50_000 },
    } as Partial<Record<AllowanceKind, { share: number; cap: number }>>,
  },
  time: {
    // 40-hour week (Labour Code art. 154): 40 × 52 ÷ 12. The overtime premiums are set by regulation,
    // not by the Code (art. 155), so they stay unverified until checked against that text.
    verified: false,
    monthlyHours: 173.33,
    overtime: { first: 0.15, beyond: 0.35 },
    /** Unpaid absence is taken off at base salary ÷ this many days */
    daysPerMonth: 30,
  },
} as const;

/**
 * PAYROLL_RULES as a policy's payroll block (see policies.ts): the statutory defaults every policy
 * starts from. The last IUTS band's upper bound is null rather than Infinity so it survives JSON.
 * A fresh copy each call, so callers may edit it.
 */
export function statutoryPayroll(): PayrollPolicy {
  const { cnss, iuts, time } = PAYROLL_RULES;
  return {
    cnss: { ceiling: cnss.ceiling, employee: cnss.employee, employer: { ...cnss.employer } },
    iuts: {
      abatement: { ...iuts.abatement },
      brackets: iuts.brackets.map(([upper, rate]): [number | null, number] => [Number.isFinite(upper) ? upper : null, rate]),
      familyReduction: [...iuts.familyReduction],
      exempt: { housing: { ...iuts.exempt.housing! }, transport: { ...iuts.exempt.transport! }, function: { ...iuts.exempt.function! } },
    },
    time: { monthlyHours: time.monthlyHours, overtime: { ...time.overtime }, daysPerMonth: time.daysPerMonth },
  };
}

/** The statutory payroll rules, shared and read-only: the default of every computation below. */
export const STATUTORY_PAYROLL: Readonly<PayrollPolicy> = statutoryPayroll();

export const ALLOWANCES: { kind: AllowanceKind; label: string; french: string }[] = [
  { kind: "housing", label: "Housing", french: "Indemnité de logement" },
  { kind: "transport", label: "Transport", french: "Indemnité de transport" },
  { kind: "function", label: "Function", french: "Indemnité de fonction" },
  { kind: "other", label: "Other", french: "Autres indemnités" },
];

export type Payslip = {
  /** Base salary for the month (pro-rated when `share` is set) */
  base: number;
  /** Part of the month worked, when they joined or left during it; absent for a full month */
  share?: number;
  /** Recurring allowances, by kind */
  allowances: Partial<Record<AllowanceKind, number>>;
  overtime: number;
  bonus: number;
  /** Taken off for unpaid absence (a positive amount) */
  absence: number;
  /**
   * Sick leave past the full-pay allowance of art. 113: the month's days at half pay and unpaid,
   * and what they take off. Absent when there are none, and on payslips frozen before it existed.
   */
  sick?: { half: number; unpaid: number; amount: number };
  /**
   * Approved unpaid leave in the month (art. 180, 184, 186, 109 point 15): its days and what they
   * take off. Absent when there is none, and on payslips frozen before it existed.
   */
  unpaidLeave?: { days: number; amount: number };
  /** base + allowances + overtime + bonus − absence − sick leave − unpaid leave */
  gross: number;
  cnssBase: number;
  cnssEmployee: number;
  /** Part of the allowances left out of IUTS */
  exempt: number;
  abatement: number;
  /** Taxable income after the exempt allowances, CNSS and the flat deduction, rounded down to the hundred */
  taxable: number;
  iutsBeforeReduction: number;
  /** Dependents counted for the family reduction; absent on payslips frozen before it was kept */
  dependents?: number;
  familyReduction: number;
  iuts: number;
  /** Net salary: gross − employee CNSS − IUTS */
  net: number;
  /** Salary advance repaid this month, withheld from the net */
  advance: number;
  /** What the employee actually receives */
  toPay: number;
  cnssEmployer: number;
  /** What the employee costs the company this month */
  employerCost: number;
};

const round = (n: number) => Math.round(n);

/**
 * Progressive tax on a monthly taxable amount. A band with a null upper bound (a policy's last
 * band, saved as JSON) has no upper bound, like Infinity.
 */
export function progressiveTax(taxable: number, brackets: readonly (readonly [number | null, number])[] = PAYROLL_RULES.iuts.brackets) {
  let tax = 0;
  let lower = 0;
  for (const [bound, rate] of brackets) {
    const upper = bound ?? Infinity;
    if (taxable <= lower) break;
    tax += (Math.min(taxable, upper) - lower) * rate;
    lower = upper;
  }
  return tax;
}

/**
 * What one month's inputs are worth before tax: overtime pay and the absence deduction, with the
 * working-time rules of `time` (the statutory ones by default).
 */
export function variablePay(base: number, input: PayrollInput = {}, time: PayrollPolicy["time"] = STATUTORY_PAYROLL.time) {
  const hourly = base / time.monthlyHours;
  const overtime = round(hourly * ((input.overtime15 ?? 0) * (1 + time.overtime.first) + (input.overtime35 ?? 0) * (1 + time.overtime.beyond)));
  const absence = round(Math.min(time.daysPerMonth, input.absenceDays ?? 0) * (base / time.daysPerMonth));
  return { overtime, bonus: round(input.bonus ?? 0), absence };
}

/**
 * One month's pay for an employee: base salary, recurring allowances, the month's overtime,
 * bonus and unpaid absence, then CNSS and IUTS, and finally any salary advance repayment
 * (`advanceDue`, capped so the employee is never paid less than nothing). `share` is the part
 * of the month they were employed (see `monthShare`): base salary and allowances are pro-rated
 * by it, while overtime and absence stay priced on the full monthly salary. `sick` is the month's
 * sick days at half pay and unpaid under art. 113 (see sickMonth in sick-pay.ts); it is taken off
 * on top of the unpaid absence. `unpaidLeaveDays` is the month's approved unpaid leave (see
 * unpaidLeaveMonth in unpaid-leave.ts, which counts a whole month on leave as 30 days), each day at
 * the monthly salary ÷ 30 like an unpaid absence;
 * absence, sick leave and unpaid leave together never take off more than the base salary of the month.
 * `rules` are the payroll rules in force for the month (rulesAt in policies.ts, on its last day),
 * the statutory ones by default.
 */
export function computePayslip(
  e: Pick<Employee, "monthlySalary" | "dependents" | "executive" | "allowances">,
  input: PayrollInput = {},
  advanceDue = 0,
  share = 1,
  sick?: Pick<SickSplit, "half" | "unpaid">,
  unpaidLeaveDays = 0,
  rules: PayrollPolicy = STATUTORY_PAYROLL,
): Payslip {
  const { cnss, iuts } = rules;
  const part = Math.min(1, Math.max(0, share));
  const base = round(e.monthlySalary * part);
  const allowances: Payslip["allowances"] = {};
  let allowanceTotal = 0;
  let exempt = 0;
  for (const { kind } of ALLOWANCES) {
    const amount = round((e.allowances?.[kind] ?? 0) * part);
    if (amount <= 0) continue;
    allowances[kind] = amount;
    allowanceTotal += amount;
    const rule = kind === "other" ? undefined : iuts.exempt[kind];
    if (rule) exempt += Math.min(amount, round(base * rule.share), rule.cap);
  }
  const variable = variablePay(e.monthlySalary, input, rules.time);
  const { overtime, bonus } = variable;
  // Unpaid absence and sick leave can't take off more than the base salary earned this month
  const absence = Math.min(variable.absence, base);
  const sickDays = sick && sick.half + sick.unpaid > 0 ? sick : null;
  const sickAmount = sickDays ? Math.min(sickDeduction(e.monthlySalary, sickDays), base - absence) : 0;
  const unpaidDays = Math.max(0, unpaidLeaveDays);
  const unpaidAmount = unpaidDays ? Math.min(unpaidLeaveDeduction(e.monthlySalary, unpaidDays), base - absence - sickAmount) : 0;
  const deducted = absence + sickAmount + unpaidAmount;
  const gross = Math.max(0, base + allowanceTotal + overtime + bonus - deducted);
  const cnssBase = Math.min(gross, cnss.ceiling);
  const cnssEmployee = round(cnssBase * cnss.employee);
  const abatement = round(Math.max(0, base - deducted) * (e.executive ? iuts.abatement.executive : iuts.abatement.staff));
  const taxable = Math.max(0, Math.floor((gross - exempt - cnssEmployee - abatement) / 100) * 100);
  const iutsBeforeReduction = round(progressiveTax(taxable, iuts.brackets));
  const reduction = iuts.familyReduction[Math.min(e.dependents, iuts.familyReduction.length - 1)];
  const familyReduction = round(iutsBeforeReduction * reduction);
  const iutsDue = iutsBeforeReduction - familyReduction;
  const employerRate = cnss.employer.pension + cnss.employer.family + cnss.employer.workAccidents;
  const cnssEmployer = round(cnssBase * employerRate);
  const net = gross - cnssEmployee - iutsDue;
  const advance = Math.max(0, Math.min(round(advanceDue), net));
  return {
    base,
    ...(part < 1 ? { share: part } : {}),
    allowances,
    overtime,
    bonus,
    absence,
    ...(sickDays ? { sick: { half: sickDays.half, unpaid: sickDays.unpaid, amount: sickAmount } } : {}),
    ...(unpaidDays ? { unpaidLeave: { days: unpaidDays, amount: unpaidAmount } } : {}),
    gross,
    cnssBase,
    cnssEmployee,
    exempt,
    abatement,
    taxable,
    iutsBeforeReduction,
    dependents: e.dependents,
    familyReduction,
    iuts: iutsDue,
    net,
    advance,
    toPay: net - advance,
    cnssEmployer,
    employerCost: gross + cnssEmployer,
  };
}

/**
 * What a month's unpaid leave takes off the salary: a full day's pay for each day, at the monthly
 * salary ÷ 30, like an unpaid absence. Before the cap computePayslip applies.
 * ASSUMPTION (to confirm with an accountant): a working day of Training or event is priced like a
 * calendar day, at a thirtieth of the month.
 */
export function unpaidLeaveDeduction(monthlySalary: number, days: number): number {
  return round(days * (monthlySalary / PAYROLL_RULES.time.daysPerMonth));
}

/** Payslips frozen before allowances and advances existed: read them with the new fields. */
export function normalizeSlip(s: Partial<Payslip> & Pick<Payslip, "gross" | "net">): Payslip {
  return {
    base: s.gross,
    allowances: {},
    overtime: 0,
    bonus: 0,
    absence: 0,
    cnssBase: 0,
    cnssEmployee: 0,
    exempt: 0,
    abatement: 0,
    taxable: 0,
    iutsBeforeReduction: 0,
    familyReduction: 0,
    iuts: 0,
    advance: 0,
    toPay: s.net,
    cnssEmployer: 0,
    employerCost: s.gross,
    ...s,
  } as Payslip;
}

export type PayrollTotals = Pick<Payslip, "gross" | "cnssEmployee" | "cnssEmployer" | "iuts" | "net" | "advance" | "toPay" | "employerCost">;

export function payrollTotals(slips: Payslip[]): PayrollTotals {
  const t: PayrollTotals = { gross: 0, cnssEmployee: 0, cnssEmployer: 0, iuts: 0, net: 0, advance: 0, toPay: 0, employerCost: 0 };
  for (const s of slips) for (const k of Object.keys(t) as (keyof PayrollTotals)[]) t[k] += s[k] ?? 0;
  return t;
}

/** Advance repayments already withheld for `employeeId` in validated or paid months before `month`. */
export function repaidBefore(runs: Record<string, PayrollRun>, employeeId: string, month: string) {
  let total = 0;
  for (const [m, run] of Object.entries(runs)) if (m < month) total += run.lines?.[employeeId]?.advance ?? 0;
  return total;
}

/** The most recent validated or paid month, or null when payroll has never been run. */
export function latestRunMonth(runs: Record<string, PayrollRun>): string | null {
  return Object.keys(runs).sort().at(-1) ?? null;
}

const nextMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

/**
 * The only month that can be validated next: the one right after the latest run (any month
 * when payroll has never been run). Months close in order because advance repayments are
 * worked out from the months already closed; out of order, the same instalment is withheld twice.
 */
export function nextMonthToValidate(runs: Record<string, PayrollRun>): string | null {
  const latest = latestRunMonth(runs);
  return latest ? nextMonth(latest) : null;
}

export function canValidateMonth(runs: Record<string, PayrollRun>, month: string) {
  const next = nextMonthToValidate(runs);
  return !runs[month] && (next === null || next === month);
}

/** Only the latest month can go back to draft, and only before it's paid. */
export function canReopenMonth(runs: Record<string, PayrollRun>, month: string) {
  return runs[month]?.status === "validated" && latestRunMonth(runs) === month;
}

/**
 * The last validated or paid month that withheld an advance repayment from this employee.
 * A new advance must start after it: repayments go to the advance that starts first, so one
 * starting earlier would be credited with money withheld for another.
 */
export function lastRepaymentMonth(runs: Record<string, PayrollRun>, employeeId: string): string | null {
  let last: string | null = null;
  for (const [m, run] of Object.entries(runs)) if ((run.lines?.[employeeId]?.advance ?? 0) > 0 && (!last || m > last)) last = m;
  return last;
}

/**
 * Where each of an employee's advances stands before `month`, oldest first: repayments
 * already withheld go to the oldest advance first. `due` is this month's instalments.
 */
export function advanceSchedule(advances: Advance[], repaid: number, month: string) {
  let left = repaid;
  let due = 0;
  const rows = [...advances]
    .sort((a, b) => a.firstMonth.localeCompare(b.firstMonth) || a.date.localeCompare(b.date))
    .map((a) => {
      const paid = Math.min(a.amount, left);
      left -= paid;
      const remaining = a.amount - paid;
      const thisMonth = a.firstMonth <= month ? Math.min(a.installment, remaining) : 0;
      due += thisMonth;
      return { advance: a, paid, remaining, thisMonth };
    });
  return { rows, due };
}
