"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BanknoteIcon,
  CheckIcon,
  ChevronDownIcon,
  DownloadIcon,
  InfoIcon,
  PrinterIcon,
  RotateCcwIcon,
} from "lucide-react";
import { Field } from "@/components/dialogs/field";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { addMonths, diffDays, formatLong, monthName } from "@/lib/dates";
import { plural } from "@/lib/leave";
import { formatMoney } from "@/lib/money";
import {
  advanceSchedule,
  ALLOWANCES,
  canReopenMonth,
  canValidateMonth,
  computePayslip,
  nextMonthToValidate,
  normalizeSlip,
  payrollTotals,
  repaidBefore,
  type Payslip,
} from "@/lib/payroll";
import { cnssDeclarationRows, downloadCsv, iutsDeclarationRows, printPayslip } from "@/lib/payroll-documents";
import { LEAVE_ALLOWANCE_RULES } from "@/lib/leave-allowance";
import { judgesPay, PAY_DEADLINE_RULES, payDateError, payDeadline, payStatus } from "@/lib/pay-deadlines";
import {
  batchFileName,
  batchFileRows,
  isBatch,
  missingPayout,
  PAYOUT_METHODS,
  payoutAccount,
  payoutBatches,
  payoutError,
  type PayoutBatch,
} from "@/lib/payouts";
import { isVerified, monthEnd, payrollRulesFor, runRules, sickTiersOn, versionLabel, versionNumberAt } from "@/lib/policies";
import { verificationSentence } from "@/lib/policy-view";
import { requestsOf, sickMonth, type SickSplit } from "@/lib/sick-pay";
import { employedIn, employmentEnd, monthShare } from "@/lib/team";
import { unpaidLeaveMonth } from "@/lib/unpaid-leave";
import type { Employee, PayoutMethod, PayrollInput, PayrollRun, PolicyRules } from "@/lib/types";
import { cn } from "@/lib/utils";
import { selectWorkspaceName, useAppStore } from "@/stores/app-store";
import { Card, PageHeader, PageRoot, StatGrid, StatTile } from "@/components/pages/shared/page-chrome";
import { familyHref } from "./family";
import { PayoutLogo } from "./payout-logo";
import { LeaveAllowancesCard, PayRegisterCard, payStatusNote, ToneNote } from "./pay-deadlines";
import { EmployeeAvatar, useTeam } from "./shared";

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const monthLabel = (month: string) => `${monthName(month + "-01")} ${month.slice(0, 4)}`;
const EMPTY_INPUTS: Record<string, PayrollInput> = {};

