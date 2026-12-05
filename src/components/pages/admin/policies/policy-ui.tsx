"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { BadgeCheckIcon, Clock3Icon, LockIcon, PencilLineIcon, SendIcon, Trash2Icon } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatLong } from "@/lib/dates";
import { formatDays, plural } from "@/lib/leave";
import { formatMoney } from "@/lib/money";
import {
  baseRules,
  diffRules,
  effectiveDateProblem,
  impactOf,
  leaveYearWarning,
  openDraft,
  rulesAt,
  submitProblems,
  validatePolicy,
  laterVersionsChanging,
  versionAt,
  type Impact,
  type RuleChange,
  type VerificationInput,
} from "@/lib/policies";
import { CHIP_LABELS, parseNumber, setRule, type ChipStatus } from "@/lib/policy-view";
import type { PolicyRules, PolicyVersion, Verification, VerificationBlock } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/stores/app-store";
import { Card, CardHeader } from "@/components/pages/shared/page-chrome";
import { useTeam } from "../shared";

// ------------------------------------------------------------------ state

/** submitProblems' message when no reason is given: the send dialog asks for it. */
const NO_REASON = "Say why the rules change.";

/**
 * Everything the Policies pages read: the version in force today, the open draft (if any), the
 * rules the editors show (the draft's, or the ones a new draft would start from), the legal
 * errors, what the draft changes, and the date checks.
 */
export function usePolicyContext() {
  const { today } = useTeam();
  const versions = useAppStore((s) => s.policies);
  const payrollRuns = useAppStore((s) => s.payrollRuns);
  const updatePolicyDraft = useAppStore((s) => s.updatePolicyDraft);

  const ctx = useMemo(() => {
    const draft = openDraft(versions) ?? null;
    const others = draft ? versions.filter((v) => v.id !== draft.id) : versions;
    const base = baseRules(others);
    const shown = draft?.rules ?? base;
    const errors = draft ? validatePolicy(draft.rules) : {};
    const changes = draft ? diffRules(base, draft.rules) : [];
    const dc = { today, versions, payrollRuns };
    return {
      today,
      versions,
      payrollRuns,
      draft,
      base,
      shown,
      errors,
      changes,
      inForceVersion: versionAt(versions, today),
      inForce: rulesAt(versions, today),
      dateProblem: draft ? effectiveDateProblem(draft, dc) : null,
      yearWarning: draft ? leaveYearWarning(draft, base) : null,
      /** What stops the draft being sent, apart from the reason (asked when sending) */
      problems: draft ? submitProblems(draft, dc).filter((x) => x !== NO_REASON) : [],
    };
  }, [versions, payrollRuns, today]);

  /** Change one figure: starts the draft on the first edit (a pending draft goes back to draft). */
  const edit = (path: string, value: unknown) => {
    updatePolicyDraft({ rules: setRule(ctx.shown, path, value) });
  };
  const replace = (rules: PolicyRules) => updatePolicyDraft({ rules });
  return { ...ctx, edit, replace };
}

/** The draft's impact on the team, against the rules it replaces. */
export function useImpact(draft: Pick<PolicyVersion, "effectiveFrom" | "rules"> | null, base: PolicyRules): Impact | null {
  const { everyone, requests } = useTeam();
  const dependents = useAppStore((s) => s.dependents);
  return useMemo(() => (draft && /^\d{4}-\d{2}-\d{2}$/.test(draft.effectiveFrom) ? impactOf(draft, base, everyone, { requests, dependents }) : null), [draft, base, everyone, requests, dependents]);
}

// ------------------------------------------------------------------ chrome

const CHIP_TONES: Record<ChipStatus, string> = {
  "in-force": "success",
  "to-verify": "warning",
  draft: "brand",
  later: "neutral",
};

