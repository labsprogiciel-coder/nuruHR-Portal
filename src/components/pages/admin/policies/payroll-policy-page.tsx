"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CNSS_DECLARATION_RULES } from "@/lib/cnss-declarations";
import { LEAVE_ALLOWANCE_RULES } from "@/lib/leave-allowance";
import { formatMoney } from "@/lib/money";
import { PAY_DEADLINE_RULES } from "@/lib/pay-deadlines";
import { addBracket, fromPercent, policyHeadline, removeBracket, toPercent } from "@/lib/policy-view";
import { Card, CardHeader, PageHeader, PageRoot } from "@/components/pages/shared/page-chrome";
import { ReadOnlyRows } from "./leave-policy-page";
import {
  DraftBanner,
  EditorLayout,
  LockedValue,
  NumberInput,
  PolicyTabs,
  RuleRow,
  usePolicyContext,
  VerificationActions,
  VerificationNote,
} from "./policy-ui";

const DEPENDENTS = ["1 dependent", "2 dependents", "3 dependents", "4 or more"];
const EXEMPT = [
  { key: "housing", label: "Housing" },
  { key: "transport", label: "Transport" },
  { key: "function", label: "Function" },
] as const;

const RECORDS: [string, string, string][] = [
  ["Pay deadline", `At the latest ${PAY_DEADLINE_RULES.monthlyDays} days after the end of the month worked`, "art. 218"],
  ["Pay register", "Every payslip of a closed month, kept 10 years after the last entry", "art. 221"],
  ["Leave allowance", `Paid before annual leave, the monthly average of the last ${LEAVE_ALLOWANCE_RULES.months} months`, "art. 194, 215"],
  ["CNSS declarations", `Each hire and departure declared within ${CNSS_DECLARATION_RULES.days} days`, "art. 432"],
];

