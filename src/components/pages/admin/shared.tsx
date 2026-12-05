"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CheckIcon, XIcon } from "lucide-react";
import { Field } from "@/components/dialogs/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatLong, formatShort, formatTimeRange } from "@/lib/dates";
import { birthCheck, CDD_MAX_CONTRACTS, DEDUCTED, FAMILY_EVENT_DAYS, fixedTermAtLimit, fixedTermCount, MATERNITY_WEEKS } from "@/lib/labour-code";
import { formatDays, LEAVE_COLORS, type LeaveStats } from "@/lib/leave";
import { allRequests, employeeLeaveStats, employees as withProfile, isCurrent } from "@/lib/team";
import type { Employee, TeamRequest } from "@/lib/types";
import { childCareCheck, isUnpaid } from "@/lib/unpaid-leave";
import { cn } from "@/lib/utils";
import { useToday } from "@/hooks/use-today";
import { useAppStore } from "@/stores/app-store";
import { StatusBadge } from "@/components/time-off/status-badge";

/**
 * The team, every leave request, and each employee's balance, recomputed only when data changes.
 * `employees` is who works here today; `everyone` adds former employees, whose files stay
 * reachable (byId covers both).
 */
export function useTeam() {
  const today = useToday();
  const team = useAppStore((s) => s.team);
  const teamRequests = useAppStore((s) => s.teamRequests);
  const requests = useAppStore((s) => s.requests);
  const profile = useAppStore((s) => s.profile);
  const settings = useAppStore((s) => s.settings);
  const holidays = useAppStore((s) => s.holidays);
  const dependents = useAppStore((s) => s.dependents);
  const policies = useAppStore((s) => s.policies);

  return useMemo(() => {
    const state = { team, teamRequests, requests, profile, settings, holidays, dependents, policies };
    const everyone = withProfile(state);
    const employees = everyone.filter((e) => isCurrent(e, today));
    const byId = new Map(everyone.map((e) => [e.id, e]));
    const stats = new Map<string, LeaveStats>(everyone.map((e) => [e.id, employeeLeaveStats(e, state, today)]));
    return { today, employees, everyone, byId, stats, requests: allRequests(state) };
  }, [team, teamRequests, requests, profile, settings, holidays, dependents, policies, today]);
}

/** Initials tile, in the same style as the account menu. */
export function EmployeeAvatar({ employee, className }: { employee: Pick<Employee, "initials">; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-brand-tint font-inter text-[13px] leading-none font-semibold tracking-[-0.2px] text-brand",
        className,
      )}
    >
      {employee.initials}
    </span>
  );
}

/**
 * CDI / CDD / Apprentice / Intern, with the end date when the contract has one. A CDD reads
 * "Fixed-term · 2/3" (contracts counted under art. 59), amber once one more would pass the limit.
 */
export function ContractBadge({ employee, className }: { employee: Pick<Employee, "contract" | "contractEnd" | "fixedTerms">; className?: string }) {
  const cdd = employee.contract === "CDD";
  const atLimit = cdd && fixedTermAtLimit(employee.fixedTerms);
  const count = fixedTermCount(employee.fixedTerms);
  const amber = cdd ? atLimit : employee.contract !== "CDI";
  return (
    <span
      title={
        !atLimit
          ? undefined
          : count.contracts >= CDD_MAX_CONTRACTS
            ? "Another fixed-term contract or renewal would make it permanent (art. 59)"
            : "Another renewal would make it permanent (art. 59)"
      }
      className={cn(
        "t-12 inline-flex h-[22px] shrink-0 items-center gap-1 rounded-[6px] border px-1.5 whitespace-nowrap",
        amber ? "border-[var(--status-warning-border)] bg-[var(--status-warning-tint)] text-[var(--status-warning)]" : "border-hairline bg-app text-fg-2",
        className,
      )}
    >
      {cdd ? `Fixed-term · ${count.contracts}/${CDD_MAX_CONTRACTS}` : employee.contract}
      {employee.contractEnd ? <span className="opacity-80">· until {formatShort(employee.contractEnd)}</span> : null}
    </span>
  );
}

