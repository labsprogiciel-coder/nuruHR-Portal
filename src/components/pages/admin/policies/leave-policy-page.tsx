"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CHILD_CARE_MONTHS,
  COUNTED_IN,
  DEDUCTED,
  FAMILY_EVENT_DAYS,
  MATERNITY_WEEKS,
  SICK_PAY_TIERS,
  SPOUSE_CARE_MONTHS,
  STATUTORY_ANNUAL_DAYS,
  TRAINING_EVENT_DAYS,
  UNDER_18_UNPAID_DAYS,
  YOUNG_MOTHER_AGE_LIMIT,
  YOUNG_MOTHER_DAYS_PER_CHILD,
} from "@/lib/labour-code";
import { formatDays } from "@/lib/leave";
import { bandLabel, LEGAL_SENIORITY_STEPS, POLICY_LIMITS } from "@/lib/policies";
import { policyHeadline } from "@/lib/policy-view";
import type { LeaveType, SeniorityStep } from "@/lib/types";
import { Card, CardHeader, PageHeader, PageRoot } from "@/components/pages/shared/page-chrome";
import { DraftBanner, EditorLayout, LockedValue, NumberInput, PolicyChip, PolicyTabs, RuleRow, usePolicyContext } from "./policy-ui";

/** The leave types, how each is counted and the article it rests on. Read-only. */
const LEAVE_TYPES: { type: LeaveType; article: string; note: string }[] = [
  { type: "Annual leave", article: "art. 180", note: "From the yearly allowance" },
  { type: "Half-day leave", article: "art. 180", note: "From the yearly allowance" },
  { type: "Personal", article: "art. 180", note: "From the yearly allowance" },
  { type: "Sick", article: "art. 113", note: "Paid by the sick-pay bands" },
  { type: "Family event", article: "art. 183", note: `Free up to ${FAMILY_EVENT_DAYS} working days a year` },
  { type: "Maternity", article: "art. 169", note: `${MATERNITY_WEEKS} weeks` },
  { type: "Child care", article: "art. 184", note: "Unpaid" },
  { type: "Spouse care", article: "art. 109", note: "Unpaid" },
  { type: "Training or event", article: "art. 186", note: "Unpaid" },
  { type: "Under-18 leave", article: "art. 180", note: "Unpaid" },
];

const UNPAID: [string, string, string][] = [
  ["Child care", `${CHILD_CARE_MONTHS} months, renewable once; a year if the child is seriously ill`, "art. 184"],
  ["Spouse care", `${SPOUSE_CARE_MONTHS} months, renewable once`, "art. 109"],
  ["Training or event", `${TRAINING_EVENT_DAYS} working days a year`, "art. 186"],
  ["Under-18 leave", `${UNDER_18_UNPAID_DAYS} calendar days a year, on top of paid leave`, "art. 180"],
];