const STATUS: Record<"draft" | PayrollRun["status"], { label: string; tone: string }> = {
  draft: { label: "Draft", tone: "neutral" },
  validated: { label: "Validated", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
};

/** "Bonus · 8 h overtime · 2 days absent" for a month's inputs. */
function inputSummary(i: PayrollInput | undefined) {
  if (!i) return "";
  const hours = (i.overtime15 ?? 0) + (i.overtime35 ?? 0);
  return [
    i.bonus ? "Bonus" : "",
    hours ? `${hours} h overtime` : "",
    i.absenceDays ? `${plural(i.absenceDays, "day", "days")} absent` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function PayrollPage() {
  const { today, everyone, byId, requests } = useTeam();
  const company = useAppStore(selectWorkspaceName);
  const runs = useAppStore((s) => s.payrollRuns);
  const allInputs = useAppStore((s) => s.payrollInputs);
  const advances = useAppStore((s) => s.advances);
  const holidays = useAppStore((s) => s.holidays);
  const policies = useAppStore((s) => s.policies);
  const validate = useAppStore((s) => s.validatePayroll);
  const reopen = useAppStore((s) => s.reopenPayroll);
  const markPaid = useAppStore((s) => s.markPayrollPaid);
  const [month, setMonth] = useState<string | null>(null);
  const [open, setOpen] = useState<Employee | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  // Validating freezes the payslips and paying can't be reopened, so both ask first
  const [confirming, setConfirming] = useState<"validate" | null>(null);
  const [paying, setPaying] = useState(false);

  const current = month ?? today.slice(0, 7);
  const run: PayrollRun | undefined = runs[current];
  const status: keyof typeof STATUS = run ? run.status : "draft";
  const inputs = allInputs[current] ?? EMPTY_INPUTS;
  // A draft month follows the rules in force on its last day; a closed month the ones it was validated with
  const monthRules = useMemo(() => (run ? runRules(policies, run) : payrollRulesFor(policies, current)), [policies, run, current]);
  const monthVersion = run ? run.rulesVersion : versionNumberAt(policies, monthEnd(current));

  // Advance instalments due this month, from what validated months already withheld.
  const advanceDue = useMemo(() => {
    const due: Record<string, number> = {};
    for (const id of new Set(advances.map((a) => a.employeeId))) {
      due[id] = advanceSchedule(
        advances.filter((a) => a.employeeId === id),
        repaidBefore(runs, id, current),
        current,
      ).due;
    }
    return due;
  }, [advances, runs, current]);

  // Sick days this month past the full-pay allowance of art. 113, from approved sick leave
  const sick = useMemo(() => {
    const by: Record<string, SickSplit> = {};
    const tiersOn = sickTiersOn(policies);
    for (const e of everyone) by[e.id] = sickMonth(requestsOf(requests, e.id), e.startDate, current, employmentEnd(e), tiersOn);
    return by;
  }, [everyone, requests, current, policies]);
  // Days of approved unpaid leave this month (art. 180, 184, 186, 109), while employed
  const unpaidLeave = useMemo(() => {
    const by: Record<string, number> = {};
    for (const e of everyone) by[e.id] = unpaidLeaveMonth(requestsOf(requests, e.id), holidays, current, e.startDate, employmentEnd(e));
    return by;
  }, [everyone, requests, holidays, current]);

  // Draft months follow today's salaries, this month's inputs, sick and unpaid leave for whoever
  // is employed that month; validated and paid months show exactly the frozen payslips.
  const lines = useMemo((): Record<string, Payslip> => {
    if (run?.lines) return Object.fromEntries(Object.entries(run.lines).map(([id, s]) => [id, normalizeSlip(s)]));
    const employed = everyone.filter((e) => employedIn(e, current));
    return Object.fromEntries(
      employed.map((e) => [e.id, computePayslip(e, inputs[e.id], advanceDue[e.id] ?? 0, monthShare(e, current), sick[e.id], unpaidLeave[e.id], monthRules.payroll)]),
    );
  }, [everyone, run, current, inputs, advanceDue, sick, unpaidLeave, monthRules]);
  // Former employees stay in the months they were paid for
  const staff = everyone.filter((e) => lines[e.id]);
  const totals = payrollTotals(staff.map((e) => lines[e.id]));
  // Months close in order: only the one after the latest closed month can be validated, and
  // only the latest can be reopened.
  const nextToValidate = nextMonthToValidate(runs);
  const canValidate = canValidateMonth(runs, current);
  const canReopen = canReopenMonth(runs, current);
  // Salaries grouped by how each person is paid: one payment file per provider
  const batches = useMemo(() => payoutBatches(staff, lines), [staff, lines]);
  const downloadBatch = (b: PayoutBatch) => downloadCsv(batchFileName(b.method, current), batchFileRows(b, current, company));
  const step = (n: number) => setMonth(addMonths(current + "-01", n).slice(0, 7));
  // Where the month's pay stands against the art. 218 deadline; months never run here only show the date
  const deadline = judgesPay(current, run, today, staff.length > 0)
    ? payStatusNote(payStatus(current, run, today))
    : { tone: "neutral" as const, text: `Pay by ${formatLong(payDeadline(current))} · art. 218, to verify.` };

  const exportPayroll = () =>
    downloadCsv(`payroll-${current}.csv`, [
      ["Employee", "CNSS number", "Base", "Allowances", "Overtime", "Bonus", "Absence", "Sick leave", "Unpaid leave", "Gross", "CNSS employee", "IUTS", "Net", "Advance", "To pay", "CNSS employer", "Employer cost"],
      ...staff.map((e) => {
        const s = lines[e.id];
        const allowances = Object.values(s.allowances).reduce((n, v) => n + (v ?? 0), 0);
        return [e.name, e.cnssNumber, s.base, allowances, s.overtime, s.bonus, -s.absence, -(s.sick?.amount ?? 0), -(s.unpaidLeave?.amount ?? 0), s.gross, s.cnssEmployee, s.iuts, s.net, s.advance, s.toPay, s.cnssEmployer, s.employerCost];
      }),
      ["Total", "", "", "", "", "", "", "", "", totals.gross, totals.cnssEmployee, totals.iuts, totals.net, totals.advance, totals.toPay, totals.cnssEmployer, totals.employerCost],
    ]);

  return (
    <PageRoot>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            Payroll · {monthLabel(current)}
            <StatusPill status={status} />
          </span>
        }
        description={
          status === "paid" && run?.paidAt
            ? `Paid on ${formatLong(run.paidAt.slice(0, 10))} · ${plural(staff.length, "employee", "employees")}${
                run.payments?.length ? ` · ${run.payments.map((x) => PAYOUT_METHODS[x.method].label).join(", ")}` : ""
              }`
            : status === "validated"
              ? `Validated on ${formatLong(run!.validatedAt.slice(0, 10))}, ready to pay`
              : !canValidate && nextToValidate
                ? `Draft · validate ${monthLabel(nextToValidate)} first: months are closed in order`
                : `Draft · ${plural(staff.length, "employee", "employees")} · open someone to add a bonus, overtime or absence`
        }
        actions={
          <>
            <Button size="icon" aria-label="Previous month" onClick={() => step(-1)}>
              <ArrowLeftIcon />
            </Button>
            <Button size="icon" aria-label="Next month" onClick={() => step(1)}>
              <ArrowRightIcon />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button>
                  <DownloadIcon /> Export <ChevronDownIcon className="opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuItem onSelect={exportPayroll}>Payroll summary (CSV)</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => downloadCsv(`declaration-cnss-${current}.csv`, cnssDeclarationRows(staff, lines, monthRules.payroll.cnss))}>
                  CNSS declaration (CSV)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => downloadCsv(`declaration-iuts-${current}.csv`, iutsDeclarationRows(staff, lines))}>
                  IUTS declaration (CSV)
                </DropdownMenuItem>
                {batches.some((b) => isBatch(b.method)) ? <DropdownMenuSeparator /> : null}
                {batches
                  .filter((b) => isBatch(b.method))
                  .map((b) => (
                    <DropdownMenuItem key={b.method} onSelect={() => downloadBatch(b)}>
                      {PAYOUT_METHODS[b.method].label} payment file (CSV)
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {status === "draft" ? (
              <Button variant="brand" disabled={!canValidate} onClick={() => setConfirming("validate")}>
                <CheckIcon /> Validate
              </Button>
            ) : status === "validated" ? (
              <>
                {canReopen ? (
                  <Button onClick={() => reopen(current)}>
                    <RotateCcwIcon /> Reopen
                  </Button>
                ) : null}
                <Button variant="brand" onClick={() => setPaying(true)}>
                  <BanknoteIcon /> Pay salaries
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 p-4 md:gap-5 md:p-5">
        <p className="t-12 flex items-start gap-2 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-tint)] px-3 py-2.5 leading-[1.45] text-fg">
          <InfoIcon className="mt-px size-3.5 shrink-0 text-[var(--status-warning)]" />
          <span>
            Base salary, allowances, overtime, bonuses, unpaid absence, sick leave past the art. 113 allowance, unpaid leave and advance repayments. {verificationSentence(monthRules)} The
            Labour Code leaves overtime rates to a regulation (art. 155). Payroll rules {versionLabel(monthVersion)} ·{" "}
            <Link href="/admin/policies/payroll" className="text-brand underline">
              see rules
            </Link>{" "}
            ·{" "}
            <button type="button" className="text-brand underline" onClick={() => setRulesOpen(true)}>
              Rules used this month
            </button>
          </span>
        </p>

        <ToneNote tone={deadline.tone}>{deadline.text}</ToneNote>

        <StatGrid>
          <StatTile icon="per-year" label="Gross payroll" value={formatMoney(totals.gross, undefined, { compact: true })} hint={formatMoney(totals.gross)} />
          <StatTile
            icon="available"
            label="Net to pay"
            value={formatMoney(totals.toPay, undefined, { compact: true })}
            hint={totals.advance ? `After ${formatMoney(totals.advance)} of advances withheld` : `To ${plural(staff.length, "employee", "employees")}`}
          />
          <StatTile
            icon="pending"
            label="Due to CNSS and tax office"
            value={formatMoney(totals.cnssEmployee + totals.cnssEmployer + totals.iuts, undefined, { compact: true })}
            hint={`CNSS ${formatMoney(totals.cnssEmployee + totals.cnssEmployer)} · IUTS ${formatMoney(totals.iuts)}`}
          />
          <StatTile icon="upcoming" label="Employer cost" value={formatMoney(totals.employerCost, undefined, { compact: true })} hint="Gross + employer CNSS" />
        </StatGrid>

        <Card className="overflow-hidden">
          <div role="row" className="flex h-10 items-center gap-3 border-b border-hairline bg-app px-4 max-md:hidden">
            <span className="t-14 min-w-0 flex-1 text-fg-2">Employee</span>
            <span className="t-14 w-36 shrink-0 text-fg-2 max-lg:hidden">Paid by</span>
            {["Gross", "CNSS 5.5%", "IUTS", "Advance", "To pay"].map((h) => (
              <span key={h} className="t-14 w-32 shrink-0 text-right text-fg-2">
                {h}
              </span>
            ))}
          </div>
          <ul className="divide-y divide-subtle">
            {staff.map((e) => {
              const s = lines[e.id];
              const extra = run ? "" : [inputSummary(inputs[e.id]), s.sick ? "Sick leave" : "", s.unpaidLeave ? "Unpaid leave" : ""].filter(Boolean).join(" · ");
              const paidBy = payoutLabel(e);
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(e)}
                    className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors duration-150 hover-fine:bg-app/70 focus-visible:bg-hover"
                  >
                    <EmployeeAvatar employee={e} />
                    <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <span className="t-14 truncate text-fg">{e.name}</span>
                      <span className="t-12 truncate text-fg-2">
                        <span className="md:hidden">Gross {formatMoney(s.gross)} · </span>
                        {e.jobTitle}
                        <span className={cn("lg:hidden", paidBy.missing && "text-warning")}> · {paidBy.label}</span>
                        {extra ? <span className="text-brand"> · {extra}</span> : null}
                      </span>
                    </span>
                    <span
                      className={cn("t-14 flex w-36 shrink-0 items-center gap-2 max-lg:hidden", paidBy.missing ? "text-warning" : "text-table")}
                      title={paidBy.title}
                    >
                      {paidBy.method ? <PayoutLogo method={paidBy.method} /> : null}
                      <span className="truncate">{paidBy.label}</span>
                    </span>
                    <Money value={s.gross} className="max-md:hidden" />
                    <Money value={-s.cnssEmployee} className="max-md:hidden" />
                    <Money value={-s.iuts} className="max-md:hidden" />
                    <Money value={-s.advance} className="max-md:hidden" />
                    <Money value={s.toPay} strong />
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex min-h-12 items-center gap-3 border-t border-hairline bg-app px-4 py-2">
            <span className="t-14 min-w-0 flex-1 text-fg">Total</span>
            <span className="w-36 shrink-0 max-lg:hidden" aria-hidden />
            <Money value={totals.gross} className="max-md:hidden" />
            <Money value={-totals.cnssEmployee} className="max-md:hidden" />
            <Money value={-totals.iuts} className="max-md:hidden" />
            <Money value={-totals.advance} className="max-md:hidden" />
            <Money value={totals.toPay} strong />
          </div>
        </Card>

        <div className="grid items-start gap-4 md:gap-5 xl:grid-cols-2">
          <LeaveAllowancesCard requests={requests} byId={byId} runs={runs} today={today} />
          <PayRegisterCard runs={runs} requests={requests} people={everyone} />
        </div>
      </div>

      <PayslipDialog
        employee={open}
        slip={open ? lines[open.id] : null}
        input={open ? inputs[open.id] : undefined}
        advanceDue={open ? (advanceDue[open.id] ?? 0) : 0}
        share={open ? monthShare(open, current) : 1}
        sick={open ? sick[open.id] : undefined}
        unpaidLeave={open ? unpaidLeave[open.id] : 0}
        rules={monthRules}
        rulesVersion={monthVersion}
        editable={status === "draft"}
        month={current}
        company={company}
        onClose={() => setOpen(null)}
      />
      <RulesDialog open={rulesOpen} rules={monthRules} rulesVersion={monthVersion} onClose={() => setRulesOpen(false)} />
      <AlertDialog open={!!confirming} onOpenChange={(v) => !v && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="t-16">Validate {monthLabel(current)} payroll?</AlertDialogTitle>
            <AlertDialogDescription className="t-14 leading-[1.4]">
              {formatMoney(totals.toPay)} to {plural(staff.length, "employee", "employees")}
              {totals.advance ? `, after ${formatMoney(totals.advance)} of advances withheld` : ""}. The payslips are frozen as they are now. You can
              reopen the month until it&rsquo;s marked as paid.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="brand" onClick={() => validate(current, lines)}>
              Validate payroll
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <PayDialog
        open={paying && status === "validated"}
        month={current}
        today={today}
        batches={batches}
        missing={missingPayout(staff, lines)}
        total={totals.toPay}
        advance={totals.advance}
        onDownload={downloadBatch}
        onClose={() => setPaying(false)}
        onPaid={(paidOn) => markPaid(current, batches.map((b) => ({ method: b.method, employees: b.lines.length, total: b.total })), paidOn)}
      />
    </PageRoot>
  );
}

/**
 * Pay a validated month: the salaries grouped by payment method, a payment file to upload for
 * each provider, then the confirmation that records the month as paid. The app prepares the
 * files; the money is sent from the provider's own business portal or the bank.
 */
function PayDialog({
  open,
  month,
  today,
  batches,
  missing,
  total,
  advance,
  onDownload,
  onClose,
  onPaid,
}: {
  open: boolean;
  month: string;
  today: string;
  batches: PayoutBatch[];
  missing: Employee[];
  total: number;
  advance: number;
  onDownload: (b: PayoutBatch) => void;
  onClose: () => void;
  /** Records the month as paid on that day; false when the store refused it */
  onPaid: (paidOn: string) => boolean;
}) {
  const [downloaded, setDownloaded] = useState<Set<string>>(new Set());
  const [paidOn, setPaidOn] = useState(today);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDownloaded(new Set());
      setPaidOn(today);
    }
  }
  const dateError = payDateError(month, paidOn, today);
  const deadline = payDeadline(month);
  const late = !dateError && paidOn > deadline ? diffDays(deadline, paidOn) : 0;
  const files = batches.filter((b) => isBatch(b.method));
  const pendingFiles = files.filter((b) => !downloaded.has(b.method)).length;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto p-5 sm:max-w-[540px]">
        <DialogHeader className="gap-1.5">
          <DialogTitle className="t-16">Pay {monthLabel(month)} salaries</DialogTitle>
          <DialogDescription className="t-14 leading-[1.4]">
            {formatMoney(total)} in all{advance ? `, after ${formatMoney(advance)} of advances withheld` : ""}. Download each payment file and
            upload it to that provider&rsquo;s bulk payment page, then mark the month as paid.
          </DialogDescription>
        </DialogHeader>

        <ul className="divide-y divide-subtle overflow-hidden rounded-lg border border-hairline">
          {batches.map((b) => (
            <li key={b.method} className="flex items-center gap-3 px-3 py-2.5">
              <PayoutLogo method={b.method} size={32} className="rounded-lg" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="t-14 text-fg">{PAYOUT_METHODS[b.method].label}</span>
                <span className="t-12 truncate text-fg-2">
                  {plural(b.lines.length, "employee", "employees")} · {b.lines.map((l) => l.employee.name.split(" ")[0]).join(", ")}
                </span>
              </span>
              <span className="t-14 shrink-0 text-right tabular-nums">{formatMoney(b.total)}</span>
              {isBatch(b.method) ? (
                <Button
                  size="sm"
                  className="h-9 w-[104px] shrink-0"
                  aria-label={`Download the ${PAYOUT_METHODS[b.method].label} payment file`}
                  onClick={() => {
                    onDownload(b);
                    setDownloaded((s) => new Set(s).add(b.method));
                  }}
                >
                  {downloaded.has(b.method) ? <CheckIcon /> : <DownloadIcon />} {downloaded.has(b.method) ? "Saved" : "File"}
                </Button>
              ) : (
                <span className="t-12 w-[104px] shrink-0 text-right text-fg-2">By hand</span>
              )}
            </li>
          ))}
        </ul>

        {missing.length ? (
          <p className="t-12 flex items-start gap-2 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-tint)] px-3 py-2.5 leading-[1.45] text-fg">
            <InfoIcon className="mt-px size-3.5 shrink-0 text-[var(--status-warning)]" />
            <span>
              {missing.map((e) => e.name).join(", ")} {missing.length === 1 ? "has" : "have"} no payment details on file, so they are
              listed under cash. Add a number in their employee file to include them in a
              payment file next month.
            </span>
          </p>
        ) : null}
        <p className="t-12 leading-[1.4] text-fg-2">
          Each file lists the number or account, the amount, the name and a reference. Providers use their own upload templates, so the column
          names may need adjusting; check the first upload against the provider&rsquo;s template.
        </p>
        <Field
          label="Paid on"
          htmlFor="pay-date"
          error={dateError}
          hint={
            late ? (
              <span className="text-warning">That&rsquo;s {plural(late, "day", "days")} after the deadline, {formatLong(deadline)} (art. 218, to verify).</span>
            ) : (
              `Pay by ${formatLong(deadline)} (art. 218, to verify).`
            )
          }
        >
          <Input id="pay-date" type="date" min={`${month}-01`} max={today} className="w-fit" value={paidOn} onChange={(ev) => setPaidOn(ev.target.value)} />
        </Field>

        <DialogFooter className="-mx-5 -mb-5 items-center bg-app px-5 py-3">
          {pendingFiles ? (
            <span className="t-12 text-fg-2 sm:mr-auto">
              {pendingFiles} {pendingFiles === 1 ? "file" : "files"} not downloaded yet
            </span>
          ) : null}
          <Button type="button" onClick={onClose}>
            Not yet
          </Button>
          <Button
            type="button"
            variant="brand"
            disabled={!!dateError}
            onClick={() => {
              if (onPaid(paidOn)) onClose();
            }}
          >
            <BanknoteIcon /> Mark as paid
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatusPill({ status }: { status: keyof typeof STATUS }) {
  const { label, tone } = STATUS[status];
  return (
    <span
      className="t-12 inline-flex h-[22px] items-center rounded-[6px] border px-1.5"
      style={{ background: `var(--status-${tone}-tint)`, borderColor: `var(--status-${tone}-border)`, color: `var(--status-${tone})` }}
    >
      {label}
    </span>
  );
}

/** How someone is paid, for the table: the method, or a flag when nothing usable is on file. */
function payoutLabel(e: Employee): { label: string; title?: string; missing: boolean; method?: PayoutMethod } {
  if (!e.payout) return { label: "Not set", title: "No payment details on file: paid by hand", missing: true };
  const { method, account } = e.payout;
  if (payoutError(method, account)) return { label: `${PAYOUT_METHODS[method].label} · check`, title: "The number or account on file isn't valid", missing: true, method };
  return { label: PAYOUT_METHODS[method].label, title: isBatch(method) ? payoutAccount(method, account) : undefined, missing: false, method };
}

function Money({ value, strong, className }: { value: number; strong?: boolean; className?: string }) {
  return (
    <span className={`t-14 w-32 shrink-0 text-right tabular-nums max-md:w-auto ${strong ? "text-fg" : "text-table"} ${className ?? ""}`}>
      {value < 0 ? "−" : ""}
      {value === 0 && !strong ? "—" : formatMoney(Math.abs(value))}
    </span>
  );
}

type InputDraft = { bonus: string; overtime15: string; overtime35: string; absenceDays: string; note: string };
const toInputDraft = (i?: PayrollInput): InputDraft => ({
  bonus: i?.bonus ? String(i.bonus) : "",
  overtime15: i?.overtime15 ? String(i.overtime15) : "",
  overtime35: i?.overtime35 ? String(i.overtime35) : "",
  absenceDays: i?.absenceDays ? String(i.absenceDays) : "",
  note: i?.note ?? "",
});
const num = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * One employee's payslip for the month. In a draft month HR can add this month's bonus,
 * overtime and unpaid absence, and the payslip updates as they type.
 */
function PayslipDialog({
  employee: e,
  slip,
  input,
  advanceDue,
  share,
  sick,
  unpaidLeave,
  rules,
  rulesVersion,
  editable,
  month,
  company,
  onClose,
}: {
  employee: Employee | null;
  slip: Payslip | null;
  input: PayrollInput | undefined;
  advanceDue: number;
  /** Part of the month they were employed */
  share: number;
  /** This month's sick days by pay (art. 113), for a draft month */
  sick: SickSplit | undefined;
  /** This month's days of approved unpaid leave, for a draft month */
  unpaidLeave: number;
  /** The month's payroll rules (policies.ts) and their version; undefined: validated before versioning */
  rules: PolicyRules;
  rulesVersion: number | undefined;
  editable: boolean;
  month: string;
  company: string;
  onClose: () => void;
}) {
  const save = useAppStore((s) => s.setPayrollInput);
  const [draft, setDraft] = useState<InputDraft>(() => toInputDraft(input));
  const [openFor, setOpenFor] = useState<string | null>(null);
  const key = e ? `${e.id}:${month}` : null;
  if (key !== openFor) {
    setOpenFor(key);
    if (key) setDraft(toInputDraft(input));
  }
  const set = (k: keyof InputDraft, v: string) => setDraft((d) => ({ ...d, [k]: v }));

  const parsed: PayrollInput = {
    bonus: num(draft.bonus) || undefined,
    overtime15: num(draft.overtime15) || undefined,
    overtime35: num(draft.overtime35) || undefined,
    absenceDays: Math.min(rules.payroll.time.daysPerMonth, num(draft.absenceDays)) || undefined,
    note: draft.note.trim() || undefined,
  };
  const s = e && slip ? (editable ? computePayslip(e, parsed, advanceDue, share, sick, unpaidLeave, rules.payroll) : slip) : null;
  const { cnss, iuts, time } = rules.payroll;
  const provisional = !isVerified(rules, "iuts");
  const changed = JSON.stringify(parsed) !== JSON.stringify(toParsed(input));

  return (
    <Dialog open={!!e} onOpenChange={(v) => !v && onClose()}>
      {/* Header and footer stay put; only the payslip between them scrolls */}
      <DialogContent className="max-h-[min(820px,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-[560px]">
        {e && s ? (
          <>
            <DialogHeader className="gap-1.5 border-b border-hairline p-5 pb-4 pr-12">
              <DialogTitle className="t-16">
                {e.name} · {monthLabel(month)}
              </DialogTitle>
              <DialogDescription className="t-14">
                {e.jobTitle} · {e.executive ? "executive" : "staff"} ·{" "}
                <Link
                  href={familyHref(e.id)}
                  target="_blank"
                  rel="noopener"
                  className="text-brand hover-fine:underline"
                  title="Dependents counted for IUTS, from the family register (opens in a new tab, so this payslip keeps your changes)"
                >
                  {plural(s.dependents ?? e.dependents, "dependent", "dependents")}
                </Link>{" "}
                · CNSS {e.cnssNumber || "—"}
              </DialogDescription>
            </DialogHeader>

            <div className="scroll-thin flex flex-col gap-3 overflow-y-auto p-5 [&>*]:shrink-0">
            {editable ? (
              <fieldset className="grid gap-3 rounded-lg border border-hairline bg-app p-3.5">
                <legend className="t-14 px-1 font-medium text-fg">This month</legend>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Bonus (FCFA)" htmlFor="pi-bonus">
                    <Input id="pi-bonus" type="number" inputMode="numeric" min={0} step={1} placeholder="0" className="tabular-nums" value={draft.bonus} onChange={(ev) => set("bonus", ev.target.value)} />
                  </Field>
                  <Field label={`Overtime +${pct(time.overtime.first)} (h)`} htmlFor="pi-ot15">
                    <Input id="pi-ot15" type="number" inputMode="decimal" min={0} step={0.5} placeholder="0" className="tabular-nums" value={draft.overtime15} onChange={(ev) => set("overtime15", ev.target.value)} />
                  </Field>
                  <Field label={`Overtime +${pct(time.overtime.beyond)} (h)`} htmlFor="pi-ot35">
                    <Input id="pi-ot35" type="number" inputMode="decimal" min={0} step={0.5} placeholder="0" className="tabular-nums" value={draft.overtime35} onChange={(ev) => set("overtime35", ev.target.value)} />
                  </Field>
                  <Field label="Unpaid days" htmlFor="pi-absence">
                    <Input
                      id="pi-absence"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={time.daysPerMonth}
                      step={0.5}
                      placeholder="0"
                      className="tabular-nums"
                      value={draft.absenceDays}
                      onChange={(ev) => set("absenceDays", ev.target.value)}
                    />
                  </Field>
                </div>
                <Field label="Note" htmlFor="pi-note">
                  <Input id="pi-note" placeholder="e.g. Q3 sales bonus" value={draft.note} onChange={(ev) => set("note", ev.target.value)} />
                </Field>
              </fieldset>
            ) : input?.note ? (
              <p className="t-14 text-fg-2">Note: {input.note}</p>
            ) : null}

            <SlipSection
              rows={[
                [s.share ? `Base salary (${pct(s.share)} of the month)` : "Base salary", formatMoney(s.base)],
                ...ALLOWANCES.filter((a) => s.allowances[a.kind]).map((a): SlipRow => [`${a.label} allowance`, formatMoney(s.allowances[a.kind]!)]),
                ...(s.overtime ? ([["Overtime", formatMoney(s.overtime)]] as SlipRow[]) : []),
                ...(s.bonus ? ([["Bonus", formatMoney(s.bonus)]] as SlipRow[]) : []),
                ...(s.absence ? ([["Unpaid absence", `− ${formatMoney(s.absence)}`]] as SlipRow[]) : []),
                ...(s.sick ? ([[sickLine(s.sick), `− ${formatMoney(s.sick.amount)}`]] as SlipRow[]) : []),
                ...(s.unpaidLeave
                  ? ([[`Unpaid leave (art. 180/184/186/109): ${plural(s.unpaidLeave.days, "day", "days")}`, `− ${formatMoney(s.unpaidLeave.amount)}`]] as SlipRow[])
                  : []),
                ["Gross salary", formatMoney(s.gross), "strong"],
              ]}
            />
            <SlipSection
              rows={[
                [`CNSS (${pct(cnss.employee)})`, `− ${formatMoney(s.cnssEmployee)}`],
                [provisional ? "IUTS withheld (provisional)" : "IUTS withheld", `− ${formatMoney(s.iuts)}`],
                ["Net salary", formatMoney(s.net), s.advance ? undefined : "strong"],
                ...(s.advance ? ([["Advance repayment", `− ${formatMoney(s.advance)}`], ["To pay", formatMoney(s.toPay), "strong"]] as SlipRow[]) : []),
              ]}
            />
            {/* The working behind the tax and what the month costs the company, on demand */}
            <details className="group rounded-lg border border-hairline">
              <summary className="t-14 flex h-9 cursor-pointer list-none items-center justify-between gap-3 px-3 text-fg-2 outline-none hover-fine:text-fg focus-visible:text-fg [&::-webkit-details-marker]:hidden">
                Tax working and employer cost
                <ChevronDownIcon className="size-3.5 transition-transform duration-150 group-open:rotate-180" />
              </summary>
              <SlipSection
                className="rounded-none border-0 border-t"
                rows={[
                  ...(s.gross > cnss.ceiling ? ([["CNSS is worked out on", `${formatMoney(cnss.ceiling)} ceiling`]] as SlipRow[]) : []),
                  ...(s.exempt ? ([["Allowances not taxed", formatMoney(s.exempt)]] as SlipRow[]) : []),
                  [`Flat deduction (${pct(e.executive ? iuts.abatement.executive : iuts.abatement.staff)} of base)`, formatMoney(s.abatement)],
                  ["Taxable income", formatMoney(s.taxable)],
                  ...(s.familyReduction ? ([["Family reduction on IUTS", `− ${formatMoney(s.familyReduction)}`]] as SlipRow[]) : []),
                  [`Employer CNSS (${pct(cnss.employer.pension + cnss.employer.family + cnss.employer.workAccidents)})`, formatMoney(s.cnssEmployer)],
                  ["Cost to the company", formatMoney(s.employerCost)],
                ]}
              />
            </details>
            <p className="t-12 text-fg-2">
              Payroll rules {versionLabel(rulesVersion)} ·{" "}
              <Link href="/admin/policies/payroll" className="text-brand hover-fine:underline">
                see rules
              </Link>
              {provisional ? " · IUTS provisional until its scale is verified" : ""}
            </p>
            </div>
            <DialogFooter className="m-0 flex-wrap gap-2 border-t border-hairline bg-app px-5 py-3">
              <Button asChild className="mr-auto max-sm:mr-0">
                <Link href={`/admin/employees/${e.id}`}>Employee file</Link>
              </Button>
              <Button onClick={() => printPayslip(e, s, month, company, rules)}>
                <PrinterIcon /> Payslip
              </Button>
              {editable ? (
                <Button
                  variant="brand"
                  onClick={() => {
                    if (changed) save(month, e.id, parsed);
                    onClose();
                  }}
                >
                  {changed ? "Save" : "Done"}
                </Button>
              ) : (
                <Button variant="brand" onClick={onClose}>
                  Done
                </Button>
              )}
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

type SlipRow = [label: string, value: string, emphasis?: "strong"];

/** "Sick leave (art. 113): 3 days at half pay, 2 unpaid" */
function sickLine(s: NonNullable<Payslip["sick"]>) {
  const parts = [s.half ? `${plural(s.half, "day", "days")} at half pay` : "", s.unpaid ? `${s.unpaid} unpaid` : ""].filter(Boolean);
  if (!s.half && s.unpaid) parts[0] = `${plural(s.unpaid, "day", "days")} unpaid`;
  return `Sick leave (art. 113): ${parts.join(", ")}`;
}

/** A compact block of payslip lines: 32px rows, the label on the left and the amount on the right. */
function SlipSection({ rows, className }: { rows: SlipRow[]; className?: string }) {
  return (
    <dl className={cn("divide-y divide-subtle overflow-hidden rounded-lg border border-hairline", className)}>
      {rows.map(([label, value, emphasis]) => (
        <div key={label} className={cn("flex min-h-8 items-center justify-between gap-4 px-3 py-1.5", emphasis && "bg-app")}>
          <dt className={cn("t-14 min-w-0", emphasis ? "font-medium text-fg" : "text-fg-2")}>{label}</dt>
          <dd className={cn("t-14 shrink-0 text-right tabular-nums", emphasis ? "font-medium text-fg" : "text-table")}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const toParsed = (i?: PayrollInput): PayrollInput => ({
  bonus: i?.bonus || undefined,
  overtime15: i?.overtime15 || undefined,
  overtime35: i?.overtime35 || undefined,
  absenceDays: i?.absenceDays || undefined,
  note: i?.note?.trim() || undefined,
});

function RulesDialog({ open, rules, rulesVersion, onClose }: { open: boolean; rules: PolicyRules; rulesVersion: number | undefined; onClose: () => void }) {
  const { cnss, iuts, time } = rules.payroll;
  const status = (block: "cnss" | "iuts" | "time") => (isVerified(rules, block) ? "confirmed" : "to verify");
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto p-5 sm:max-w-[520px]">
        <DialogHeader className="gap-1.5">
          <DialogTitle className="t-16">Payroll rules used</DialogTitle>
          <DialogDescription className="t-14">
            Burkina Faso, private sector. Payroll rules {versionLabel(rulesVersion)} ·{" "}
            <Link href="/admin/policies/payroll" className="text-brand hover-fine:underline">
              see rules
            </Link>
          </DialogDescription>
        </DialogHeader>
        <section className="grid gap-1.5">
          <h3 className="t-14 text-fg">CNSS · {status("cnss")}</h3>
          <p className="t-14 leading-[1.45] text-fg-2">
            Employee {pct(cnss.employee)}; employer {pct(cnss.employer.pension + cnss.employer.family + cnss.employer.workAccidents)} (pension{" "}
            {pct(cnss.employer.pension)}, family benefits {pct(cnss.employer.family)}, work accidents {pct(cnss.employer.workAccidents)}), on the
            whole gross salary up to {formatMoney(cnss.ceiling)} a month.
          </p>
        </section>
        <section className="grid gap-1.5">
          <h3 className="t-14 text-fg">IUTS · {status("iuts")}</h3>
          <p className="t-14 leading-[1.45] text-fg-2">
            Taxable income = gross − the exempt part of allowances − employee CNSS − a flat deduction of {pct(iuts.abatement.staff)} of base salary (
            {pct(iuts.abatement.executive)} for executives), rounded down to the hundred. Family reduction: {iuts.familyReduction.slice(1).map(pct).join(" / ")} of the
            tax for 1 / 2 / 3 / 4+ dependents. Dependents are counted from each employee&rsquo;s family register: those HR approved and
            marked &ldquo;counts for IUTS&rdquo;.
          </p>
          <ul className="t-14 grid gap-0.5 text-fg-2 tabular-nums">
            {iuts.brackets.map(([upper, rate], i) => {
              const from = i === 0 ? 0 : iuts.brackets[i - 1][0];
              return (
                <li key={i} className="flex justify-between">
                  <span>{upper === null ? `Above ${formatMoney(from ?? 0)}` : `${formatMoney(from ?? 0)} – ${formatMoney(upper)}`}</span>
                  <span>{pct(rate)}</span>
                </li>
              );
            })}
          </ul>
          <p className="t-14 leading-[1.45] text-fg-2">
            Not taxed:{" "}
            {ALLOWANCES.flatMap((a) => (a.kind === "other" ? [] : [{ ...a, r: iuts.exempt[a.kind] }]))
              .map(({ r, ...a }) => {
                return `${a.label.toLowerCase()} allowance up to ${pct(r.share)} of base salary (at most ${formatMoney(r.cap)})`;
              })
              .join("; ")}
            . Other allowances, overtime and bonuses are taxed in full.
          </p>
        </section>
        <section className="grid gap-1.5">
          <h3 className="t-14 text-fg">Overtime and absence · {status("time")}</h3>
          <p className="t-14 leading-[1.45] text-fg-2">
            Hourly rate = base salary ÷ {time.monthlyHours} hours (40-hour week). Overtime is paid at +{pct(time.overtime.first)} or +{pct(time.overtime.beyond)}. Each
            unpaid day takes off base salary ÷ {time.daysPerMonth}.
          </p>
        </section>
        <section className="grid gap-1.5">
          <h3 className="t-14 text-fg">Sick leave · art. 113, to verify</h3>
          <p className="t-14 leading-[1.45] text-fg-2">
            Approved sick leave, in calendar days. Each year, full pay then half pay for a number of 30-day months set by seniority on the first day
            off; beyond that, unpaid. A half-pay day takes off half of base salary ÷ {time.daysPerMonth}.
          </p>
        </section>
        <section className="grid gap-1.5">
          <h3 className="t-14 text-fg">Unpaid leave · art. 180, 184, 186, 109, to verify</h3>
          <p className="t-14 leading-[1.45] text-fg-2">
            Approved child care, spouse care, training or event and under-18 leave, for the days employed in the month. Child care and spouse care
            suspend the contract, so every calendar day counts, public holidays included, even where the request&rsquo;s own count leaves them out.
            Training or event and under-18 leave count as the request does (working or calendar days, public holidays left out). Each day takes off base salary ÷ {time.daysPerMonth}. Unpaid absence, sick leave and unpaid
            leave together never take off more than the month&rsquo;s base salary. Don&rsquo;t also enter these days as unpaid days.
          </p>
        </section>
        <section className="grid gap-1.5">
          <h3 className="t-14 text-fg">Pay deadline · art. 218, to verify</h3>
          <p className="t-14 leading-[1.45] text-fg-2">
            Monthly pay is made at the latest {PAY_DEADLINE_RULES.monthlyDays} days after the end of the month worked. The page warns{" "}
            {PAY_DEADLINE_RULES.soonDays} days before the deadline. Record the day the salaries were actually paid when you mark a month as paid.
          </p>
        </section>
        <section className="grid gap-1.5">
          <h3 className="t-14 text-fg">Pay register · art. 221, to verify</h3>
          <p className="t-14 leading-[1.45] text-fg-2">
            Every payslip of a validated or paid month, and every leave allowance paid, is copied into the register. It is kept like accounting
            records: 10 years after the last entry (art. 431 by analogy). Paid months can&rsquo;t be reopened and recorded payments can&rsquo;t
            be removed.
          </p>
        </section>
        <section className="grid gap-1.5">
          <h3 className="t-14 text-fg">Leave allowance · art. 194 and 215, to verify</h3>
          <p className="t-14 leading-[1.45] text-fg-2">
            Paid before annual leave starts, for the whole leave. At least the monthly average of the salary and pay elements received over the{" "}
            {LEAVE_ALLOWANCE_RULES.months} months before the leave. Elements that reimburse expenses don&rsquo;t count. Assumption, to confirm
            with an accountant: the average uses closed payslips (base, allowances, overtime, bonuses), transport is treated as an expense
            reimbursement and left out, the minimum is average ÷ {time.daysPerMonth} × calendar days of leave, and with no closed payslip the
            current salary is used. Tracking only: payslips don&rsquo;t change.
          </p>
        </section>
        <section className="grid gap-1.5">
          <h3 className="t-14 text-fg">Notice and departure · art. 75–90, to verify</h3>
          <p className="t-14 leading-[1.45] text-fg-2">
            A permanent contract (CDI) ended by one party is notified in writing, stating the reason; the notice runs from the day the letter is handed
            over (art. 75). Notice is 8 days paid by the hour or day, 1 month for staff, 3 months for managers, supervisors and technicians (art. 76).
            During it the worker gets 2 working days a week off on full pay to look for a job (art. 77). Notice not observed is owed by the party that
            ended the contract: the pay and benefits of all kinds the worker would have had for it (art. 78). Our estimate pro-rates the average pay
            over the notice (÷ {time.daysPerMonth} a day for an 8-day notice); to verify. A dismissal not in writing or without its reason owes the worker 3
            months&rsquo; pay; a resignation not in writing owes the employer 1 month (art. 84). These use the average global monthly pay over the last 6
            months, or since hire (art. 85, 88). Court damages are capped at 6 or 24 months (art. 87). Claims are time-barred 5 years after the last day
            (art. 89). Ending it less than 15 days before annual leave, or during it, adds 8 days or 1 month to the notice indemnity (art. 90).
            Assumptions, to confirm with a labour lawyer: the handover day is the first day of notice, only full weeks of notice give days off,
            transport is left out of the average, a category not set counts as staff paid by the month, and a dismissed worker who leaves early for
            a new job is owed nothing for the rest of the notice. Severance follows your collective agreement (art. 81); no amount is worked out.
          </p>
        </section>
        <section className="grid gap-1.5">
          <h3 className="t-14 text-fg">Salary advances</h3>
          <p className="t-14 leading-[1.45] text-fg-2">
            Withheld from the net salary in the instalment set on the employee file, oldest advance first, never more than the net. CNSS and IUTS are
            not affected.
          </p>
        </section>
        <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
          <Button variant="brand" onClick={onClose}>
            Got it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