export function dateRange(r: Pick<TeamRequest, "from" | "to">) {
  return r.from === r.to ? formatLong(r.from) : `${formatShort(r.from)} – ${formatShort(r.to)}, ${r.to.slice(0, 4)}`;
}

/** "Not deducted · 14 weeks", plus " + 2 weeks" when extended for a certified illness. */
export function maternityNote(r: Pick<TeamRequest, "extensionWeeks">) {
  const ext = r.extensionWeeks ?? 0;
  return `Not deducted · ${MATERNITY_WEEKS} weeks${ext ? ` + ${ext} ${ext === 1 ? "week" : "weeks"}` : ""}`;
}

/** What approving this request does to the employee's balance, per the Labour Code. */
export function balanceNote(r: TeamRequest, stats: LeaveStats | undefined) {
  if (r.type === "Sick") return "Not deducted · needs a medical certificate";
  if (r.type === "Maternity") return maternityNote(r);
  if (isUnpaid(r.type)) {
    // The notice is measured from when it was sent (art. 184); the other limits were checked then
    const late = r.type === "Child care" && !!childCareCheck(r, [], r.submittedAt.slice(0, 10)).warning;
    return `Unpaid · not deducted${late ? " · asked less than a month ahead (art. 184)" : ""}`;
  }
  if (!stats) return null;
  // Pending requests are already counted in the stats, so these are the figures after approval.
  if (r.type === "Family event") {
    return `Free up to ${FAMILY_EVENT_DAYS} days a year · ${formatDays(stats.familyLeft)} left after this, ${formatDays(stats.available)} annual days left`;
  }
  if (!DEDUCTED[r.type]) return null;
  return `${formatDays(stats.available)} days left after this`;
}

/**
 * One request in an approval list: who, what, when, the effect on their balance, and
 * approve / decline buttons while it's pending (the status badge once it's decided).
 */
export function ApprovalRow({
  request: r,
  employee,
  stats,
  showEmployee = true,
}: {
  request: TeamRequest;
  employee: Employee | undefined;
  stats: LeaveStats | undefined;
  showEmployee?: boolean;
}) {
  const review = useAppStore((s) => s.reviewRequest);
  const note = r.status === "pending" ? balanceNote(r, stats) : null;
  const [declining, setDeclining] = useState(false);
  const [viewing, setViewing] = useState(false);

  return (
    <li className="flex items-start gap-3 px-4 py-3 max-md:flex-wrap">
      {showEmployee && employee ? <EmployeeAvatar employee={employee} /> : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {showEmployee && employee ? (
            <Link href={`/admin/employees/${employee.id}`} className="t-14 truncate text-fg hover-fine:underline">
              {employee.name}
            </Link>
          ) : null}
          <span className="t-14 inline-flex items-center gap-1.5 text-fg-2">
            <span className="size-2 rounded-full" style={{ background: `var(--event-${LEAVE_COLORS[r.type]}-fg)` }} />
            {r.type}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setViewing(true)}
          aria-label={`View ${employee?.name ? `${employee.name}’s ` : ""}${r.type} request`}
          className="t-14 w-fit max-w-full text-left text-table outline-none hover-fine:underline focus-visible:underline"
        >
          {dateRange(r)} · {r.duration}
        </button>
        {r.notes ? <p className="t-12 line-clamp-2 leading-[1.4] text-fg-2">{r.notes}</p> : null}
        {note ? <p className="t-12 text-fg-2">{note}</p> : null}
        {r.status === "declined" && r.declineReason ? <p className="t-12 leading-[1.4] text-fg-2">Declined: {r.declineReason}</p> : null}
      </div>
      {r.status === "pending" ? (
        <div className="flex shrink-0 items-center gap-2 max-md:w-full max-md:[&>*]:h-10 max-md:[&>*]:flex-1">
          <Button size="sm" onClick={() => setDeclining(true)} aria-label={`Decline ${employee?.name ?? ""} ${r.type}`}>
            <XIcon /> Decline
          </Button>
          <Button size="sm" variant="brand" onClick={() => review(r.id, "approved")} aria-label={`Approve ${employee?.name ?? ""} ${r.type}`}>
            <CheckIcon /> Approve
          </Button>
        </div>
      ) : (
        <StatusBadge status={r.status} />
      )}
      <TeamRequestDialog
        open={viewing}
        request={r}
        employee={employee}
        balance={note}
        onClose={() => setViewing(false)}
        onApprove={() => review(r.id, "approved")}
        onDecline={() => setDeclining(true)}
      />
      <DeclineDialog
        open={declining}
        who={employee?.name}
        what={`${r.type} · ${dateRange(r)} · ${r.duration}`}
        onClose={() => setDeclining(false)}
        onDecline={(reason) => review(r.id, "declined", reason)}
      />
    </li>
  );
}