export function LeavePolicyPage() {
  const p = usePolicyContext();
  const { shown, errors, edit, draft, changes } = p;
  const leave = shown.leave;
  const err = (path: string) => errors[path] ?? null;
  const changed = (prefix: string) => changes.some((c) => c.key.startsWith(prefix));

  const setSteps = (steps: SeniorityStep[]) => edit("leave.seniorityExtra", steps);
  const nextStepYears = () => {
    const used = new Set([...leave.seniorityExtra, ...LEGAL_SENIORITY_STEPS].map((s) => s.years));
    for (const y of [10, 15, 5, 12, 18, 22, 28, 35]) if (!used.has(y)) return y;
    return Math.min(POLICY_LIMITS.seniorityYears.max, Math.max(0, ...leave.seniorityExtra.map((s) => s.years)) + 1);
  };

  return (
    <PageRoot>
      <PageHeader title="Leave policy" description={policyHeadline(p.versions, p.today)} />
      <PolicyTabs />
      <EditorLayout>
        <DraftBanner draft={draft} />

        <Card>
          <CardHeader
            title="Paid leave"
            description="art. 180 · at least 30 calendar days a year"
            actions={changed("leave.annualDays") || changed("leave.carryoverMax") ? <PolicyChip status="draft" /> : null}
          />
          <div className="divide-y divide-subtle">
            <RuleRow
              title="Days a year"
              htmlFor="pol-annual"
              description={`Earned each month: ${formatDays(leave.annualDays / 12)} days. The Labour Code sets at least ${STATUTORY_ANNUAL_DAYS}.`}
              error={err("leave.annualDays")}
            >
              <NumberInput id="pol-annual" value={leave.annualDays} suffix="days" error={err("leave.annualDays")} onCommit={(n) => edit("leave.annualDays", n)} />
            </RuleRow>
            <RuleRow
              title="Carry-over at most"
              htmlFor="pol-carry"
              description="The most unused days an employee can bring into the next year. Set on each employee file, within this cap."
              error={err("leave.carryoverMax")}
            >
              <NumberInput id="pol-carry" value={leave.carryoverMax} suffix="days" error={err("leave.carryoverMax")} onCommit={(n) => edit("leave.carryoverMax", n)} />
            </RuleRow>
            <RuleRow
              title="Young mothers"
              description={`+${YOUNG_MOTHER_DAYS_PER_CHILD} days per child for women under ${YOUNG_MOTHER_AGE_LIMIT} · art. 182`}
            >
              <LockedValue>+{YOUNG_MOTHER_DAYS_PER_CHILD} per child</LockedValue>
            </RuleRow>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Seniority"
            description="art. 181 · the larger bonus reached applies, not the sum"
            actions={changed("leave.seniorityExtra") ? <PolicyChip status="draft" /> : null}
          />
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse">
              <thead>
                <tr className="t-12 border-b border-subtle text-left text-fg-2">
                  <th className="px-4 py-2 font-normal">After</th>
                  <th className="px-3 py-2 font-normal">Extra days</th>
                  <th className="px-3 py-2 font-normal">Source</th>
                  <th className="w-12 px-2 py-2" aria-label="Remove" />
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {LEGAL_SENIORITY_STEPS.map((s) => (
                  <tr key={`legal-${s.years}`} className="t-14">
                    <td className="px-4 py-2.5">
                      <LockedValue>{s.years} years</LockedValue>
                    </td>
                    <td className="px-3 py-2.5 text-fg-2 tabular-nums">+{s.days} days</td>
                    <td className="px-3 py-2.5 text-fg-2">Labour Code</td>
                    <td />
                  </tr>
                ))}
                {leave.seniorityExtra.map((s, i) => (
                  <tr key={`company-${i}`} className="t-14 align-top">
                    <td className="px-4 py-2">
                      <NumberInput
                        label={`Company step ${i + 1}: years`}
                        value={s.years}
                        suffix="years"
                        error={err(`leave.seniorityExtra.${i}.years`)}
                        onCommit={(n) => setSteps(leave.seniorityExtra.map((x, j) => (j === i ? { ...x, years: n } : x)))}
                      />
                      {err(`leave.seniorityExtra.${i}.years`) ? <p className="t-12 mt-1.5 max-w-[16em] text-danger">{err(`leave.seniorityExtra.${i}.years`)}</p> : null}
                    </td>
                    <td className="px-3 py-2">
                      <NumberInput
                        label={`Company step ${i + 1}: extra days`}
                        value={s.days}
                        suffix="days"
                        error={err(`leave.seniorityExtra.${i}.days`)}
                        onCommit={(n) => setSteps(leave.seniorityExtra.map((x, j) => (j === i ? { ...x, days: n } : x)))}
                      />
                      {err(`leave.seniorityExtra.${i}.days`) ? <p className="t-12 mt-1.5 max-w-[16em] text-danger">{err(`leave.seniorityExtra.${i}.days`)}</p> : null}
                    </td>
                    <td className="px-3 py-2 text-fg-2">
                      <span className="inline-flex h-9 items-center max-md:h-10">Company</span>
                    </td>
                    <td className="px-2 py-2">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove the step after ${s.years} years`}
                        onClick={() => setSteps(leave.seniorityExtra.filter((_, j) => j !== i))}
                      >
                        <Trash2Icon />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-subtle px-4 py-2.5">
            <Button size="sm" onClick={() => setSteps([...leave.seniorityExtra, { years: nextStepYears(), days: 1 }])} className="max-md:h-10">
              <PlusIcon /> Add a company step
            </Button>
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Sick pay"
            description="art. 113 · by service on the first day off"
            actions={changed("leave.sickPayTiers") ? <PolicyChip status="draft" /> : null}
          />
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse">
              <thead>
                <tr className="t-12 border-b border-subtle text-left text-fg-2">
                  <th className="px-4 py-2 font-normal">Service</th>
                  <th className="px-3 py-2 font-normal">Full pay</th>
                  <th className="px-3 py-2 font-normal">Half pay</th>
                  <th className="px-4 py-2 font-normal">Legal minimum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {SICK_PAY_TIERS.map((legal, i) => {
                  const t = leave.sickPayTiers[i] ?? legal;
                  const errs = [err(`leave.sickPayTiers.${i}.fullMonths`), err(`leave.sickPayTiers.${i}.halfMonths`), err(`leave.sickPayTiers.${i}`)].filter(Boolean);
                  return (
                    <tr key={i} className="t-14 align-top">
                      <td className="px-4 py-2 whitespace-nowrap text-fg">
                        <span className="inline-flex h-9 items-center max-md:h-10">{bandLabel(legal)}</span>
                        {errs.length ? <p className="t-12 mt-1.5 max-w-[18em] whitespace-normal text-danger">{errs.join(" ")}</p> : null}
                      </td>
                      <td className="px-3 py-2">
                        <NumberInput
                          label={`${bandLabel(legal)}: months on full pay`}
                          value={t.fullMonths}
                          suffix="mo."
                          error={err(`leave.sickPayTiers.${i}.fullMonths`)}
                          onCommit={(n) => edit(`leave.sickPayTiers.${i}.fullMonths`, n)}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <NumberInput
                          label={`${bandLabel(legal)}: months on half pay`}
                          value={t.halfMonths}
                          suffix="mo."
                          error={err(`leave.sickPayTiers.${i}.halfMonths`)}
                          onCommit={(n) => edit(`leave.sickPayTiers.${i}.halfMonths`, n)}
                        />
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap text-fg-2 tabular-nums">
                        <span className="inline-flex h-9 items-center max-md:h-10">
                          {legal.fullMonths} full + {legal.halfMonths} half
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <CardHeader title="Unpaid leave" description="Read-only · payroll takes the days off the salary" />
          <ReadOnlyRows rows={UNPAID} />
        </Card>

        <Card>
          <CardHeader title="Leave types" description="Read-only · company leave types aren't available yet" />
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse">
              <thead>
                <tr className="t-12 border-b border-subtle text-left text-fg-2">
                  <th className="px-4 py-2 font-normal">Type</th>
                  <th className="px-3 py-2 font-normal">Counted in</th>
                  <th className="px-3 py-2 font-normal">From the allowance</th>
                  <th className="px-4 py-2 font-normal">Basis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-subtle">
                {LEAVE_TYPES.map((t) => (
                  <tr key={t.type} className="t-14">
                    <td className="px-4 py-2.5 text-fg">{t.type}</td>
                    <td className="px-3 py-2.5 text-fg-2">{COUNTED_IN[t.type] === "calendar" ? "Calendar days" : "Working days"}</td>
                    <td className="px-3 py-2.5 text-fg-2">{DEDUCTED[t.type] ? "Yes" : t.note}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-fg-2">{t.article}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </EditorLayout>
    </PageRoot>
  );
}

/** Label, value and article rows that can't be edited. */
export function ReadOnlyRows({ rows }: { rows: [label: string, value: string, article: string][] }) {
  return (
    <dl className="divide-y divide-subtle">
      {rows.map(([label, value, article]) => (
        <div key={label} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:gap-4">
          <dt className="t-14 text-fg">{label}</dt>
          <dd className="t-14 text-fg-2">{value}</dd>
          <dd className="t-14 whitespace-nowrap text-fg-2 max-sm:t-12">{article}</dd>
        </div>
      ))}
    </dl>
  );
}
