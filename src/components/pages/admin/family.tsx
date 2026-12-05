"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangleIcon, CheckIcon, PaperclipIcon, PencilIcon, PlusIcon, Trash2Icon, UsersIcon, XIcon } from "lucide-react";
import { Field } from "@/components/dialogs/field";
import { Icon } from "@/components/icon";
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
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatLong } from "@/lib/dates";
import {
  ageLabel,
  coveredCount,
  dependentProblems,
  familyReductionRate,
  iutsDependantCount,
  needsReview,
  RELATIONSHIPS,
  relationshipLabel,
  REVIEW_AGE,
} from "@/lib/family";
import { PAYROLL_RULES } from "@/lib/payroll";
import { rulesAt } from "@/lib/policies";
import type { Dependent, DependentRelationship, Employee } from "@/lib/types";
import { useToday } from "@/hooks/use-today";
import { useAppStore } from "@/stores/app-store";
import { StatusBadge } from "@/components/time-off/status-badge";
import { Card, CardHeader, EmptyState } from "@/components/pages/shared/page-chrome";
import { DeclineDialog, EmployeeAvatar } from "./shared";

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const MAX_COUNTED = PAYROLL_RULES.iuts.familyReduction.length - 1;

/** The IUTS family reduction table in force today (policies.ts). */
function useReductionTable() {
  const today = useToday();
  const policies = useAppStore((s) => s.policies);
  return rulesAt(policies, today).payroll.iuts.familyReduction;
}

/** Where an employee's family register lives in their file. */
export const familyHref = (employeeId: string) => `/admin/employees/${employeeId}#family`;

/** "2 count for IUTS · 10% tax reduction", with a word when more are counted than the cap. `table`: the policy's reductions in force. */
export function iutsSummary(count: number, table?: readonly number[]) {
  const rate = familyReductionRate(count, table);
  if (!count) return "None count for IUTS";
  return `${count} count${count === 1 ? "s" : ""} for IUTS · ${pct(rate)} tax reduction${count > MAX_COUNTED ? ` (at most ${MAX_COUNTED} count)` : ""}`;
}

const STATUS = {
  declared: { status: "pending", label: "Pending" },
  approved: { status: "approved", label: "Approved" },
  rejected: { status: "declined", label: "Declined" },
} as const;

/** The register's status, in the leave status badge's colours. */
export function DependentStatusBadge({ dependent, className }: { dependent: Pick<Dependent, "status">; className?: string }) {
  const s = STATUS[dependent.status];
  return <StatusBadge status={s.status} label={s.label} className={className} />;
}

function Chip({ on, children }: { on: boolean; children: React.ReactNode }) {
  return (
    <span
      className={
        on
          ? "t-12 inline-flex h-[22px] items-center gap-1 rounded-[6px] bg-brand-tint px-1.5 whitespace-nowrap text-brand"
          : "t-12 inline-flex h-[22px] items-center gap-1 rounded-[6px] border border-hairline bg-app px-1.5 whitespace-nowrap text-fg-2"
      }
    >
      {on ? <CheckIcon className="size-3" /> : <XIcon className="size-3" />}
      {children}
    </span>
  );
}

/** Relationship, birth date and age, e.g. "Child · born Apr 12, 2019 · 7 years". */
function describe(d: Dependent, today: string) {
  const parts = [relationshipLabel(d.relationship)];
  if (d.birthDate) parts.push(`born ${formatLong(d.birthDate)}`, ageLabel(d.birthDate, today));
  return parts.join(" · ");
}

/** The neutral prompt for a child at or past REVIEW_AGE. */
function ReviewPrompt() {
  return (
    <p className="t-12 flex items-start gap-1.5 leading-[1.4] text-warning">
      <AlertTriangleIcon className="mt-px size-3.5 shrink-0" /> {REVIEW_AGE} or older: check whether they still count for IUTS.
    </p>
  );
}

/** Details shared by the employee file and the approvals list. */
function DependentDetails({ d, today }: { d: Dependent; today: string }) {
  return (
    <>
      <span className="t-12 text-fg-2">{describe(d, today)}</span>
      <span className="flex flex-wrap items-center gap-1.5">
        <Chip on={d.countsForIuts}>{d.countsForIuts ? "Counts for IUTS" : "Not counted for IUTS"}</Chip>
        <Chip on={d.healthCover}>Health cover</Chip>
        {d.proof ? (
          <span className="t-12 inline-flex min-w-0 items-center gap-1 text-fg-2">
            <PaperclipIcon className="size-3.5 shrink-0" />
            <span className="truncate">{d.proof.fileName}</span>
          </span>
        ) : null}
      </span>
      {needsReview(d, today) ? <ReviewPrompt /> : null}
      {d.note ? <p className="t-12 leading-[1.4] text-fg-2">{d.note}</p> : null}
      {d.status === "rejected" && d.rejectReason ? <p className="t-12 leading-[1.4] text-fg-2">Declined: {d.rejectReason}</p> : null}
    </>
  );
}

