"use client";

import Link from "next/link";
import { useState } from "react";
import { Field } from "@/components/dialogs/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatLong } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { ALLOWANCES, computePayslip } from "@/lib/payroll";
import { isBatch, PAYOUT_METHODS, PAYOUT_ORDER, payoutError } from "@/lib/payouts";
import { carryoverCap, rulesAt } from "@/lib/policies";
import { ME } from "@/lib/team";
import type { AllowanceKind, ContractType, Employee, PayoutMethod, Sex } from "@/lib/types";
import { useToday } from "@/hooks/use-today";
import { useAppStore } from "@/stores/app-store";
import { CATEGORIES, NO_CATEGORY, trialProblems, withAutoTrialEnd, type TrialDraft } from "./employee-trial";
import { contractEndMode, contractEndToSave, employeeContractProblems, visaProblem } from "./fixed-term";
import { familyHref } from "./family";
import { PayoutLogo } from "./payout-logo";

export const CONTRACTS: { value: ContractType; label: string }[] = [
  { value: "CDI", label: "Permanent (CDI)" },
  { value: "CDD", label: "Fixed-term (CDD)" },
  { value: "Apprentice", label: "Apprentice" },
  { value: "Intern", label: "Intern" },
];

export const SEXES: { value: Sex; label: string }[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
];

export const sexLabel = (v: Sex) => SEXES.find((x) => x.value === v)?.label ?? v;

/** The select's value for "not given": Radix Select can't use an empty string. */
const UNKNOWN = "unknown";

type Draft = TrialDraft & {
  name: string;
  email: string;
  phone: string;
  sex: Sex | typeof UNKNOWN;
  birthDate: string;
  jobTitle: string;
  department: string;
  location: string;
  manager: string;
  contract: ContractType;
  contractEnd: string;
  nonNational: boolean;
  workVisaOn: string;
  monthlySalary: string;
  executive: boolean;
  cnssNumber: string;
  carryoverDays: string;
  allowances: Record<AllowanceKind, string>;
  payoutMethod: PayoutMethod;
  payoutAccount: string;
};

function toDraft(e: Employee | undefined, today: string): Draft {
  return {
    name: e?.name ?? "",
    email: e?.email ?? "",
    phone: e?.phone ?? "",
    sex: e?.sex ?? UNKNOWN,
    birthDate: e?.birthDate ?? "",
    jobTitle: e?.jobTitle ?? "",
    department: e?.department ?? "",
    location: e?.location ?? "",
    manager: e?.manager ?? "",
    startDate: e?.startDate ?? today,
    contract: e?.contract ?? "CDI",
    contractEnd: e?.contractEnd ?? "",
    nonNational: !!e?.nonNational,
    workVisaOn: e?.workVisaOn ?? "",
    trialEnd: e?.trialEnd ?? "",
    category: e?.category ?? NO_CATEGORY,
    renewed: !!e?.trialRenewedOn,
    trialRenewedOn: e?.trialRenewedOn ?? "",
    trialExtensionDays: e?.trialExtensionDays ? String(e.trialExtensionDays) : "",
    monthlySalary: e ? String(e.monthlySalary) : "",
    executive: !!e?.executive,
    cnssNumber: e?.cnssNumber ?? "",
    carryoverDays: String(e?.carryoverDays ?? 0),
    allowances: Object.fromEntries(ALLOWANCES.map((a) => [a.kind, e?.allowances?.[a.kind] ? String(e.allowances[a.kind]) : ""])) as Record<AllowanceKind, string>,
    payoutMethod: e?.payout?.method ?? "cash",
    payoutAccount: e?.payout?.account ?? "",
  };
}

/** The allowances that are set, as numbers; undefined when there are none. */
function parseAllowances(a: Record<AllowanceKind, string>): Employee["allowances"] {
  const out: NonNullable<Employee["allowances"]> = {};
  for (const { kind } of ALLOWANCES) {
    const n = Number(a[kind]);
    if (Number.isInteger(n) && n > 0) out[kind] = n;
  }
  return Object.keys(out).length ? out : undefined;
}

