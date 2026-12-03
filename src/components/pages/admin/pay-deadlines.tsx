"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { BookOpenIcon, CalendarClockIcon, DownloadIcon, InfoIcon, WalletIcon } from "lucide-react";
import { Field } from "@/components/dialogs/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatLong, formatShort, monthName } from "@/lib/dates";
import { leaveAllowanceError, leaveAllowanceList, leaveAllowanceMinimum, leaveAllowanceStatus, type LeaveAllowanceStatus } from "@/lib/leave-allowance";
import { plural } from "@/lib/leave";
import { formatMoney } from "@/lib/money";
import type { PayStatus } from "@/lib/pay-deadlines";
import { registerCsvRows, registerEntries, registerRetention, type RegisterEntry } from "@/lib/pay-register";
import { downloadCsv } from "@/lib/payroll-documents";
import type { Employee, PayrollRun, TeamRequest } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/stores/app-store";
import { Card, CardHeader, EmptyState } from "@/components/pages/shared/page-chrome";
import { dateRange, EmployeeAvatar } from "./shared";

export type Tone = "neutral" | "warning" | "success" | "danger";

const monthLabel = (month: string) => `${monthName(month + "-01")} ${month.slice(0, 4)}`;

/** A small coloured label, like the payroll status pill. */
export function TonePill({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn("t-12 inline-flex h-[22px] shrink-0 items-center rounded-[6px] border px-1.5 whitespace-nowrap", className)}
      style={{ background: `var(--status-${tone}-tint)`, borderColor: `var(--status-${tone}-border)`, color: `var(--status-${tone})` }}
    >
      {children}
    </span>
  );
}

/** A one-line note in a tinted box, like the payroll page's rules note. */
export function ToneNote({ tone, icon, children, className }: { tone: Tone; icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <p
      role="status"
      className={cn("t-12 flex items-start gap-2 rounded-lg border px-3 py-2.5 leading-[1.45] text-fg", className)}
      style={{ background: `var(--status-${tone}-tint)`, borderColor: `var(--status-${tone}-border)` }}
    >
      <span className="mt-px shrink-0 [&_svg]:size-3.5" style={{ color: `var(--status-${tone})` }}>
        {icon ?? <CalendarClockIcon />}
      </span>
      <span>{children}</span>
    </p>
  );
}

const days = (n: number) => plural(n, "day", "days");

/** "Pay by Dec 8, 2026 · art. 218, to verify" and where the month stands, with its tone. */
export function payStatusNote(s: PayStatus): { tone: Tone; text: string } {
  const by = `Pay by ${formatLong(s.deadline)} · art. 218, to verify`;
  switch (s.kind) {
    case "upcoming":
      return { tone: "neutral", text: `${by} · ${days(s.daysLeft)} left.` };
    case "due-soon":
      return { tone: "warning", text: `${by} · ${s.daysLeft === 0 ? "due today" : `${days(s.daysLeft)} left`}.` };
    case "overdue":
      return { tone: "danger", text: `${by} · ${days(s.daysOverdue)} overdue.` };
    case "paid-on-time":
      return { tone: "success", text: `Paid on time. The deadline was ${formatLong(s.deadline)} (art. 218, to verify).` };
    case "paid-late":
      return { tone: "warning", text: `Paid ${days(s.daysLate)} late, on ${formatLong(s.paidOn)}. The deadline was ${formatLong(s.deadline)} (art. 218, to verify).` };
  }
}

/** The pill for a leave allowance: Due, Due soon, Late, or Paid (late). */
export function allowancePill(s: LeaveAllowanceStatus): { tone: Tone; label: string } {
  switch (s.kind) {
    case "due":
      return { tone: "neutral", label: `Due by ${formatShort(s.due)}` };
    case "due-soon":
      return { tone: "warning", label: s.daysLeft === 0 ? "Due today" : `Due in ${days(s.daysLeft)}` };
    case "late":
      return { tone: "danger", label: "Late · leave started" };
    case "paid":
      return s.late ? { tone: "warning", label: `Paid late · ${formatShort(s.paidOn)}` } : { tone: "success", label: `Paid ${formatShort(s.paidOn)}` };
  }
}

/**
 * Leave allowances (art. 194): approved annual leave starting in the next 45 days, and leave
 * already started with nothing recorded. Tracking only: payslips don't change.
 */