/** In force / Draft / To verify / Later. */
export function PolicyChip({ status, label, className }: { status: ChipStatus; label?: string; className?: string }) {
  const tone = CHIP_TONES[status];
  const style =
    tone === "brand"
      ? { background: "var(--brand-tint)", borderColor: "color-mix(in oklab, var(--brand) 25%, transparent)", color: "var(--brand)" }
      : { background: `var(--status-${tone}-tint)`, borderColor: `var(--status-${tone}-border)`, color: `var(--status-${tone})` };
  return (
    <span className={cn("inline-flex h-[22px] shrink-0 items-center gap-1 rounded-[6px] border px-1.5", className)} style={style}>
      {status === "in-force" ? <BadgeCheckIcon className="size-3.5" strokeWidth={2.25} /> : null}
      {status === "to-verify" ? <Clock3Icon className="size-3.5" strokeWidth={2.25} /> : null}
      {status === "draft" ? <PencilLineIcon className="size-3.5" strokeWidth={2.25} /> : null}
      <span className="salt text-[12px] leading-none tracking-[-0.24px] whitespace-nowrap">{label ?? CHIP_LABELS[status]}</span>
    </span>
  );
}

const TABS = [
  { href: "/admin/policies", label: "Overview" },
  { href: "/admin/policies/leave", label: "Leave" },
  { href: "/admin/policies/payroll", label: "Payroll & tax" },
  { href: "/admin/policies/holidays", label: "Public holidays" },
  { href: "/admin/policies/history", label: "History" },
];