/**
 * A colleague's request in full, for HR: the whole note, exact dates and hours, when it was
 * sent, the effect on their balance and, once decided, the reason given.
 */
export function TeamRequestDialog({
  open,
  request: r,
  employee,
  balance,
  onClose,
  onApprove,
  onDecline,
}: {
  open: boolean;
  request: TeamRequest;
  employee: Employee | undefined;
  balance: string | null;
  onClose: () => void;
  onApprove: () => void;
  onDecline: () => void;
}) {
  const timeFormat = useAppStore((s) => s.settings.timeFormat);
  const rows: [string, React.ReactNode][] = [
    ["Leave type", r.type],
    ["Duration", r.duration],
    ["From", formatLong(r.from)],
    ["To", formatLong(r.to)],
    ...(!r.allDay && r.start !== undefined && r.end !== undefined ? ([["Hours", formatTimeRange(r.start, r.end, timeFormat)]] as [string, React.ReactNode][]) : []),
    ...(r.type === "Maternity"
      ? ([
          ["Due date", r.dueDate ? formatLong(r.dueDate) : "Not given"],
          ...(r.lateStartCertified ? [["Later start", "Doctor’s certificate (art. 169)"]] : []),
          ...(r.extensionWeeks ? [["Extension", `${r.extensionWeeks} ${r.extensionWeeks === 1 ? "week" : "weeks"} · certified illness`]] : []),
          ...(r.birthDate ? [["Birth", formatLong(r.birthDate)]] : []),
        ] as [string, React.ReactNode][])
      : []),
    ...(r.type === "Child care" && r.seriousIllness ? ([["Child", "Seriously ill · up to 1 year, no notice (art. 184)"]] as [string, React.ReactNode][]) : []),
    ["Submitted", formatLong(r.submittedAt.slice(0, 10))],
    ...(balance ? ([["Balance", balance]] as [string, React.ReactNode][]) : []),
    ...(r.status === "declined" && r.declineReason ? ([["Reason given", r.declineReason]] as [string, React.ReactNode][]) : []),
  ];
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="gap-5 p-5 sm:max-w-[460px]">
        <DialogHeader className="gap-3">
          <StatusBadge status={r.status} className="self-start" />
          <DialogTitle className="t-16 leading-[1.3]">
            {employee ? `${employee.name} · ` : ""}
            {r.type}
          </DialogTitle>
          <DialogDescription className="t-14 leading-[1.45] whitespace-pre-wrap text-fg-2">{r.notes || "No note was added."}</DialogDescription>
        </DialogHeader>
        <dl className="grid gap-3">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-start justify-between gap-4">
              <dt className="t-14 shrink-0 text-fg-2">{k}</dt>
              <dd className="t-14 text-right text-pretty text-table">{v}</dd>
            </div>
          ))}
        </dl>
        {r.type === "Maternity" && r.status === "approved" ? <BirthSection request={r} /> : null}
        <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
          {employee ? (
            <Button asChild className="sm:mr-auto">
              <Link href={`/admin/employees/${employee.id}`}>Open their file</Link>
            </Button>
          ) : null}
          {r.status === "pending" ? (
            <>
              <Button
                type="button"
                onClick={() => {
                  onClose();
                  onDecline();
                }}
              >
                <XIcon /> Decline
              </Button>
              <Button
                type="button"
                variant="brand"
                onClick={() => {
                  onApprove();
                  onClose();
                }}
              >
                <CheckIcon /> Approve
              </Button>
            </>
          ) : (
            <Button type="button" onClick={onClose}>
              Close
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * On an approved maternity leave: HR records the birth, then sees what it means for the end of
 * the leave (art. 169 al. 3, art. 171), as information, with a button to set the end.
 */
function BirthSection({ request: r }: { request: TeamRequest }) {
  const update = useAppStore((s) => s.updateMaternity);
  const today = useToday();
  const [date, setDate] = useState(r.birthDate ?? "");
  const check = birthCheck(r);
  // A birth before the leave starts is the early birth art. 169 al. 3 covers: record it, and flag it
  const beforeStart = !!date && date < r.from;
  return (
    <section aria-label="Birth" className="grid gap-3 rounded-lg border border-hairline bg-app p-3.5">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (date) update(r.id, { birthDate: date });
        }}
      >
        <Field label="Date of birth" htmlFor={`birth-${r.id}`} className="min-w-40 flex-1">
          <Input id={`birth-${r.id}`} type="date" max={today} value={date} onChange={(ev) => setDate(ev.target.value)} />
        </Field>
        <Button type="submit" size="sm" className="h-9" disabled={!date || date === r.birthDate}>
          Record the birth
        </Button>
      </form>
      {beforeStart ? (
        <p className="t-12 leading-[1.4] text-fg">Born before the leave started; check the start date.</p>
      ) : null}
      {check.tooLongUntil ? (
        <p className="t-12 leading-[1.4] text-fg">
          Leave after the birth is limited to 10 weeks (art. 169). It should end on {formatLong(check.tooLongUntil)}.
        </p>
      ) : null}
      {check.earliestReturn ? (
        <p className="t-12 leading-[1.4] text-fg">
          She can&rsquo;t work in the 6 weeks after the birth, even if she agrees (art. 171). Earliest return: {formatLong(check.earliestReturn)}.
        </p>
      ) : null}
      {check.adjustedEnd ? (
        <Button type="button" size="sm" className="w-fit" onClick={() => update(r.id, { to: check.adjustedEnd! })}>
          Adjust the end date
        </Button>
      ) : null}
    </section>
  );
}

