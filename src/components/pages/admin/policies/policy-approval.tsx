"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CheckIcon, ScrollTextIcon, XIcon } from "lucide-react";
import { Field } from "@/components/dialogs/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatLong } from "@/lib/dates";
import { plural } from "@/lib/leave";
import { diffRules, effectiveDateProblem } from "@/lib/policies";
import { approverOptions, policyApprovalStatus, policyKind, preparerNames, replacedRules } from "@/lib/policy-view";
import type { PolicyVersion } from "@/lib/types";
import { useAppStore } from "@/stores/app-store";
import { StatusBadge } from "@/components/time-off/status-badge";
import { useTeam } from "../shared";
import { PolicyReview } from "./policy-ui";

/** The line a policy version gets in Approvals: "Leave policy v2 · from … · prepared by … · N changes". */
export function PolicyApprovalRow({ version: v }: { version: PolicyVersion }) {
  const versions = useAppStore((s) => s.policies);
  const base = useMemo(() => replacedRules(versions, v), [versions, v]);
  const changes = useMemo(() => diffRules(base, v.rules), [base, v.rules]);
  const status = policyApprovalStatus(v);
  const [reviewing, setReviewing] = useState(false);
  const title = `${policyKind(base, v.rules)} v${v.version}`;

  return (
    <li className="flex items-start gap-3 px-4 py-3 max-md:flex-wrap">
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-brand-tint text-brand">
        <ScrollTextIcon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <Link href="/admin/policies" className="t-14 text-fg hover-fine:underline">
            {title}
          </Link>
          <span className="t-14 text-fg-2">Policy</span>
        </div>
        <button
          type="button"
          onClick={() => setReviewing(true)}
          className="t-14 w-fit max-w-full text-left text-table outline-none hover-fine:underline focus-visible:underline"
        >
          From {formatLong(v.effectiveFrom)} · prepared by {v.preparedBy} · {plural(changes.length, "change", "changes")}
        </button>
        {v.reason ? <p className="t-12 line-clamp-2 leading-[1.4] text-fg-2">{v.reason}</p> : null}
        {status === "declined" && v.declined ? (
          <p className="t-12 leading-[1.4] text-fg-2">
            Declined by {v.declined.by}: {v.declined.note}
          </p>
        ) : null}
        {status === "approved" && v.approvedBy ? <p className="t-12 text-fg-2">Approved by {v.approvedBy}</p> : null}
      </div>
      {status === "pending" ? (
        <div className="flex shrink-0 items-center gap-2 max-md:w-full max-md:[&>*]:h-10 max-md:[&>*]:flex-1">
          <Button size="sm" variant="brand" onClick={() => setReviewing(true)} aria-label={`Review ${title}`}>
            Review
          </Button>
        </div>
      ) : status ? (
        <StatusBadge status={status} label={status === "approved" ? "Published" : undefined} />
      ) : null}
      <PolicyReviewDialog open={reviewing} version={v} onClose={() => setReviewing(false)} />
    </li>
  );
}

/**
 * The publish review for an approver: the changes, the effect on the team, the reason and what
 * won't change, then Approve or Decline. The approver is picked from the team, not signed in
 * (single account, see docs/edge-cases.md); whoever prepared the version can't be picked.
 */
export function PolicyReviewDialog({ open, version: v, onClose }: { open: boolean; version: PolicyVersion; onClose: () => void }) {
  const versions = useAppStore((s) => s.policies);
  const approve = useAppStore((s) => s.approvePolicyDraft);
  const decline = useAppStore((s) => s.declinePolicyDraft);
  const payrollRuns = useAppStore((s) => s.payrollRuns);
  const { employees, everyone, today } = useTeam();
  const base = useMemo(() => replacedRules(versions, v), [versions, v]);
  const options = useMemo(() => approverOptions(employees.map((e) => e.name), preparerNames(v, everyone)), [employees, everyone, v]);
  // Checked again on approval; shown up front so Approve isn't offered for a date that has passed
  const dateProblem = v.status === "pending" ? effectiveDateProblem(v, { today, versions, payrollRuns }) : null;
  const [approver, setApprover] = useState("");
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setApprover("");
      setDeclining(false);
      setNote("");
    }
  }
  const pending = v.status === "pending";

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto bg-app p-5 sm:max-w-[720px]">
        <DialogHeader className="gap-1.5">
          <DialogTitle className="t-16">
            {policyKind(base, v.rules)} v{v.version} · from {formatLong(v.effectiveFrom)}
          </DialogTitle>
          <DialogDescription className="t-14">
            Prepared by {v.preparedBy}
            {v.submittedAt ? ` · sent ${formatLong(v.submittedAt.slice(0, 10))}` : ""}
          </DialogDescription>
        </DialogHeader>
        <PolicyReview version={v} base={base} />
        {pending ? (
          <div className="grid gap-4 rounded-xl border border-hairline bg-surface p-4">
            {dateProblem ? (
              <p role="alert" className="t-14 leading-[1.4] text-danger">
                It can&apos;t be published as it is: {dateProblem} Decline it with a note, or edit its date in Policies (it goes back to draft).
              </p>
            ) : null}
            <Field label="Approver" htmlFor="policy-approver" hint={`Anyone on the team but ${v.preparedBy}, who prepared it.`}>
              <Select value={approver} onValueChange={setApprover}>
                <SelectTrigger id="policy-approver" className="w-full">
                  <SelectValue placeholder="Who approves" />
                </SelectTrigger>
                <SelectContent>
                  {options.map((n) => (
                    <SelectItem key={n} value={n}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {declining ? (
              <Field label="Why it's declined" htmlFor="policy-decline-note" hint="Required · it goes back to draft with this note">
                <Textarea
                  id="policy-decline-note"
                  rows={3}
                  autoFocus
                  value={note}
                  placeholder="e.g. Wait for the 2027 budget"
                  onChange={(ev) => setNote(ev.target.value)}
                />
              </Field>
            ) : null}
          </div>
        ) : null}
        <DialogFooter className="-mx-5 -mb-5 border-t border-hairline bg-surface px-5 py-3">
          {!pending ? (
            <Button variant="brand" onClick={onClose}>
              Close
            </Button>
          ) : declining ? (
            <>
              <Button onClick={() => setDeclining(false)}>Back</Button>
              <Button
                variant="destructive"
                disabled={!approver || !note.trim()}
                onClick={() => decline(v.id, approver, note) && onClose()}
              >
                <XIcon /> Decline
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => setDeclining(true)}>
                <XIcon /> Decline…
              </Button>
              <Button variant="brand" disabled={!approver || !!dateProblem} onClick={() => approve(v.id, approver) && onClose()}>
                <CheckIcon /> Approve and publish
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