/** What's wrong with each field, if anything. Dates are YYYY-MM-DD, so they compare as strings. */
function problems(d: Draft, today: string, saved: Employee | undefined, maxCarryover: number) {
  const salary = Number(d.monthlySalary);
  const carryover = Number(d.carryoverDays);
  // A CDD with a history gets its end from the Contract tab (its latest entry), not from here
  const contract = employeeContractProblems(d, saved, today);
  return {
    name: d.name.trim() ? null : "Enter their full name.",
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim()) ? null : "Enter a valid email address.",
    birthDate: !d.birthDate
      ? null
      : d.birthDate > today
        ? "The date of birth can't be in the future."
        : d.birthDate < "1900-01-01"
          ? "Check the date of birth."
          : d.startDate && d.birthDate >= d.startDate
            ? "The date of birth must be before the start date."
            : null,
    jobTitle: d.jobTitle.trim() ? null : "Enter their job title.",
    department: d.department.trim() ? null : "Enter a department.",
    location: d.location.trim() ? null : "Enter an office or site.",
    startDate: d.startDate ? contract.startDate : "Pick a start date.",
    contractEnd: contract.contractEnd,
    // Against the end that's saved: a CDD managed in the Contract tab keeps its own
    ...trialProblems({ ...d, contractEnd: contractEndToSave(d, saved, today) }, saved?.trialEnd ?? ""),
    workVisaOn: visaProblem(d),
    monthlySalary: Number.isInteger(salary) && salary > 0 ? null : "Enter the gross monthly salary in FCFA.",
    // Capped by the leave policy of the year; a figure already on file above a lowered cap can be kept
    carryoverDays:
      Number.isFinite(carryover) && carryover >= 0 && (carryover <= maxCarryover || carryover === saved?.carryoverDays)
        ? null
        : `Between 0 and ${maxCarryover} days (leave policy).`,
    allowances: Object.values(d.allowances).every((v) => !v || (Number.isInteger(Number(v)) && Number(v) >= 0))
      ? null
      : "Allowances are whole amounts in FCFA.",
    payoutAccount: payoutError(d.payoutMethod, d.payoutAccount),
  };
}

/**
 * Add someone to the team, or edit their file. Department, office and manager suggest what's
 * already in use so the lists stay consistent.
 */
