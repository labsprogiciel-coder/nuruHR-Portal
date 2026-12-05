"use client";

import Link from "next/link";
import { useMemo } from "react";
import { ArrowRightIcon, HistoryIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatLong, formatShort } from "@/lib/dates";
import { CDD_MAX_CONTRACTS, CDD_MAX_MONTHS, TRIAL_DAYS_HOURLY, TRIAL_MONTHS_STAFF, TRIAL_MONTHS_SUPERVISOR } from "@/lib/labour-code";
import { formatDays, plural } from "@/lib/leave";
import { formatMoney } from "@/lib/money";
import { NOTICE_RULES } from "@/lib/notice";
import { diffRules, latestPublished, LEGAL_SENIORITY_STEPS, stepsLabel } from "@/lib/policies";
import { domainStatus, historyEvents, policyHeadline, type ChipStatus, type PolicyDomain } from "@/lib/policy-view";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/stores/app-store";
import { Card, CardHeader, PageHeader, PageRoot } from "@/components/pages/shared/page-chrome";
import { PolicyChip, PolicyTabs, usePolicyContext } from "./policy-ui";

const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;

type DomainCard = {
  domain: PolicyDomain;
  title: string;
  description: string;
  href?: string;
  figures: [string, string][];
  note?: string;
};

export function PoliciesOverviewPage() {
  const p = usePolicyContext();
  const holidays = useAppStore((s) => s.holidays);
  const { inForce, draft, changes, today, versions } = p;

  const cards = useMemo<DomainCard[]>(() => {
    const { leave, payroll } = inForce;
    const { cnss, iuts, time } = payroll;
    const year = today.slice(0, 4);
    const thisYear = holidays.filter((h) => h.date.startsWith(year));
    const next = holidays.filter((h) => h.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
    // A published version that starts later is shown too, so its figures aren't a surprise
    const scheduled = latestPublished(versions);
    const upcoming = scheduled && scheduled.effectiveFrom > today ? diffRules(inForce, scheduled.rules) : [];
    const draftNote = (keys: (k: string) => boolean) => {
      const own = changes.filter((c) => keys(c.key));
      const later = upcoming.filter((c) => keys(c.key));
      const describe = (list: typeof own) =>
        `${list
          .slice(0, 2)
          .map((c) => `${c.label.toLowerCase()} ${c.to}`)
          .join("; ")}${list.length > 2 ? ` and ${list.length - 2} more` : ""}`;
      const notes = [
        scheduled && later.length ? `v${scheduled.version} from ${formatLong(scheduled.effectiveFrom)}: ${describe(later)}` : null,
        draft && own.length ? `Draft v${draft.version} from ${formatLong(draft.effectiveFrom)}: ${describe(own)}` : null,
      ].filter(Boolean);
      return notes.length ? notes.join(". ") : undefined;
    };
    const top = iuts.brackets[iuts.brackets.length - 1]?.[1] ?? 0;
    return [
      {
        domain: "leave",
        title: "Leave",
        description: "Days a year, seniority, sick pay",
        href: "/admin/policies/leave",
        figures: [
          ["Paid leave a year", `${formatDays(leave.annualDays)} days (${formatDays(leave.annualDays / 12)} a month)`],
          ["Carry-over at most", `${formatDays(leave.carryoverMax)} days`],
          ["Seniority", `${stepsLabel(LEGAL_SENIORITY_STEPS)}${leave.seniorityExtra.length ? `; company: ${stepsLabel(leave.seniorityExtra)}` : ""}`],
          ["Sick pay", `${leave.sickPayTiers.length} bands by service`],
        ],
        note: draftNote((k) => k.startsWith("leave.")),
      },
      {
        domain: "holidays",
        title: "Public holidays",
        description: "Dated, not versioned",
        href: "/admin/policies/holidays",
        figures: [
          [`In ${year}`, plural(thisYear.length, "holiday", "holidays")],
          ["Next", next ? `${next.name} · ${formatShort(next.date)}` : "None set"],
        ],
      },
      {
        domain: "payroll",
        title: "Payroll & tax",
        description: "CNSS and the IUTS scale",
        href: "/admin/policies/payroll",
        figures: [
          ["CNSS employee", `${pct(cnss.employee)} up to ${formatMoney(cnss.ceiling)}`],
          ["CNSS employer", pct(cnss.employer.pension + cnss.employer.family + cnss.employer.workAccidents)],
          ["IUTS scale", `${iuts.brackets.length} bands, up to ${pct(top)}`],
          ["Family reduction", iuts.familyReduction.slice(1).map(pct).join(" / ")],
        ],
        note: draftNote((k) => k.startsWith("payroll.cnss.") || (k.startsWith("payroll.iuts.") && !k.startsWith("payroll.iuts.exempt."))),
      },
      {
        domain: "allowances",
        title: "Allowances",
        description: "Tax-free part of allowances",
        href: "/admin/policies/payroll#allowances",
        figures: (["housing", "transport", "function"] as const).map((k) => [
          `${k[0].toUpperCase()}${k.slice(1)}`,
          `${pct(iuts.exempt[k].share)} of base, at most ${formatMoney(iuts.exempt[k].cap)}`,
        ]),
        note: draftNote((k) => k.startsWith("payroll.iuts.exempt.")),
      },
      {
        domain: "time",
        title: "Working time",
        description: "Hours, overtime and unpaid days",
        href: "/admin/policies/payroll#time",
        figures: [
          ["Hours a month", `${time.monthlyHours} hours`],
          ["Overtime", `+${pct(time.overtime.first)}, then +${pct(time.overtime.beyond)}`],
          ["Unpaid day", `base salary ÷ ${time.daysPerMonth}`],
        ],
        note: draftNote((k) => k.startsWith("payroll.time.")),
      },
      {
        domain: "contracts",
        title: "Contracts & probation",
        description: "Read-only · art. 48–90",
        figures: [
          ["Trial period", `${TRIAL_DAYS_HOURLY} days / ${plural(TRIAL_MONTHS_STAFF, "month", "months")} / ${TRIAL_MONTHS_SUPERVISOR} months, renewable once · art. 49`],
          ["Fixed-term", `${CDD_MAX_CONTRACTS} contracts at most, ${CDD_MAX_MONTHS / 12} years at most · art. 59, 61`],
          [
            "Notice",
            `${NOTICE_RULES.hourlyDays} days / ${plural(NOTICE_RULES.staffMonths, "month", "months")} / ${NOTICE_RULES.supervisorMonths} months · art. 76`,
          ],
        ],
        note: "Paid by the hour or day / staff / managers, supervisors and technicians.",
      },
    ];
  }, [inForce, holidays, today, changes, draft, versions]);

  const recent = useMemo(() => historyEvents(versions).slice(0, 5), [versions]);

  return (
    <PageRoot>
      <PageHeader
        title="Policies"
        description={policyHeadline(versions, today)}
        actions={
          <>
            <Button asChild>
              <Link href="/admin/policies/history">
                <HistoryIcon /> History
              </Link>
            </Button>
            {draft ? (
              <Button asChild variant="brand">
                <Link href="/admin/policies/review">{draft.status === "pending" ? "Draft waiting" : "Review draft"}</Link>
              </Button>
            ) : null}
          </>
        }
      />
      <PolicyTabs />
      <div className="grid gap-4 p-4 md:p-5">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cards.map((c) => (
            <PolicyCard key={c.domain} card={c} status={domainStatus(c.domain, inForce, changes)} />
          ))}
          <Card className="border-dashed bg-transparent">
            <CardHeader title="Company policies" description="Optional" actions={<PolicyChip status="later" label="Not available yet" />} />
            <p className="t-14 px-4 py-3 leading-[1.45] text-fg-2">
              Your own rules (remote work, expenses, code of conduct, company leave types) will come later. This version only covers what
              the Labour Code and payroll need.
            </p>
          </Card>
        </div>
        <Card>
          <CardHeader
            title="Recent changes"
            actions={
              <Button asChild size="sm" variant="ghost">
                <Link href="/admin/policies/history">
                  All history <ArrowRightIcon />
                </Link>
              </Button>
            }
          />
          {recent.length ? (
            <ul className="divide-y divide-subtle">
              {recent.map((e) => (
                <li key={e.id} className="flex items-start gap-3 px-4 py-2.5 max-sm:flex-col max-sm:gap-1">
                  <span className="t-12 w-28 shrink-0 pt-0.5 text-fg-2 tabular-nums">{formatLong(e.at.slice(0, 10))}</span>
                  <span className={cn("t-14 min-w-0 flex-1", e.kind === "declined" ? "text-danger" : "text-fg")}>{e.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="t-14 px-4 py-3 text-fg-2">No version yet: the statutory rules apply.</p>
          )}
        </Card>
      </div>
    </PageRoot>
  );
}

function PolicyCard({ card, status }: { card: DomainCard; status: ChipStatus }) {
  return (
    <Card>
      <CardHeader title={card.title} description={card.description} actions={<PolicyChip status={status} />} />
      <dl className="grid flex-1 content-start gap-2 px-4 py-3">
        {card.figures.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-3">
            <dt className="t-12 pt-px text-fg-2">{k}</dt>
            <dd className="t-14 min-w-0 text-fg tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {card.note ? <p className="t-12 border-t border-subtle px-4 py-2.5 leading-[1.4] text-fg-2">{card.note}</p> : null}
      {card.href ? (
        <Link
          href={card.href}
          className="t-14 flex items-center justify-between gap-2 border-t border-subtle px-4 py-2.5 text-brand outline-none hover-fine:bg-hover focus-visible:bg-hover"
        >
          {card.domain === "holidays" ? "Manage holidays" : card.domain === "contracts" ? "View" : "Open"}
          <ArrowRightIcon className="size-3.5" />
        </Link>
      ) : null}
    </Card>
  );
}