/** The Policies sections, under the page header. Scrolls sideways inside itself on phones. */
export function PolicyTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Policies" className="scroll-thin z-10 flex shrink-0 gap-1 overflow-x-auto border-b border-hairline bg-surface px-4 py-2">
      {TABS.map((t) => {
        const active = pathname === t.href || (t.href === "/admin/policies" && pathname === "/admin/policies/review");
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "t-14 salt flex h-8 shrink-0 items-center rounded-lg px-2.5 whitespace-nowrap text-fg-2 transition-colors hover-fine:bg-hover hover-fine:text-fg",
              active && "bg-app text-fg",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Where the draft stands, above the editors: nothing open, being prepared, waiting, or declined. */
export function DraftBanner({ draft }: { draft: PolicyVersion | null }) {
  if (!draft)
    return (
      <p className="t-14 rounded-xl border border-hairline bg-surface px-4 py-3 leading-[1.45] text-fg-2">
        Changing a figure starts a draft. Nothing applies until the draft is sent, approved by someone else, and its day comes.
      </p>
    );
  if (draft.status === "pending")
    return (
      <div className="t-14 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-tint)] px-4 py-3 leading-[1.45] text-fg">
        <Clock3Icon className="size-4 shrink-0 text-warning" />
        <span className="min-w-0 flex-1">
          Draft v{draft.version} is waiting for approval. Changing a figure takes it back to draft: it will have to be sent again.
        </span>
        <Link href="/admin/approvals" className="text-brand hover-fine:underline">
          Open Approvals
        </Link>
      </div>
    );
  return (
    <div className="t-14 grid gap-1 rounded-xl border border-hairline bg-surface px-4 py-3 leading-[1.45] text-fg">
      <span>
        Draft v{draft.version} · prepared by {draft.preparedBy}. Your changes are saved as you type.
      </span>
      {draft.declined ? (
        <span className="text-danger">
          Declined by {draft.declined.by} on {formatLong(draft.declined.at.slice(0, 10))}: {draft.declined.note}
        </span>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ fields

/**
 * A figure typed as text (a comma reads as a decimal point). It is committed while typing when it
 * reads as a number; otherwise the field shows the problem and goes back to the saved figure on blur.
 */
export function NumberInput({
  id,
  value,
  onCommit,
  suffix,
  error,
  disabled,
  label,
  className,
}: {
  id?: string;
  value: number | null;
  onCommit: (n: number) => void;
  suffix?: string;
  error?: string | null;
  disabled?: boolean;
  label?: string;
  className?: string;
}) {
  const fmt = (n: number | null) => (n === null || !Number.isFinite(n) ? "" : String(n));
  const [text, setText] = useState(fmt(value));
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    if (parseNumber(text) !== value) setText(fmt(value));
  }
  const unreadable = parseNumber(text) === null;
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        disabled={disabled}
        aria-invalid={unreadable || !!error || undefined}
        className="h-9 w-24 text-right tabular-nums max-md:h-10"
        value={text}
        onChange={(ev) => {
          setText(ev.target.value);
          const n = parseNumber(ev.target.value);
          if (n !== null && n !== value) onCommit(n);
        }}
        onBlur={() => unreadable && setText(fmt(value))}
      />
      {suffix ? <span className="t-14 shrink-0 text-fg-2">{suffix}</span> : null}
    </span>
  );
}

/** One editable figure: label and explanation on the left, the control on the right, the legal error under it. */
export function RuleRow({
  title,
  description,
  htmlFor,
  error,
  children,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  htmlFor?: string;
  error?: string | null;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-2 px-4 py-3", className)}>
      <div className="flex items-center gap-4 max-sm:flex-col max-sm:items-stretch max-sm:gap-2">
        <div className="grid min-w-0 flex-1 gap-1">
          <label htmlFor={htmlFor} className="t-14 text-fg">
            {title}
          </label>
          {description ? <p className="t-12 max-w-[52ch] leading-[1.4] text-fg-2">{description}</p> : null}
        </div>
        <div className="shrink-0">{children}</div>
      </div>
      {error ? (
        <p className="t-12 text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A figure the Labour Code sets and the policy can't change. */
export function LockedValue({ children, title = "Set by the Labour Code" }: { children: React.ReactNode; title?: string }) {
  return (
    <span className="t-14 inline-flex items-center gap-1.5 text-fg-2 tabular-nums" title={title}>
      <LockIcon className="size-3.5 text-icon" aria-label={title} />
      {children}
    </span>
  );
}

// ------------------------------------------------------------------ verification

/** "Verified by X against Y on date", or "To verify". */
export function verificationText(v: Verification | undefined): string {
  if (!v?.verified) return "To verify against the official text";
  const parts = ["Verified"];
  if (v.by) parts.push(`by ${v.by}`);
  if (v.against) parts.push(`against ${v.against}`);
  if (v.on) parts.push(`on ${formatLong(v.on)}`);
  return parts.join(" ");
}

/** Record who checked a payroll block, against which text and when. Metadata only. */
export function VerifyDialog({ open, block, label, onClose }: { open: boolean; block: VerificationBlock; label: string; onClose: () => void }) {
  const { today, versions } = usePolicyContext();
  const profile = useAppStore((s) => s.profile);
  const setVerification = useAppStore((s) => s.setVerification);
  const inForce = versionAt(versions, today);
  const changing = laterVersionsChanging(versions, today, block).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const [draft, setDraft] = useState<VerificationInput>({ by: profile.name, against: "", on: today });
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft({ by: profile.name, against: "", on: today });
  }
  const future = draft.on > today;
  const ok = !!inForce && !!draft.by.trim() && !!draft.against.trim() && /^\d{4}-\d{2}-\d{2}$/.test(draft.on) && !future;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="gap-5 p-5 sm:max-w-[460px]">
        <form
          className="contents"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (ok && setVerification(block, draft)) onClose();
          }}
        >
          <DialogHeader className="gap-1.5">
            <DialogTitle className="t-16">Mark {label} as verified</DialogTitle>
            <DialogDescription className="t-14 leading-[1.4]">
              {inForce
                ? `Records that the ${label} figures of version ${inForce.version} were checked. No figure changes and no new version is made.`
                : "Only the statutory rules apply today: publish a version first, then record its check."}
              {changing.length
                ? ` Version ${changing.map((v) => v.version).join(", ")} changes these figures from ${formatLong(changing[0].effectiveFrom)}: it will need its own check once in force.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Checked by" htmlFor="verify-by" className="sm:col-span-2">
              <Input id="verify-by" value={draft.by} onChange={(ev) => setDraft((d) => ({ ...d, by: ev.target.value }))} placeholder="e.g. the company's accountant" />
            </Field>
            <Field label="Against" htmlFor="verify-against" hint="The text or circular the figures were compared with" className="sm:col-span-2">
              <Input
                id="verify-against"
                value={draft.against}
                autoFocus
                onChange={(ev) => setDraft((d) => ({ ...d, against: ev.target.value }))}
                placeholder="e.g. CNSS circular 2026"
              />
            </Field>
            <Field label="On" htmlFor="verify-on" error={future ? "A check can't be dated in the future." : null}>
              <Input id="verify-on" type="date" max={today} value={draft.on} onChange={(ev) => setDraft((d) => ({ ...d, on: ev.target.value }))} />
            </Field>
          </div>
          <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={!ok}>
              Mark as verified
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A payroll block's verification line and its "Mark as verified…" button, in a card header. */
export function VerificationActions({ block, label, draftChanged }: { block: VerificationBlock; label: string; draftChanged: boolean }) {
  const { inForce, inForceVersion } = usePolicyContext();
  const [open, setOpen] = useState(false);
  const verified = inForce.verification?.[block]?.verified;
  return (
    <>
      <PolicyChip status={draftChanged ? "draft" : verified ? "in-force" : "to-verify"} label={draftChanged ? "Draft" : verified ? "Verified" : "To verify"} />
      <Button size="sm" variant="ghost" disabled={!inForceVersion} onClick={() => setOpen(true)} className="max-sm:hidden">
        Mark as verified…
      </Button>
      <VerifyDialog open={open} block={block} label={label} onClose={() => setOpen(false)} />
    </>
  );
}

/** The verification line under a payroll card's header (with the button for phones). */
export function VerificationNote({ block, label, draftChanged }: { block: VerificationBlock; label: string; draftChanged: boolean }) {
  const { inForce, inForceVersion } = usePolicyContext();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-subtle bg-app px-4 py-2.5">
      <p className="t-12 min-w-0 flex-1 leading-[1.4] text-fg-2">
        {verificationText(inForce.verification?.[block])}
        {inForceVersion ? ` · version ${inForceVersion.version}` : " · statutory rules"}
        {draftChanged ? ". The draft changes these figures: they will need checking again once published." : "."}
      </p>
      <Button size="sm" disabled={!inForceVersion} onClick={() => setOpen(true)} className="sm:hidden max-sm:h-10 max-sm:w-full">
        Mark as verified…
      </Button>
      <VerifyDialog open={open} block={block} label={label} onClose={() => setOpen(false)} />
    </div>
  );
}

// ------------------------------------------------------------------ draft summary

/** What a version changes, as "label: from → to" rows. */
export function ChangeList({ changes, empty = "No change yet." }: { changes: RuleChange[]; empty?: string }) {
  if (!changes.length) return <p className="t-14 px-4 py-3 text-fg-2">{empty}</p>;
  return (
    <ul className="divide-y divide-subtle">
      {changes.map((c) => (
        <li key={c.key} className="grid gap-1 px-4 py-2.5">
          <span className="t-14 text-fg">{c.label}</span>
          <span className="t-12 flex flex-wrap items-center gap-x-1.5 text-fg-2 tabular-nums">
            <span className="line-through decoration-fg-2/40">{c.from}</span>
            <span aria-hidden>→</span>
            <span className="sr-only">becomes</span>
            <span className="text-fg">{c.to}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const signed = (n: number, fmt: (n: number) => string) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : fmt(0));

/** The impact totals: employees affected, extra leave days, net pay and employer cost per month. */
export function ImpactTotals({ impact }: { impact: Impact }) {
  const rows: [string, string][] = [
    ["Employees affected", `${impact.affected} of ${impact.rows.length}`],
    ["Leave days, whole team", `${signed(impact.extraLeaveDays, formatDays)} a year`],
    ["Net pay, whole team", `${signed(impact.netPayChange, (n) => formatMoney(n))} a month`],
    ["Employer cost", `${signed(impact.employerCostChange, (n) => formatMoney(n))} a month`],
  ];
  return (
    <dl className="divide-y divide-subtle">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center justify-between gap-3 px-4 py-2.5">
          <dt className="t-14 text-fg-2">{k}</dt>
          <dd className="t-14 text-right text-fg tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Per employee: yearly leave, seniority bonus and estimated net pay, now and under the draft. Scrolls inside its card. */
export function ImpactTable({ impact, onlyChanged = true }: { impact: Impact; onlyChanged?: boolean }) {
  const rows = onlyChanged ? impact.rows.filter((r) => r.changed) : impact.rows;
  if (!rows.length) return <p className="t-14 px-4 py-3 text-fg-2">Nobody&rsquo;s leave or pay changes on {formatLong(impact.on)}.</p>;
  const cell = (a: number, b: number, fmt: (n: number) => string) =>
    a === b ? <span className="text-fg-2">{fmt(a)}</span> : (
      <span>
        <span className="text-fg-2">{fmt(a)}</span> → <span className="text-fg">{fmt(b)}</span>
      </span>
    );
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse">
        <thead>
          <tr className="t-12 border-b border-subtle text-left text-fg-2">
            <th className="px-4 py-2 font-normal">Employee</th>
            <th className="px-3 py-2 font-normal">Leave a year</th>
            <th className="px-3 py-2 font-normal">Seniority bonus</th>
            <th className="px-4 py-2 text-right font-normal">Net pay a month</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-subtle">
          {rows.map((r) => (
            <tr key={r.employeeId} className="t-14 tabular-nums">
              <td className="px-4 py-2.5 text-fg">
                <Link href={`/admin/employees/${r.employeeId}`} className="hover-fine:underline">
                  {r.name}
                </Link>
              </td>
              <td className="px-3 py-2.5">{cell(r.leave.current, r.leave.draft, (n) => `${formatDays(n)} days`)}</td>
              <td className="px-3 py-2.5">{cell(r.seniority.current, r.seniority.draft, (n) => `+${formatDays(n)}`)}</td>
              <td className="px-4 py-2.5 text-right">{cell(r.net.current, r.net.draft, (n) => formatMoney(n))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The side column of the editors: when the draft applies, what it changes, who it affects, and the
 * Discard / Review and publish buttons.
 */
export function DraftSidebar() {
  const p = usePolicyContext();
  const impact = useImpact(p.draft, p.base);
  const router = useRouter();
  const update = useAppStore((s) => s.updatePolicyDraft);
  const discard = useAppStore((s) => s.discardPolicyDraft);
  const [discarding, setDiscarding] = useState(false);
  const draft = p.draft;

  return (
    <aside className="grid content-start gap-4 lg:sticky lg:top-4">
      <Card>
        <CardHeader title="When this applies" description={draft ? `Draft v${draft.version}` : "Set once you change a figure"} />
        <div className="grid gap-2 px-4 py-3">
          <Input
            type="date"
            aria-label="First day the draft applies"
            min={p.today}
            disabled={!draft}
            aria-invalid={!!p.dateProblem || undefined}
            value={draft?.effectiveFrom ?? ""}
            onChange={(ev) => draft && ev.target.value !== draft.effectiveFrom && update({ effectiveFrom: ev.target.value })}
          />
          {draft ? (
            <p className="t-12 leading-[1.4] text-fg-2">From {/^\d{4}-\d{2}-\d{2}$/.test(draft.effectiveFrom) ? formatLong(draft.effectiveFrom) : "—"}. Past days and closed payroll months never change.</p>
          ) : null}
          {p.dateProblem ? (
            <p className="t-12 leading-[1.4] text-danger" role="alert">
              {p.dateProblem}
            </p>
          ) : null}
          {p.yearWarning ? <p className="t-12 leading-[1.4] text-warning">{p.yearWarning}</p> : null}
        </div>
      </Card>
      <Card>
        <CardHeader title="What this draft changes" description={draft ? plural(p.changes.length, "change", "changes") : undefined} />
        <ChangeList changes={p.changes} empty={draft ? "No change yet: this draft is the same as the rules it replaces." : "No draft open."} />
      </Card>
      <Card>
        <CardHeader title="Who it affects" description={impact ? `On ${formatLong(impact.on)}, estimated` : undefined} />
        {impact ? <ImpactTotals impact={impact} /> : <p className="t-14 px-4 py-3 text-fg-2">Open a draft to see its effect on the team.</p>}
      </Card>
      {draft ? (
        <div className="flex gap-2 max-sm:flex-col-reverse [&>*]:flex-1 max-md:[&>*]:h-10">
          <Button onClick={() => setDiscarding(true)}>
            <Trash2Icon /> Discard draft
          </Button>
          <Button variant="brand" onClick={() => router.push("/admin/policies/review")}>
            {draft.status === "pending" ? "View review" : "Review and publish"}
          </Button>
        </div>
      ) : null}
      <AlertDialog open={discarding} onOpenChange={setDiscarding}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="t-16">Discard draft v{draft?.version}?</AlertDialogTitle>
            <AlertDialogDescription className="t-14 leading-[1.4]">
              {plural(p.changes.length, "change is", "changes are")} dropped. The draft stays in the history as discarded, and the next draft takes the next
              version number.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep the draft</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={discard}>
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  );
}

/** The two-column editor layout: the figures, and the draft summary beside them (under them on phones). */
export function EditorLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid items-start gap-4 p-4 md:p-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid min-w-0 gap-4">{children}</div>
      <DraftSidebar />
    </div>
  );
}

// ------------------------------------------------------------------ review

/** Things a version never does, shown on every review. */
export const WONT_CHANGE = [
  "Validated and paid payroll months keep their frozen payslips and the version they were computed with.",
  "Leave already taken, approved or requested isn't recounted before the first day.",
  "Days a year and carry-over follow the version in force on 1 January of each leave year.",
  "Legal minimums still apply: no figure goes below the Labour Code.",
  "Public holidays are dated, not versioned: they aren't part of this version.",
  "Contracts, probation and notice follow the Labour Code and aren't part of this version.",
];

/** A version's review: its changes, its effect on the team, the reason given, and what it won't change. */
export function PolicyReview({ version, base, reason }: { version: PolicyVersion; base: PolicyRules; reason?: string }) {
  const changes = useMemo(() => diffRules(base, version.rules), [base, version.rules]);
  const impact = useImpact(version, base);
  const why = reason ?? version.reason;
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader title="What changes" description={`${plural(changes.length, "change", "changes")} · from ${formatLong(version.effectiveFrom)}`} />
        <ChangeList changes={changes} />
      </Card>
      <Card>
        <CardHeader title="Who it affects" description={impact ? `On ${formatLong(impact.on)} · pay for a month with no overtime, bonus or absence` : undefined} />
        {impact ? (
          <>
            <ImpactTotals impact={impact} />
            <div className="border-t border-subtle">
              <ImpactTable impact={impact} />
            </div>
          </>
        ) : (
          <p className="t-14 px-4 py-3 text-fg-2">Pick the day it applies from to see its effect.</p>
        )}
      </Card>
      {why ? (
        <Card>
          <CardHeader title="Why" description={`Prepared by ${version.preparedBy}`} />
          <p className="t-14 px-4 py-3 leading-[1.45] whitespace-pre-line text-fg">{why}</p>
        </Card>
      ) : null}
      <Card>
        <CardHeader title="What won't change" />
        <ul className="t-14 grid list-disc gap-1.5 py-3 pr-4 pl-8 leading-[1.45] text-fg-2">
          {WONT_CHANGE.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** Send the open draft for approval, with the required reason. */
export function SendForApprovalDialog({ open, onClose, onSent }: { open: boolean; onClose: () => void; onSent?: () => void }) {
  const { draft, today, versions, payrollRuns } = usePolicyContext();
  const submit = useAppStore((s) => s.submitPolicyDraft);
  const [reason, setReason] = useState("");
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setReason(draft?.reason ?? "");
  }
  const problems = draft ? submitProblems(draft, { today, versions, payrollRuns }, reason).filter((p) => p !== NO_REASON) : [];
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="gap-5 p-5 sm:max-w-[480px]">
        <form
          className="contents"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (submit(reason)) {
              onClose();
              onSent?.();
            }
          }}
        >
          <DialogHeader className="gap-1.5">
            <DialogTitle className="t-16">Send v{draft?.version} for approval?</DialogTitle>
            <DialogDescription className="t-14 leading-[1.4]">
              It shows in Approvals. Someone other than you approves it; it applies from {draft ? formatLong(draft.effectiveFrom) : "—"}.
            </DialogDescription>
          </DialogHeader>
          <Field label="Why the rules change" htmlFor="policy-reason" hint="Required · the approver and the history show it">
            <Textarea
              id="policy-reason"
              rows={3}
              autoFocus
              required
              placeholder="e.g. Agreed at the 2026 staff meeting"
              value={reason}
              onChange={(ev) => setReason(ev.target.value)}
            />
          </Field>
          {problems.length ? (
            <ul className="t-12 grid gap-1 text-danger" role="alert">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={!reason.trim() || problems.length > 0}>
              <SendIcon /> Send for approval
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