export function EmployeeDialog({
  open,
  employee,
  team,
  onClose,
  onAdded,
  onOpenFamily,
}: {
  open: boolean;
  /** Edit this employee; add a new one when undefined */
  employee?: Employee;
  /** Everyone on file, for the suggestions */
  team: Employee[];
  onClose: () => void;
  onAdded?: (id: string) => void;
  /** Shows the employee's family register, where dependents are managed */
  onOpenFamily?: () => void;
}) {
  const today = useToday();
  const add = useAppStore((s) => s.addEmployee);
  const update = useAppStore((s) => s.updateEmployee);
  const policies = useAppStore((s) => s.policies);
  const maxCarryover = carryoverCap(policies, today);
  const [draft, setDraft] = useState<Draft>(() => toDraft(employee, today));
  const [showErrors, setShowErrors] = useState(false);
  const [lastKey, setLastKey] = useState<string | null>(null);

  // Start from the right record each time the dialog opens (setState during render, React's
  // pattern for resetting state from props).
  const key = open ? (employee?.id ?? "new") : null;
  if (key !== lastKey) {
    setLastKey(key);
    if (key) {
      setDraft(toDraft(employee, today));
      setShowErrors(false);
    }
  }

  // Changing the category, start date, renewal or extension can move the automatic trial end
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => withAutoTrialEnd(d, { ...d, [k]: v }, today));
  const errors = problems(draft, today, employee, maxCarryover);
  const err = (k: keyof typeof errors) => (showErrors ? errors[k] : null);
  // Going to Family closes the dialog, so don't offer it while there are unsaved edits.
  const edited = !!employee && JSON.stringify(draft) !== JSON.stringify(toDraft(employee, today));
  const valid = Object.values(errors).every((e) => !e);
  const fixedTerm = draft.contract !== "CDI";
  // Already a CDD with contracts on file: its end is managed in the Contract tab
  const endMode = contractEndMode(draft.contract, employee, today);
  const managedEnd = endMode.mode === "managed";

  const salary = Number(draft.monthlySalary);
  const net =
    Number.isInteger(salary) && salary > 0
      ? computePayslip({
          monthlySalary: salary,
          // From the family register; a new employee has none yet
          dependents: employee?.dependents ?? 0,
          executive: draft.executive,
          allowances: parseAllowances(draft.allowances),
        }, {}, 0, 1, undefined, 0, rulesAt(policies, today).payroll).net
      : null;

  const others = team.filter((e) => e.id !== employee?.id);
  const suggestions = {
    departments: [...new Set(team.map((e) => e.department))].sort(),
    locations: [...new Set(team.map((e) => e.location))].sort(),
    managers: [...new Set([...others.map((e) => e.name), ...team.map((e) => e.manager)])].sort(),
  };

  const submit = () => {
    setShowErrors(true);
    if (!valid) return;
    const record = {
      name: draft.name.trim(),
      email: draft.email.trim(),
      phone: draft.phone.trim(),
      sex: draft.sex === UNKNOWN ? undefined : draft.sex,
      birthDate: draft.birthDate || undefined,
      jobTitle: draft.jobTitle.trim(),
      department: draft.department.trim(),
      location: draft.location.trim(),
      manager: draft.manager.trim(),
      startDate: draft.startDate,
      contract: draft.contract,
      // For a CDD with a history the store keeps the end of the latest contract
      contractEnd: contractEndToSave(draft, employee, today),
      nonNational: draft.nonNational || undefined,
      workVisaOn: draft.nonNational ? draft.workVisaOn || undefined : undefined,
      trialEnd: draft.trialEnd || undefined,
      category: draft.category === NO_CATEGORY ? undefined : draft.category,
      // Renewal and extension only mean something with a trial
      trialRenewedOn: draft.trialEnd && draft.renewed ? draft.trialRenewedOn : undefined,
      trialExtensionDays: draft.trialEnd && Number(draft.trialExtensionDays) > 0 ? Number(draft.trialExtensionDays) : undefined,
      monthlySalary: salary,
      executive: draft.executive,
      cnssNumber: draft.cnssNumber.trim(),
      carryoverDays: Number(draft.carryoverDays),
      allowances: parseAllowances(draft.allowances),
      payout: { method: draft.payoutMethod, account: isBatch(draft.payoutMethod) ? draft.payoutAccount.trim() : "" },
    };
    if (employee) {
      update(employee.id, record);
      onClose();
    } else {
      const id = add(record);
      onClose();
      onAdded?.(id);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-5 overflow-y-auto p-5 sm:max-w-[640px]">
        <form
          className="contents"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader className="gap-1.5">
            <DialogTitle className="t-16">{employee ? `Edit ${employee.name}` : "Add an employee"}</DialogTitle>
            <DialogDescription className="t-14">
              {employee?.id === ME
                ? "This is your own file: name, contact, job details and date of birth also update your profile."
                : employee
                  ? "Changes apply from now on; months already validated in payroll keep their payslips."
                  : "They join the team list, leave balances and payroll from their start month."}
            </DialogDescription>
          </DialogHeader>

          <fieldset className="grid gap-4">
            <legend className="t-14 mb-3 font-medium text-fg">Identity</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="emp-name" error={err("name")} className="sm:col-span-2">
                <Input id="emp-name" autoComplete="off" placeholder="e.g. Fatimata Sawadogo" value={draft.name} onChange={(e) => set("name", e.target.value)} aria-invalid={!!err("name")} />
              </Field>
              <Field label="Work email" htmlFor="emp-email" error={err("email")}>
                <Input id="emp-email" type="email" autoComplete="off" placeholder="name@company.bf" value={draft.email} onChange={(e) => set("email", e.target.value)} aria-invalid={!!err("email")} />
              </Field>
              <Field label="Phone" htmlFor="emp-phone">
                <Input id="emp-phone" type="tel" autoComplete="off" placeholder="+226 70 00 00 00" value={draft.phone} onChange={(e) => set("phone", e.target.value)} />
              </Field>
              <Field label="Sex" htmlFor="emp-sex" hint="Optional · for the young-mother leave bonus">
                <Select value={draft.sex} onValueChange={(v) => set("sex", v as Draft["sex"])}>
                  <SelectTrigger id="emp-sex" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNKNOWN}>Not given</SelectItem>
                    {SEXES.map((x) => (
                      <SelectItem key={x.value} value={x.value}>
                        {x.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Date of birth" htmlFor="emp-birth" error={err("birthDate")} hint="Optional">
                <Input id="emp-birth" type="date" max={today} value={draft.birthDate} onChange={(e) => set("birthDate", e.target.value)} aria-invalid={!!err("birthDate")} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="grid gap-4">
            <legend className="t-14 mb-3 font-medium text-fg">Job</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Job title" htmlFor="emp-title" error={err("jobTitle")}>
                <Input id="emp-title" placeholder="e.g. Accountant" value={draft.jobTitle} onChange={(e) => set("jobTitle", e.target.value)} aria-invalid={!!err("jobTitle")} />
              </Field>
              <Field label="Department" htmlFor="emp-dept" error={err("department")}>
                <Input id="emp-dept" list="emp-depts" value={draft.department} onChange={(e) => set("department", e.target.value)} aria-invalid={!!err("department")} />
              </Field>
              <Field label="Office or site" htmlFor="emp-location" error={err("location")}>
                <Input id="emp-location" list="emp-locations" value={draft.location} onChange={(e) => set("location", e.target.value)} aria-invalid={!!err("location")} />
              </Field>
              <Field label="Reports to" htmlFor="emp-manager" hint="Leave empty if they report to no one here.">
                <Input id="emp-manager" list="emp-managers" value={draft.manager} onChange={(e) => set("manager", e.target.value)} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="grid gap-4">
            <legend className="t-14 mb-3 font-medium text-fg">Contract and pay</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Contract" htmlFor="emp-contract">
                <Select value={draft.contract} onValueChange={(v) => set("contract", v as ContractType)}>
                  <SelectTrigger id="emp-contract" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONTRACTS.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Start date" htmlFor="emp-start" error={err("startDate")}>
                <Input id="emp-start" type="date" value={draft.startDate} onChange={(e) => set("startDate", e.target.value)} aria-invalid={!!err("startDate")} />
              </Field>
              {managedEnd ? (
                <Field label="Contract ends" hint="Renewals and new contracts are recorded in Contract">
                  <p className="t-14 flex min-h-9 items-center text-fg">{employee?.contractEnd ? formatLong(employee.contractEnd) : "Not fixed in advance"}</p>
                </Field>
              ) : fixedTerm ? (
                <Field
                  label="Contract ends"
                  htmlFor="emp-end"
                  error={err("contractEnd")}
                  hint={endMode.mode === "switch" ? `A new contract from ${formatLong(endMode.from!)}` : undefined}
                >
                  <Input id="emp-end" type="date" min={draft.startDate} value={draft.contractEnd} onChange={(e) => set("contractEnd", e.target.value)} aria-invalid={!!err("contractEnd")} />
                </Field>
              ) : null}
              <Field label="Category" htmlFor="emp-category" error={err("category")} hint="Sets the longest trial (art. 49)">
                <Select value={draft.category} onValueChange={(v) => set("category", v as Draft["category"])}>
                  <SelectTrigger id="emp-category" className="w-full" aria-invalid={!!err("category")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_CATEGORY}>Not set</SelectItem>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Trial period ends" htmlFor="emp-trial" error={err("trialEnd")} hint="Optional · période d'essai">
                <Input id="emp-trial" type="date" min={draft.startDate} value={draft.trialEnd} onChange={(e) => set("trialEnd", e.target.value)} aria-invalid={!!err("trialEnd")} />
              </Field>
              {draft.trialEnd ? (
                <>
                  <Field label="Extension for a suspension (days)" htmlFor="emp-trial-ext" error={err("trialExtensionDays")} hint="Agreed by both sides · art. 50">
                    <Input
                      id="emp-trial-ext"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      step={1}
                      placeholder="0"
                      className="tabular-nums"
                      value={draft.trialExtensionDays}
                      onChange={(e) => set("trialExtensionDays", e.target.value)}
                      aria-invalid={!!err("trialExtensionDays")}
                    />
                  </Field>
                  <div className="grid content-start gap-2">
                    <div className="flex min-h-9 items-center gap-2.5 pt-6 max-sm:pt-0">
                      <Checkbox id="emp-trial-renewed" checked={draft.renewed} onCheckedChange={(v) => set("renewed", v === true)} />
                      <Label htmlFor="emp-trial-renewed" className="t-14 font-normal text-fg">
                        Renewed once, in writing
                      </Label>
                    </div>
                    {draft.renewed ? (
                      <Field label="Renewal signed on" htmlFor="emp-trial-renewed-on" error={err("trialRenewedOn")}>
                        <Input
                          id="emp-trial-renewed-on"
                          type="date"
                          min={draft.startDate}
                          value={draft.trialRenewedOn}
                          onChange={(e) => set("trialRenewedOn", e.target.value)}
                          aria-invalid={!!err("trialRenewedOn")}
                        />
                      </Field>
                    ) : null}
                  </div>
                </>
              ) : null}
              <Field
                label="Gross monthly salary (FCFA)"
                htmlFor="emp-salary"
                error={err("monthlySalary")}
                hint={net !== null ? `About ${formatMoney(net)} net a month after CNSS and IUTS` : undefined}
              >
                <Input
                  id="emp-salary"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  placeholder="0"
                  className="tabular-nums"
                  value={draft.monthlySalary}
                  onChange={(e) => set("monthlySalary", e.target.value)}
                  aria-invalid={!!err("monthlySalary")}
                />
              </Field>
              <Field label="Dependents" hint="Lowers IUTS (up to 4 count)">
                <p className="t-14 flex min-h-9 flex-wrap items-center gap-x-1 text-fg">
                  {employee ? (
                    <>
                      {employee.dependents} count{employee.dependents === 1 ? "s" : ""} for IUTS —{" "}
                      {edited ? (
                        <span className="text-fg-2">managed in Family (save your changes first to go there)</span>
                      ) : onOpenFamily ? (
                        <button type="button" onClick={onOpenFamily} className="text-brand outline-none hover-fine:underline focus-visible:underline">
                          managed in Family
                        </button>
                      ) : (
                        <Link href={familyHref(employee.id)} className="text-brand hover-fine:underline">
                          managed in Family
                        </Link>
                      )}
                    </>
                  ) : (
                    <span className="text-fg-2">Add family members from their file once they’re saved.</span>
                  )}
                </p>
              </Field>
              <Field label="CNSS number" htmlFor="emp-cnss" hint="Leave empty until it's issued">
                <Input id="emp-cnss" className="font-mono" value={draft.cnssNumber} onChange={(e) => set("cnssNumber", e.target.value)} />
              </Field>
              <Field
                label="Leave carried over (days)"
                htmlFor="emp-carryover"
                error={err("carryoverDays")}
                hint={`At most ${maxCarryover} days under the leave policy`}
              >
                <Input
                  id="emp-carryover"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={maxCarryover}
                  step={0.5}
                  className="tabular-nums"
                  value={draft.carryoverDays}
                  onChange={(e) => set("carryoverDays", e.target.value)}
                  aria-invalid={!!err("carryoverDays")}
                />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex items-start gap-2.5">
                <Checkbox id="emp-non-national" checked={draft.nonNational} onCheckedChange={(v) => set("nonNational", v === true)} className="mt-0.5" />
                <Label htmlFor="emp-non-national" className="t-14 grid gap-0.5 font-normal text-fg">
                  Non-national employee
                  <span className="t-12 text-fg-2">Their contract needs the labour inspectorate&rsquo;s visa (art. 63-66, 73).</span>
                </Label>
              </div>
              {draft.nonNational ? (
                <Field
                  label="Work visa obtained"
                  htmlFor="emp-visa"
                  error={err("workVisaOn")}
                  hint={draft.contract === "CDI" ? "Renewed every 2 years (art. 73)" : "Before work starts · granted if no answer in 15 days (art. 64)"}
                >
                  <Input id="emp-visa" type="date" value={draft.workVisaOn} onChange={(e) => set("workVisaOn", e.target.value)} aria-invalid={!!err("workVisaOn")} />
                </Field>
              ) : null}
            </div>
            <div className="flex items-start gap-2.5">
              <Checkbox id="emp-executive" checked={draft.executive} onCheckedChange={(v) => set("executive", v === true)} className="mt-0.5" />
              <Label htmlFor="emp-executive" className="t-14 grid gap-0.5 font-normal text-fg">
                Executive staff (cadre)
                <span className="t-12 text-fg-2">Gets the 20% flat deduction in IUTS instead of 25%.</span>
              </Label>
            </div>
          </fieldset>

          <fieldset className="grid gap-4">
            <legend className="t-14 mb-1 font-medium text-fg">Monthly allowances (FCFA)</legend>
            <p className="t-12 -mt-2 text-fg-2">Paid every month on top of the base salary. Bonuses and overtime are added month by month in Payroll.</p>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {ALLOWANCES.map((a) => (
                <Field key={a.kind} label={a.label} htmlFor={`emp-allow-${a.kind}`}>
                  <Input
                    id={`emp-allow-${a.kind}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    placeholder="0"
                    className="tabular-nums"
                    value={draft.allowances[a.kind]}
                    onChange={(e) => setDraft((d) => ({ ...d, allowances: { ...d.allowances, [a.kind]: e.target.value } }))}
                    aria-invalid={!!err("allowances")}
                  />
                </Field>
              ))}
            </div>
            {err("allowances") ? (
              <p className="t-12 text-danger" role="alert">
                {err("allowances")}
              </p>
            ) : null}
          </fieldset>

          <fieldset className="grid gap-4">
            <legend className="t-14 mb-1 font-medium text-fg">Salary payment</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Paid by" htmlFor="emp-payout">
                <Select value={draft.payoutMethod} onValueChange={(v) => set("payoutMethod", v as PayoutMethod)}>
                  <SelectTrigger id="emp-payout" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYOUT_ORDER.map((m) => (
                      <SelectItem key={m} value={m}>
                        <PayoutLogo method={m} size={18} />
                        {PAYOUT_METHODS[m].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {isBatch(draft.payoutMethod) ? (
                <Field label={PAYOUT_METHODS[draft.payoutMethod].accountLabel} htmlFor="emp-payout-account" error={err("payoutAccount")}>
                  <Input
                    id="emp-payout-account"
                    className="tabular-nums"
                    inputMode={PAYOUT_METHODS[draft.payoutMethod].kind === "mobile" ? "tel" : undefined}
                    placeholder={PAYOUT_METHODS[draft.payoutMethod].placeholder}
                    value={draft.payoutAccount}
                    onChange={(e) => set("payoutAccount", e.target.value)}
                    aria-invalid={!!err("payoutAccount")}
                  />
                </Field>
              ) : (
                <p className="t-12 self-end pb-2 leading-[1.4] text-fg-2">Paid by hand, outside the batch payment files.</p>
              )}
            </div>
          </fieldset>

          <datalist id="emp-depts">
            {suggestions.departments.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
          <datalist id="emp-locations">
            {suggestions.locations.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
          <datalist id="emp-managers">
            {suggestions.managers.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>

          <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
            {showErrors && !valid ? <p className="t-12 mr-auto self-center text-danger">Check the highlighted fields.</p> : null}
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="brand">
              {employee ? "Save changes" : "Add employee"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