export function LeaveAllowancesCard({
  requests,
  byId,
  runs,
  today,
}: {
  requests: TeamRequest[];
  byId: Map<string, Employee>;
  runs: Record<string, PayrollRun>;
  today: string;
}) {
  const [recording, setRecording] = useState<TeamRequest | null>(null);
  const rows = useMemo(
    () =>
      leaveAllowanceList(requests, today).flatMap((r) => {
        const e = byId.get(r.employeeId);
        return e ? [{ r, e, min: leaveAllowanceMinimum(e, runs, r), status: leaveAllowanceStatus(r, today) }] : [];
      }),
    [requests, byId, runs, today],
  );
  const open = rows.filter((x) => x.status.kind !== "paid").length;

  return (
    <Card>
      <CardHeader
        title="Leave allowances · art. 194, to verify"
        description={open ? `${plural(open, "allowance", "allowances")} to pay before the leave starts` : "Paid before each annual leave starts · next 45 days"}
      />
      {rows.length === 0 ? (
        <EmptyState icon={<WalletIcon />} title="Nothing due" hint="Approved annual leave in the next 45 days shows up here." />
      ) : (
        <ul className="divide-y divide-subtle">
          {rows.map(({ r, e, min, status }) => {
            const pill = allowancePill(status);
            const below = status.kind === "paid" && (r.allowanceAmount ?? 0) < min.minimum;
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                <EmployeeAvatar employee={e} />
                <span className="flex min-w-0 flex-1 basis-48 flex-col gap-1.5">
                  <Link href={`/admin/employees/${e.id}`} className="t-14 truncate text-fg hover-fine:underline">
                    {e.name}
                  </Link>
                  <span className="t-12 text-fg-2">
                    Annual leave · {dateRange(r)} · {days(min.days)}
                  </span>
                  <span className="t-12 text-fg-2 tabular-nums">
                    {status.kind === "paid" ? (
                      <>
                        Paid {formatMoney(r.allowanceAmount ?? 0)}
                        {below ? <span className="text-warning"> · below the {formatMoney(min.minimum)} minimum</span> : null}
                      </>
                    ) : (
                      <>
                        Minimum {formatMoney(min.minimum)} · due by {formatShort(status.due)}
                      </>
                    )}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 max-sm:w-full max-sm:justify-end">
                  <TonePill tone={pill.tone}>{pill.label}</TonePill>
                  {status.kind !== "paid" ? (
                    <Button size="sm" onClick={() => setRecording(r)}>
                      Record payment
                    </Button>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <RecordAllowanceDialog
        request={recording}
        employee={recording ? byId.get(recording.employeeId) : undefined}
        minimum={recording && byId.get(recording.employeeId) ? leaveAllowanceMinimum(byId.get(recording.employeeId)!, runs, recording) : null}
        today={today}
        onClose={() => setRecording(null)}
      />
    </Card>
  );
}

function RecordAllowanceDialog({
  request: r,
  employee: e,
  minimum,
  today,
  onClose,
}: {
  request: TeamRequest | null;
  employee: Employee | undefined;
  minimum: ReturnType<typeof leaveAllowanceMinimum> | null;
  today: string;
  onClose: () => void;
}) {
  const record = useAppStore((s) => s.recordLeaveAllowance);
  const [draft, setDraft] = useState({ paidOn: today, amount: "" });
  const [openFor, setOpenFor] = useState<string | null>(null);
  const key = r?.id ?? null;
  if (key !== openFor) {
    setOpenFor(key);
    if (key) setDraft({ paidOn: today, amount: String(minimum?.minimum ?? 0) });
  }
  const amount = draft.amount.trim() === "" ? Number.NaN : Number(draft.amount);
  const error = leaveAllowanceError(draft.paidOn, amount, today);
  const below = !!minimum && Number.isFinite(amount) && amount >= 0 && amount < minimum.minimum;

  return (
    <Dialog open={!!r && !!e} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="gap-5 p-5 sm:max-w-[480px]">
        {r && e && minimum ? (
          <form
            className="contents"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (error) return;
              if (record(r.id, draft.paidOn, amount)) onClose();
            }}
          >
            <DialogHeader className="gap-1.5">
              <DialogTitle className="t-16">Leave allowance · {e.name}</DialogTitle>
              <DialogDescription className="t-14 leading-[1.4]">
                Annual leave {dateRange(r)}. Pay it before the leave starts, by {formatLong(leaveAllowanceStatus(r, today).due)} (art. 194, to verify).
              </DialogDescription>
            </DialogHeader>
            <p className="t-12 leading-[1.45] text-fg-2">
              Minimum {formatMoney(minimum.minimum)}: {formatMoney(minimum.monthlyAverage)} a month on average
              {minimum.months ? ` over ${plural(minimum.months, "closed month", "closed months")}` : " (current salary, no closed month yet)"}, ÷ 30 × {days(minimum.days)}.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Paid on" htmlFor="la-date" error={draft.paidOn && error && !/amount/.test(error) ? error : null}>
                <Input id="la-date" type="date" max={today} value={draft.paidOn} onChange={(ev) => setDraft((d) => ({ ...d, paidOn: ev.target.value }))} />
              </Field>
              <Field label="Amount (FCFA)" htmlFor="la-amount" error={error && /amount/.test(error) ? error : null}>
                <Input
                  id="la-amount"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  className="tabular-nums"
                  value={draft.amount}
                  onChange={(ev) => setDraft((d) => ({ ...d, amount: ev.target.value }))}
                />
              </Field>
            </div>
            {below ? (
              <ToneNote tone="warning" icon={<InfoIcon />}>
                This is below the {formatMoney(minimum.minimum)} minimum. You can still record it.
              </ToneNote>
            ) : null}
            <p className="t-12 leading-[1.4] text-fg-2">A recorded payment is final: it goes into the pay register.</p>
            <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
              <Button type="button" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="brand" disabled={!!error}>
                Record payment
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The pay register (art. 221): every frozen payslip of validated and paid months and every leave
 * allowance paid, newest first, with its CSV export and how long it must be kept.
 */
export function PayRegisterCard({ runs, requests, people }: { runs: Record<string, PayrollRun>; requests: TeamRequest[]; people: Employee[] }) {
  const [open, setOpen] = useState(false);
  const entries = useMemo(() => registerEntries(runs, requests, people), [runs, requests, people]);
  const retention = registerRetention(entries);
  const exportCsv = () => downloadCsv("registre-des-paiements.csv", registerCsvRows(entries));

  return (
    <Card>
      <CardHeader
        title="Pay register · art. 221, to verify"
        description={
          retention
            ? `${plural(entries.length, "entry", "entries")} · last on ${formatShort(retention.lastEntry)}, ${retention.lastEntry.slice(0, 4)}`
            : "Payslips enter it when a month is validated"
        }
        actions={
          entries.length ? (
            <>
              <Button variant="ghost" size="sm" className="h-9 px-3" onClick={exportCsv}>
                <DownloadIcon /> CSV
              </Button>
              <Button variant="ghost" size="sm" className="h-9 px-3" onClick={() => setOpen(true)}>
                <BookOpenIcon /> Open
              </Button>
            </>
          ) : null
        }
      />
      <p className="t-12 px-4 py-3 leading-[1.45] text-fg-2">
        {retention ? <RetentionText keepUntil={retention.keepUntil} /> : "Kept for 10 years after the last entry (art. 221, and art. 431 by analogy, to verify)."} Show it to the
        labour inspector on request.
      </p>
      <PayRegisterDialog open={open} entries={entries} keepUntil={retention?.keepUntil ?? null} onExport={exportCsv} onClose={() => setOpen(false)} />
    </Card>
  );
}

function RetentionText({ keepUntil }: { keepUntil: string }) {
  return <>Kept for 10 years after the last entry, until {formatLong(keepUntil)} (art. 221, and art. 431 by analogy, to verify).</>;
}

function PayRegisterDialog({
  open,
  entries,
  keepUntil,
  onExport,
  onClose,
}: {
  open: boolean;
  entries: RegisterEntry[];
  keepUntil: string | null;
  onExport: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[min(820px,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-[760px]">
        <DialogHeader className="gap-1.5 border-b border-hairline p-5 pb-4 pr-12">
          <DialogTitle className="t-16">Pay register</DialogTitle>
          <DialogDescription className="t-14 leading-[1.4]">
            Every payslip of validated and paid months, and every leave allowance paid. Newest first.{" "}
            {keepUntil ? <RetentionText keepUntil={keepUntil} /> : null}
          </DialogDescription>
        </DialogHeader>
        <ul className="scroll-thin divide-y divide-subtle overflow-y-auto">
          {entries.map((x) => (
            <li key={x.id} className="flex items-center gap-3 px-5 py-2.5">
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="t-14 truncate text-fg">{x.name}</span>
                <span className="t-12 text-fg-2 tabular-nums">
                  {x.kind === "payslip" ? (
                    <>
                      Payslip · {monthLabel(x.month)} · {x.paidOn ? `paid ${formatShort(x.paidOn)}` : "validated, not paid yet"}
                      <span className="max-sm:hidden">
                        {" "}
                        · base {formatMoney(x.base)} · gross {formatMoney(x.gross)} · CNSS {formatMoney(x.cnss)} · IUTS {formatMoney(x.iuts)} · net {formatMoney(x.net)}
                        {x.advance ? ` · advance ${formatMoney(x.advance)}` : ""}
                      </span>
                    </>
                  ) : (
                    <>
                      Leave allowance · {formatShort(x.from)} – {formatLong(x.to)} · paid {formatLong(x.paidOn)}
                    </>
                  )}
                </span>
              </span>
              <span className="t-14 shrink-0 text-right text-fg tabular-nums">{formatMoney(x.kind === "payslip" ? x.toPay : x.amount)}</span>
            </li>
          ))}
        </ul>
        <DialogFooter className="m-0 border-t border-hairline bg-app px-5 py-3">
          <Button onClick={onExport} disabled={!entries.length}>
            <DownloadIcon /> Export CSV
          </Button>
          <Button variant="brand" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