export function PayrollPolicyPage() {
  const p = usePolicyContext();
  const { shown, errors, edit, draft, changes } = p;
  const { cnss, iuts, time } = shown.payroll;
  const err = (path: string) => errors[path] ?? null;
  const changed = (test: (k: string) => boolean) => changes.some((c) => test(c.key));
  const cnssChanged = changed((k) => k.startsWith("payroll.cnss."));
  const iutsChanged = changed((k) => k.startsWith("payroll.iuts."));
  const timeChanged = changed((k) => k.startsWith("payroll.time."));

  /** A rate field shown as a percentage. */
  const rate = (path: string, value: number, label: string) => (
    <NumberInput label={label} value={toPercent(value)} suffix="%" error={err(path)} onCommit={(n) => edit(path, fromPercent(n))} />
  );

  return (
    <PageRoot>
      <PageHeader title="Payroll & tax" description={policyHeadline(p.versions, p.today)} />
      <PolicyTabs />
      <EditorLayout>
        <DraftBanner draft={draft} />

        <Card id="cnss" className="scroll-mt-4">
          <CardHeader title="CNSS" description="Social security contributions on the gross salary, up to a ceiling" actions={<VerificationActions block="cnss" label="CNSS" draftChanged={cnssChanged} />} />
          <VerificationNote block="cnss" label="CNSS" draftChanged={cnssChanged} />
          <div className="divide-y divide-subtle">
            <RuleRow title="Monthly ceiling" description="Contributions are worked out on the gross salary up to this amount." error={err("payroll.cnss.ceiling")}>
              <NumberInput label="CNSS monthly ceiling" value={cnss.ceiling} suffix="FCFA" error={err("payroll.cnss.ceiling")} onCommit={(n) => edit("payroll.cnss.ceiling", n)} />
            </RuleRow>
            <RuleRow title="Employee" error={err("payroll.cnss.employee")}>
              {rate("payroll.cnss.employee", cnss.employee, "CNSS employee rate")}
            </RuleRow>
            <RuleRow title="Employer, pension" error={err("payroll.cnss.employer.pension")}>
              {rate("payroll.cnss.employer.pension", cnss.employer.pension, "CNSS employer rate, pension")}
            </RuleRow>
            <RuleRow title="Employer, family benefits" error={err("payroll.cnss.employer.family")}>
              {rate("payroll.cnss.employer.family", cnss.employer.family, "CNSS employer rate, family benefits")}
            </RuleRow>
            <RuleRow title="Employer, work accidents" error={err("payroll.cnss.employer.workAccidents")}>
              {rate("payroll.cnss.employer.workAccidents", cnss.employer.workAccidents, "CNSS employer rate, work accidents")}
            </RuleRow>
          </div>
        </Card>

        <Card id="iuts" className="scroll-mt-4">
          <CardHeader title="IUTS scale" description="Income tax on salaries, by monthly taxable income" actions={<VerificationActions block="iuts" label="IUTS" draftChanged={iutsChanged} />} />
          <VerificationNote block="iuts" label="IUTS" draftChanged={iutsChanged} />
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse">
              <thead>
                <tr className="t-12 border-b border-subtle text-left text-fg-2">
                  <th className="px-4 py-2 font-normal">From</th>
                  <th className="px-3 py-2 font-normal">Up to</th>
                  <th className="px-3 py-2 font-normal">Rate</th>
                  <th className="w-12 px-2 py-2" aria-label="Remove" />
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {iuts.brackets.map(([upper, r], i) => {
                  const from = i === 0 ? 0 : (iuts.brackets[i - 1][0] ?? 0);
                  const last = i === iuts.brackets.length - 1;
                  const errs = [err(`payroll.iuts.brackets.${i}.0`), err(`payroll.iuts.brackets.${i}.1`)].filter(Boolean);
                  return (
                    <tr key={i} className="t-14 align-top">
                      <td className="px-4 py-2 whitespace-nowrap text-fg-2 tabular-nums">
                        <span className="inline-flex h-9 items-center max-md:h-10">{formatMoney(from)}</span>
                        {errs.length ? <p className="t-12 mt-1.5 max-w-[16em] whitespace-normal text-danger">{errs.join(" ")}</p> : null}
                      </td>
                      <td className="px-3 py-2">
                        {last ? (
                          <span className="t-14 inline-flex h-9 items-center text-fg-2 max-md:h-10">No upper bound</span>
                        ) : (
                          <NumberInput
                            label={`IUTS band ${i + 1}: up to`}
                            value={upper}
                            suffix="FCFA"
                            error={err(`payroll.iuts.brackets.${i}.0`)}
                            onCommit={(n) => edit(`payroll.iuts.brackets.${i}.0`, n)}
                          />
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <NumberInput
                          label={`IUTS band ${i + 1}: rate`}
                          value={toPercent(r)}
                          suffix="%"
                          error={err(`payroll.iuts.brackets.${i}.1`)}
                          onCommit={(n) => edit(`payroll.iuts.brackets.${i}.1`, fromPercent(n))}
                        />
                      </td>
                      <td className="px-2 py-2">
                        {iuts.brackets.length > 1 ? (
                          <Button variant="ghost" size="icon-sm" aria-label={`Remove IUTS band ${i + 1}`} onClick={() => edit("payroll.iuts.brackets", removeBracket(iuts.brackets, i))}>
                            <Trash2Icon />
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {err("payroll.iuts.brackets") ? <p className="t-12 px-4 pb-2 text-danger">{err("payroll.iuts.brackets")}</p> : null}
          <div className="border-t border-subtle px-4 py-2.5">
            <Button size="sm" className="max-md:h-10" onClick={() => edit("payroll.iuts.brackets", addBracket(iuts.brackets))}>
              <PlusIcon /> Add a band
            </Button>
          </div>
          <div className="divide-y divide-subtle border-t border-subtle">
            <RuleRow title="Flat deduction, staff" description="Taken off the base salary before the scale" error={err("payroll.iuts.abatement.staff")}>
              {rate("payroll.iuts.abatement.staff", iuts.abatement.staff, "IUTS flat deduction, staff")}
            </RuleRow>
            <RuleRow title="Flat deduction, executives" error={err("payroll.iuts.abatement.executive")}>
              {rate("payroll.iuts.abatement.executive", iuts.abatement.executive, "IUTS flat deduction, executives")}
            </RuleRow>
          </div>
        </Card>

        <Card>
          <CardHeader title="Family reduction" description="Share of the tax taken off, by dependents counted for IUTS · CGI art. 113" />
          <div className="divide-y divide-subtle">
            <RuleRow title="No dependents">
              <LockedValue title="No dependents, no reduction">0%</LockedValue>
            </RuleRow>
            {DEPENDENTS.map((label, j) => {
              const i = j + 1;
              return (
                <RuleRow key={label} title={label} error={err(`payroll.iuts.familyReduction.${i}`)}>
                  {rate(`payroll.iuts.familyReduction.${i}`, iuts.familyReduction[i] ?? 0, `Family reduction, ${label}`)}
                </RuleRow>
              );
            })}
          </div>
        </Card>

        <Card id="allowances" className="scroll-mt-4">
          <CardHeader title="Tax-free allowances" description="A share of the base salary, within a monthly cap" />
          <div className="divide-y divide-subtle">
            {EXEMPT.map(({ key, label }) => {
              const e = iuts.exempt[key];
              const share = `payroll.iuts.exempt.${key}.share`;
              const cap = `payroll.iuts.exempt.${key}.cap`;
              return (
                <RuleRow key={key} title={label} error={err(share) ?? err(cap)}>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    {rate(share, e.share, `${label} allowance, share of base salary`)}
                    <span className="t-14 text-fg-2">at most</span>
                    <NumberInput label={`${label} allowance, monthly cap`} value={e.cap} suffix="FCFA" error={err(cap)} onCommit={(n) => edit(cap, n)} />
                  </span>
                </RuleRow>
              );
            })}
          </div>
        </Card>

        <Card id="time" className="scroll-mt-4">
          <CardHeader title="Working time & overtime" description="The hourly rate and overtime premiums" actions={<VerificationActions block="time" label="working time" draftChanged={timeChanged} />} />
          <VerificationNote block="time" label="working time" draftChanged={timeChanged} />
          <div className="divide-y divide-subtle">
            <RuleRow title="Hours a month" description="Hourly rate = base salary ÷ these hours (40-hour week)" error={err("payroll.time.monthlyHours")}>
              <NumberInput label="Hours a month" value={time.monthlyHours} suffix="hours" error={err("payroll.time.monthlyHours")} onCommit={(n) => edit("payroll.time.monthlyHours", n)} />
            </RuleRow>
            <RuleRow title="Overtime, first hours" error={err("payroll.time.overtime.first")}>
              {rate("payroll.time.overtime.first", time.overtime.first, "Overtime premium, first hours")}
            </RuleRow>
            <RuleRow title="Overtime, beyond" error={err("payroll.time.overtime.beyond")}>
              {rate("payroll.time.overtime.beyond", time.overtime.beyond, "Overtime premium, beyond")}
            </RuleRow>
            <RuleRow title="Days a month" description="Unpaid and sick days are priced at base salary ÷ this, everywhere. Not a policy setting.">
              <LockedValue title="Not a policy setting">{time.daysPerMonth} days</LockedValue>
            </RuleRow>
          </div>
        </Card>

        <Card>
          <CardHeader title="Pay dates & records" description="Read-only · set by the Labour Code and the CNSS, to verify" />
          <ReadOnlyRows rows={RECORDS} />
        </Card>
      </EditorLayout>
    </PageRoot>
  );
}