/**
 * An employee's family register, in their file: everyone declared, whether they lower IUTS or
 * are in the health cover, and HR's actions. The IUTS count payroll uses comes from here.
 */
export function FamilyCard({ employee: e, canEdit }: { employee: Employee; canEdit: boolean }) {
  const today = useToday();
  const all = useAppStore((s) => s.dependents);
  const table = useReductionTable();
  const review = useAppStore((s) => s.reviewDependent);
  const remove = useAppStore((s) => s.removeDependent);
  const [editing, setEditing] = useState<Dependent | "new" | null>(null);
  const [rejecting, setRejecting] = useState<Dependent | null>(null);
  const [removing, setRemoving] = useState<Dependent | null>(null);
  const order = { declared: 0, approved: 1, rejected: 2 };
  const mine = all
    .filter((d) => d.employeeId === e.id)
    .sort((a, b) => order[a.status] - order[b.status] || (a.birthDate ?? "").localeCompare(b.birthDate ?? ""));
  const counted = iutsDependantCount(all, e.id);
  const covered = coveredCount(all, e.id);
  const waiting = mine.filter((d) => d.status === "declared").length;

  return (
    <Card>
      <CardHeader
        title="Family"
        description={[iutsSummary(counted, table), covered ? `${covered} in the health cover` : null, waiting ? `${waiting} awaiting approval` : null]
          .filter(Boolean)
          .join(" · ")}
        actions={
          canEdit ? (
            <Button variant="ghost" size="sm" className="h-9 px-3" onClick={() => setEditing("new")}>
              <PlusIcon /> Add
            </Button>
          ) : null
        }
      />
      {mine.length === 0 ? (
        <EmptyState
          icon={<UsersIcon />}
          title="No family members on file"
          hint={
            canEdit
              ? "Add a spouse, children or other dependents. Those that count for IUTS lower the income tax in payroll."
              : "No family members were recorded."
          }
        />
      ) : (
        <ul className="divide-y divide-subtle">
          {mine.map((d) => (
            <li key={d.id} className="flex items-start gap-3 px-4 py-3 max-md:flex-wrap">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="t-14 truncate text-fg">{d.fullName}</span>
                <DependentDetails d={d} today={today} />
              </div>
              <div className="flex shrink-0 items-center gap-2 max-md:w-full max-md:flex-wrap">
                {d.status === "declared" && canEdit ? (
                  <>
                    <Button size="sm" onClick={() => setRejecting(d)} aria-label={`Reject ${d.fullName}`} className="max-md:h-10 max-md:flex-1">
                      <XIcon /> Reject
                    </Button>
                    <Button size="sm" variant="brand" onClick={() => review(d.id, "approved")} aria-label={`Approve ${d.fullName}`} className="max-md:h-10 max-md:flex-1">
                      <CheckIcon /> Approve
                    </Button>
                  </>
                ) : (
                  <DependentStatusBadge dependent={d} />
                )}
                {canEdit ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon" variant="ghost" aria-label={`More actions for ${d.fullName}`}>
                        <Icon name="more" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem onSelect={() => setEditing(d)}>
                        <PencilIcon /> Edit
                      </DropdownMenuItem>
                      {d.status === "rejected" ? (
                        <DropdownMenuItem onSelect={() => review(d.id, "approved")}>
                          <CheckIcon /> Approve after all
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(d)}>
                        <Trash2Icon /> Remove
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      <DependentDialog open={editing !== null} employee={e} dependent={editing === "new" ? undefined : (editing ?? undefined)} onClose={() => setEditing(null)} />
      <DeclineDialog
        open={!!rejecting}
        who={e.name}
        what={rejecting ? `${rejecting.fullName} · ${describe(rejecting, today)}` : ""}
        title={`Reject ${rejecting?.fullName ?? "this family member"}?`}
        confirm="Reject"
        placeholder="e.g. The birth certificate is missing"
        onClose={() => setRejecting(null)}
        onDecline={(reason) => rejecting && review(rejecting.id, "rejected", reason)}
      />
      <AlertDialog open={!!removing} onOpenChange={(v) => !v && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="t-16">Remove {removing?.fullName}?</AlertDialogTitle>
            <AlertDialogDescription className="t-14 leading-[1.4]">
              {removing?.status === "approved" && removing.countsForIuts
                ? `${e.name.split(" ")[0]} will have one dependent fewer for IUTS from the next payroll. Months already validated keep their payslips.`
                : "They are taken off the family register. Payroll isn't affected."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => removing && remove(removing.id)}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

/** A family declaration waiting for HR (or already decided), in the approvals list. */
export function FamilyApprovalRow({ dependent: d, employee }: { dependent: Dependent; employee: Employee | undefined }) {
  const today = useToday();
  const review = useAppStore((s) => s.reviewDependent);
  const [rejecting, setRejecting] = useState(false);

  return (
    <li className="flex items-start gap-3 px-4 py-3 max-md:flex-wrap">
      {employee ? <EmployeeAvatar employee={employee} /> : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {employee ? (
            <Link href={`/admin/employees/${employee.id}`} className="t-14 truncate text-fg hover-fine:underline">
              {employee.name}
            </Link>
          ) : null}
          <span className="t-14 inline-flex items-center gap-1.5 text-fg-2">
            <UsersIcon className="size-3.5" />
            Family declaration
          </span>
        </div>
        <Link href={familyHref(d.employeeId)} className="t-14 w-fit max-w-full text-table hover-fine:underline">
          {d.fullName}
        </Link>
        <DependentDetails d={d} today={today} />
        <span className="t-12 text-fg-2">Declared {formatLong(d.declaredAt.slice(0, 10))}</span>
      </div>
      {d.status === "declared" ? (
        <div className="flex shrink-0 items-center gap-2 max-md:w-full max-md:[&>*]:h-10 max-md:[&>*]:flex-1">
          <Button size="sm" onClick={() => setRejecting(true)} aria-label={`Reject ${d.fullName}`}>
            <XIcon /> Reject
          </Button>
          <Button size="sm" variant="brand" onClick={() => review(d.id, "approved")} aria-label={`Approve ${d.fullName}`}>
            <CheckIcon /> Approve
          </Button>
        </div>
      ) : (
        <DependentStatusBadge dependent={d} />
      )}
      <DeclineDialog
        open={rejecting}
        who={employee?.name}
        what={`${employee ? `${employee.name} · ` : ""}${d.fullName} · ${describe(d, today)}`}
        title={`Reject ${d.fullName}?`}
        confirm="Reject"
        placeholder="e.g. The birth certificate is missing"
        onClose={() => setRejecting(false)}
        onDecline={(reason) => review(d.id, "rejected", reason)}
      />
    </li>
  );
}

type Draft = {
  fullName: string;
  relationship: DependentRelationship;
  birthDate: string;
  countsForIuts: boolean;
  healthCover: boolean;
  proof: Dependent["proof"];
  note: string;
};

const toDraft = (d: Dependent | undefined): Draft => ({
  fullName: d?.fullName ?? "",
  relationship: d?.relationship ?? "child",
  birthDate: d?.birthDate ?? "",
  countsForIuts: d?.countsForIuts ?? true,
  healthCover: d?.healthCover ?? true,
  proof: d?.proof,
  note: d?.note ?? "",
});

/** Add someone to an employee's family, or edit their entry. HR adds them as approved. */
export function DependentDialog({
  open,
  employee,
  dependent,
  onClose,
}: {
  open: boolean;
  employee: Employee;
  /** Edit this entry; add a new one when undefined */
  dependent?: Dependent;
  onClose: () => void;
}) {
  const today = useToday();
  const add = useAppStore((s) => s.addDependent);
  const update = useAppStore((s) => s.updateDependent);
  const table = useReductionTable();
  const [draft, setDraft] = useState<Draft>(() => toDraft(dependent));
  const [showErrors, setShowErrors] = useState(false);
  const [lastKey, setLastKey] = useState<string | null>(null);

  // Start from the right entry each time the dialog opens (setState during render).
  const key = open ? (dependent?.id ?? "new") : null;
  if (key !== lastKey) {
    setLastKey(key);
    if (key) {
      setDraft(toDraft(dependent));
      setShowErrors(false);
    }
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const found = dependentProblems(draft, today);
  // Check the name only once it's edited, so an entry saved under an older rule (e.g. a "Dependant 1"
  // placeholder from before the register) can still have its switches changed.
  const errors = dependent && draft.fullName === dependent.fullName ? { ...found, fullName: null } : found;
  const err = (k: keyof typeof errors) => (showErrors ? errors[k] : null);
  const valid = Object.values(errors).every((x) => !x);
  const child = draft.relationship === "child";
  const review = !errors.birthDate && needsReview({ ...draft, status: "approved" }, today);
  const first = employee.name.split(" ")[0];

  const submit = () => {
    setShowErrors(true);
    if (!valid) return;
    const input = {
      fullName: draft.fullName,
      relationship: draft.relationship,
      birthDate: draft.birthDate || undefined,
      countsForIuts: draft.countsForIuts,
      healthCover: draft.healthCover,
      proof: draft.proof,
      note: draft.note,
    };
    if (dependent) update(dependent.id, input);
    else add({ ...input, employeeId: employee.id });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-5 overflow-y-auto p-5 sm:max-w-[480px]">
        <form
          className="contents"
          noValidate
          onSubmit={(ev) => {
            ev.preventDefault();
            submit();
          }}
        >
          <DialogHeader className="gap-1.5">
            <DialogTitle className="t-16">{dependent ? `Edit ${dependent.fullName}` : `Add to ${first}’s family`}</DialogTitle>
            <DialogDescription className="t-14">
              {dependent?.status === "declared"
                ? `Declared by ${first}; it still needs your approval.`
                : "Payroll uses the IUTS count for every month not yet validated, the current one included; validated months keep their payslips."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="dep-name" error={err("fullName")} className="sm:col-span-2">
              <Input
                id="dep-name"
                autoComplete="off"
                placeholder="e.g. Awa Ouédraogo"
                value={draft.fullName}
                onChange={(ev) => set("fullName", ev.target.value)}
                aria-required
                aria-invalid={!!err("fullName")}
              />
            </Field>
            <Field label="Relationship" htmlFor="dep-relationship">
              <Select value={draft.relationship} onValueChange={(v) => set("relationship", v as DependentRelationship)}>
                <SelectTrigger id="dep-relationship" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RELATIONSHIPS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="Date of birth"
              htmlFor="dep-birth"
              error={err("birthDate")}
              hint={draft.birthDate && !errors.birthDate ? `${ageLabel(draft.birthDate, today)} old` : child ? undefined : "Optional"}
            >
              <Input
                id="dep-birth"
                type="date"
                max={today}
                value={draft.birthDate}
                onChange={(ev) => set("birthDate", ev.target.value)}
                aria-required={child}
                aria-invalid={!!err("birthDate")}
              />
            </Field>
          </div>
          {review ? <ReviewPrompt /> : null}

          <div className="grid gap-3">
            <div className="flex items-start gap-3">
              <Label htmlFor="dep-iuts" className="t-14 grid min-w-0 flex-1 gap-0.5 font-normal text-fg">
                Counts for IUTS
                <span className="t-12 text-fg-2">
                  Lowers income tax: {pct(familyReductionRate(1, table))} to {pct(familyReductionRate(MAX_COUNTED, table))} for 1 to {MAX_COUNTED}+ dependents. Your decision, per person.
                </span>
              </Label>
              <Switch id="dep-iuts" checked={draft.countsForIuts} onCheckedChange={(v) => set("countsForIuts", v)} className="mt-0.5" />
            </div>
            <div className="flex items-start gap-3">
              <Label htmlFor="dep-health" className="t-14 grid min-w-0 flex-1 gap-0.5 font-normal text-fg">
                Health cover
                <span className="t-12 text-fg-2">Included in the company health insurance.</span>
              </Label>
              <Switch id="dep-health" checked={draft.healthCover} onCheckedChange={(v) => set("healthCover", v)} className="mt-0.5" />
            </div>
          </div>

          <Field label="Proof" htmlFor={draft.proof ? undefined : "dep-proof"} hint="Birth or marriage certificate. Only the file name is kept on record.">
            {draft.proof ? (
              <div role="group" aria-label="Proof" className="flex min-h-9 items-center gap-2 rounded-lg border border-hairline bg-app px-3 py-1.5">
                <PaperclipIcon className="size-3.5 shrink-0 text-icon" />
                <span className="t-14 min-w-0 flex-1 truncate text-fg">{draft.proof.fileName}</span>
                <Button type="button" size="sm" variant="ghost" onClick={() => set("proof", undefined)} aria-label="Remove the proof">
                  <XIcon />
                </Button>
              </div>
            ) : (
              <Input
                id="dep-proof"
                type="file"
                accept=".pdf,image/*"
                onChange={(ev) => {
                  const file = ev.target.files?.[0];
                  if (file) set("proof", { fileName: file.name, addedAt: new Date().toISOString() });
                }}
              />
            )}
          </Field>
          <Field label="Note" htmlFor="dep-note" hint="Optional">
            <Textarea id="dep-note" rows={2} placeholder="e.g. Student until June 2027" value={draft.note} onChange={(ev) => set("note", ev.target.value)} />
          </Field>

          <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
            {showErrors && !valid ? <p className="t-12 mr-auto self-center text-danger">Check the highlighted fields.</p> : null}
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="brand">
              {dependent ? "Save changes" : "Add to the family"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