/**
 * Declining asks for a reason, so the employee is told why and not only that it was refused.
 * The wording defaults to a leave request; `title`, `confirm` and `placeholder` adapt it.
 */
export function DeclineDialog({
  open,
  who,
  what,
  title,
  confirm = "Decline request",
  placeholder = "e.g. Two people from the team are already away that week",
  onClose,
  onDecline,
}: {
  open: boolean;
  who: string | undefined;
  what: string;
  title?: string;
  confirm?: string;
  placeholder?: string;
  onClose: () => void;
  onDecline: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setReason("");
  }
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="gap-5 p-5 sm:max-w-[440px]">
        <form
          className="contents"
          onSubmit={(ev) => {
            ev.preventDefault();
            onDecline(reason);
            onClose();
          }}
        >
          <DialogHeader className="gap-1.5">
            <DialogTitle className="t-16">{title ?? `Decline ${who ? `${who}’s` : "this"} request?`}</DialogTitle>
            <DialogDescription className="t-14">{what}</DialogDescription>
          </DialogHeader>
          <Field label="Reason" htmlFor="decline-reason" hint="Optional · the employee sees it with the decision">
            <Textarea
              id="decline-reason"
              rows={3}
              autoFocus
              placeholder={placeholder}
              value={reason}
              onChange={(ev) => setReason(ev.target.value)}
            />
          </Field>
          <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
            <Button type="button" onClick={onClose}>
              Keep pending
            </Button>
            <Button type="submit" variant="destructive">
              {confirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Read-only label / value rows for an employee file. */
export function FieldList({ rows }: { rows: [label: string, value: React.ReactNode][] }) {
  return (
    <dl className="divide-y divide-subtle">
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-h-11 items-center gap-4 px-4 py-2.5 max-sm:flex-col max-sm:items-start max-sm:gap-1">
          <dt className="t-14 w-40 shrink-0 text-fg-2">{label}</dt>
          <dd className="t-14 min-w-0 flex-1 text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
