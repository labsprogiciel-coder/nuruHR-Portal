"use client";

import { useState } from "react";
import { AlertTriangleIcon, FilePlus2Icon, FileSignatureIcon, PaperclipIcon, PencilIcon, RepeatIcon, XIcon } from "lucide-react";
import { Field } from "@/components/dialogs/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatLong, formatShort } from "@/lib/dates";
import {
  CDD_MAX_CONTRACTS,
  CDD_MAX_RENEWALS,
  EXEMPTIONS,
  exemptionLabel,
  fixedTermCount,
  fixedTermLengthProblem,
  runMonths,
  UNSIGNED_WARNING,
} from "@/lib/labour-code";
import { plural } from "@/lib/leave";
import { fixedTermOverrun, trialStatus } from "@/lib/team";
import type { Employee, FixedTermContract, FixedTermExemption } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/stores/app-store";
import { Card, CardHeader, EmptyState, StatGrid, StatTile } from "@/components/pages/shared/page-chrome";
import {
  fixedTermEditProblems,
  fixedTermPreview,
  fixedTermProblems,
  newFixedTermDraft,
  NO_EXEMPTION,
  toEditDraft,
  toFixedTerm,
  toFixedTermPatch,
  type FixedTermDraft,
  type FixedTermEditDraft,
} from "./fixed-term";

const formatMonths = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** The trial card: whether it's running, ended or absent, from trialStatus. */
function TrialTile({ employee: e, today }: { employee: Employee; today: string }) {
  const status = trialStatus(e, today);
  const value = status === "running" ? "Running" : status === "ended" ? "Ended" : "None";
  const hint = !e.trialEnd
    ? "No trial on file"
    : status === "running"
      ? `Ends ${formatShort(e.trialEnd)}${e.trialRenewedOn ? " · renewed once" : ""}`
      : status === "ended"
        ? `Ended ${formatShort(e.trialEnd)}`
        : "Left during the trial";
  return <StatTile icon="pending" label="Trial period" value={value} hint={hint} />;
}

function Notice({ tone, children }: { tone: "warning" | "danger"; children: React.ReactNode }) {
  return (
    <p
      role="status"
      className={cn(
        "t-14 flex items-start gap-2 rounded-lg border px-3.5 py-3",
        tone === "danger"
          ? "border-[var(--status-danger-border)] bg-[var(--status-danger-tint)] text-[var(--status-danger)]"
          : "border-[var(--status-warning-border)] bg-[var(--status-warning-tint)] text-fg",
      )}
    >
      <AlertTriangleIcon className={cn("mt-0.5 size-4 shrink-0", tone === "warning" && "text-[var(--status-warning)]")} />
      <span>{children}</span>
    </p>
  );
}

/**
 * The Contract section of an employee's file: for a CDD, where it stands against the Labour
 * Code's limits (art. 59, 61) and its history of contracts and renewals; for a CDI, since when
 * it's permanent. Read-only once they've left.
 */
export function ContractTab({ employee: e, today, canEdit }: { employee: Employee; today: string; canEdit: boolean }) {
  const [adding, setAdding] = useState<FixedTermContract["kind"] | null>(null);
  const [editing, setEditing] = useState<FixedTermContract | null>(null);
  const entries = e.fixedTerms ?? [];
  const cdd = e.contract === "CDD";
  const count = fixedTermCount(entries);
  const months = runMonths(entries, today);

  return (
    <div className="grid gap-4 md:gap-5">
      {cdd ? (
        <StatGrid>
          <StatTile icon="per-year" label="Fixed-term contracts" value={`${count.contracts} of ${CDD_MAX_CONTRACTS}`} hint="Renewals count as contracts (art. 59)" />
          <StatTile icon="extra" label="Renewals" value={`${count.renewals} of ${CDD_MAX_RENEWALS}`} hint="Exempt contracts aren't counted (art. 60)" />
          <StatTile icon="upcoming" label="Months in this run" value={formatMonths(months)} hint="2-year limit per contract" />
          <TrialTile employee={e} today={today} />
        </StatGrid>
      ) : (
        <div className="grid items-start gap-4 md:gap-5 xl:grid-cols-2">
          <StatGrid className="xl:grid-cols-2">
            <TrialTile employee={e} today={today} />
          </StatGrid>
          <Card>
            <CardHeader title="Contract" description="Under the Burkina Faso Labour Code" />
            <p className="t-14 px-4 py-3 text-fg">
              {e.contract === "CDI"
                ? `Permanent contract since ${formatLong(e.startDate)}`
                : `${e.contract} since ${formatLong(e.startDate)}${e.contractEnd ? ` · until ${formatLong(e.contractEnd)}` : ""}`}
            </p>
          </Card>
        </div>
      )}

      {cdd && count.overLimit ? (
        <Notice tone="danger">Past the limit of {CDD_MAX_CONTRACTS} contracts or {CDD_MAX_RENEWALS} renewals: the contract counts as permanent (art. 59).</Notice>
      ) : null}
      {fixedTermOverrun(e, today) ? (
        e.departure ? (
          // They've left (or are leaving) after the end: nothing left to do but note it
          <Notice tone="warning">Worked past the contract end ({formatLong(e.contractEnd!)}): counted as permanent (art. 59).</Notice>
        ) : (
          <Notice tone="warning">
            Contract ended {formatLong(e.contractEnd!)} · still working means permanent (art. 59). Renew it in writing, record their departure, or change the contract to permanent.
          </Notice>
        )
      ) : null}

      {cdd || entries.length ? (
        <Card>
          <CardHeader
            title="Fixed-term history"
            description="Every CDD, renewal or extension must be in writing (art. 62)"
            actions={
              cdd && canEdit ? (
                <>
                  {entries.length ? (
                    <Button variant="ghost" size="sm" className="h-9 px-3" onClick={() => setAdding("renewal")}>
                      <RepeatIcon /> Renew
                    </Button>
                  ) : null}
                  <Button variant="ghost" size="sm" className="h-9 px-3" onClick={() => setAdding("contract")}>
                    <FilePlus2Icon /> Add a contract
                  </Button>
                </>
              ) : null
            }
          />
          {entries.length === 0 ? (
            <EmptyState icon={<FileSignatureIcon />} title="No contract on file" hint="Add their fixed-term contract to track renewals and limits." />
          ) : (
            <div className="table-scroll overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse">
                <thead>
                  <tr className="h-10 bg-app text-left">
                    <th className="t-14 w-10 px-4 font-medium text-fg-2">#</th>
                    <th className="t-14 px-2 font-medium text-fg-2">Type</th>
                    <th className="t-14 px-2 font-medium text-fg-2">From</th>
                    <th className="t-14 px-2 font-medium text-fg-2">To</th>
                    <th className="t-14 px-2 font-medium text-fg-2">Signed on</th>
                    <th className="t-14 px-2 font-medium text-fg-2">Document</th>
                    <th className="t-14 px-4 font-medium text-fg-2">Exemption</th>
                    {canEdit ? (
                      <th className="w-12 px-2">
                        <span className="sr-only">Edit</span>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {entries.map((x, i) => {
                    const tooLong = fixedTermLengthProblem(x);
                    return (
                      <tr key={x.id} className="border-b border-subtle align-top last:border-0">
                        <td className="t-14 px-4 py-3 text-fg-2 tabular-nums">{i + 1}</td>
                        <td className="t-14 px-2 py-3 text-fg">{x.kind === "renewal" ? "Renewal" : "Contract"}</td>
                        <td className="t-14 px-2 py-3 whitespace-nowrap text-fg tabular-nums">{formatLong(x.from)}</td>
                        <td className="t-14 px-2 py-3 text-fg tabular-nums">
                          <span className="whitespace-nowrap">{x.to ? formatLong(x.to) : "Not fixed"}</span>
                          {tooLong ? <span className="t-12 block text-danger">{tooLong}</span> : null}
                        </td>
                        <td className="t-14 px-2 py-3 text-fg tabular-nums">
                          {x.signedOn ? (
                            <span className="whitespace-nowrap">{formatLong(x.signedOn)}</span>
                          ) : (
                            <span className="t-12 flex items-start gap-1.5 text-warning">
                              <AlertTriangleIcon className="mt-px size-3.5 shrink-0" />
                              {UNSIGNED_WARNING}
                            </span>
                          )}
                        </td>
                        <td className="t-14 max-w-[220px] px-2 py-3 text-fg">
                          {x.documentName ? (
                            <span className="t-12 inline-flex max-w-full min-w-0 items-center gap-1 text-fg-2">
                              <PaperclipIcon className="size-3.5 shrink-0" />
                              <span className="truncate">{x.documentName}</span>
                            </span>
                          ) : (
                            <span className="t-12 text-fg-2">None</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {x.exemption ? (
                            <span className="grid gap-1">
                              <span className="t-12 w-fit rounded-md bg-brand-tint px-1.5 py-0.5 whitespace-nowrap text-brand">{exemptionLabel(x.exemption)}</span>
                              {x.exemptionNote ? <span className="t-12 text-fg-2">{x.exemptionNote}</span> : null}
                            </span>
                          ) : (
                            <span className="t-12 text-fg-2">Counted</span>
                          )}
                        </td>
                        {canEdit ? (
                          <td className="px-2 py-2">
                            <Button variant="ghost" size="sm" className="size-9 p-0" onClick={() => setEditing(x)} aria-label={`Edit entry ${i + 1}`}>
                              <PencilIcon />
                            </Button>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      <FixedTermDialog kind={adding} employee={e} onClose={() => setAdding(null)} />
      <EditFixedTermDialog entry={editing} employee={e} onClose={() => setEditing(null)} />
    </div>
  );
}

/**
 * Record a renewal or a new fixed-term contract. Before saving it shows where the entry leaves
 * them against art. 59; past the limit it can only be saved under an art. 60 exemption.
 */
function FixedTermDialog({ kind, employee: e, onClose }: { kind: FixedTermContract["kind"] | null; employee: Employee; onClose: () => void }) {
  const add = useAppStore((s) => s.addFixedTerm);
  const entries = e.fixedTerms ?? [];
  const [draft, setDraft] = useState<FixedTermDraft>(() => newFixedTermDraft(kind ?? "contract", entries, e.startDate));
  const [showErrors, setShowErrors] = useState(false);
  const [lastKind, setLastKind] = useState(kind);
  // Start afresh each time it opens (setState during render, React's pattern for resetting state)
  if (kind !== lastKind) {
    setLastKind(kind);
    if (kind) {
      setDraft(newFixedTermDraft(kind, entries, e.startDate));
      setShowErrors(false);
    }
  }

  const set = <K extends keyof FixedTermDraft>(k: K, v: FixedTermDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const errors = fixedTermProblems(draft, entries);
  const err = (k: keyof typeof errors) => (showErrors ? errors[k] : null);
  const valid = Object.values(errors).every((x) => !x);
  const preview = fixedTermPreview(draft, entries);
  const renewal = draft.kind === "renewal";

  return (
    <Dialog open={!!kind} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-5 overflow-y-auto p-5 sm:max-w-[560px]">
        <form
          className="contents"
          noValidate
          onSubmit={(ev) => {
            ev.preventDefault();
            setShowErrors(true);
            if (!valid) return;
            add(e.id, toFixedTerm(draft));
            onClose();
          }}
        >
          <DialogHeader className="gap-1.5">
            <DialogTitle className="t-16">{renewal ? `Renew ${e.name}’s contract` : `Add a contract for ${e.name}`}</DialogTitle>
            <DialogDescription className="t-14">
              {renewal ? "A renewal or extension counts as a new contract (art. 59)." : "A new fixed-term contract with the same employer."} It must be in writing (art. 62).
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From" htmlFor="ft-from" error={err("from")}>
              <Input id="ft-from" type="date" value={draft.from} onChange={(ev) => set("from", ev.target.value)} aria-required aria-invalid={!!err("from")} />
            </Field>
            <Field label="To" htmlFor="ft-to" error={err("to")} hint={draft.openEnded ? "Ends with the job or event (art. 56)" : "At most 2 years (art. 61)"}>
              <Input
                id="ft-to"
                type="date"
                min={draft.from}
                value={draft.openEnded ? "" : draft.to}
                disabled={draft.openEnded}
                onChange={(ev) => set("to", ev.target.value)}
                aria-required={!draft.openEnded}
                aria-invalid={!!err("to")}
              />
            </Field>
            <div className="flex items-start gap-2.5 sm:col-span-2">
              <Checkbox id="ft-open" checked={draft.openEnded} onCheckedChange={(v) => set("openEnded", v === true)} className="mt-0.5" />
              <Label htmlFor="ft-open" className="t-14 grid gap-0.5 font-normal text-fg">
                End not fixed in advance
                <span className="t-12 text-fg-2">A specific job whose length can&rsquo;t be known, or one that ends with a future event.</span>
              </Label>
            </div>
            <Field label="Signed on" htmlFor="ft-signed" error={err("signedOn")}>
              <Input id="ft-signed" type="date" value={draft.signedOn} onChange={(ev) => set("signedOn", ev.target.value)} aria-invalid={!!err("signedOn")} />
              {!draft.signedOn ? (
                <span className="t-12 flex items-start gap-1.5 text-warning">
                  <AlertTriangleIcon className="mt-px size-3.5 shrink-0" />
                  {UNSIGNED_WARNING}
                </span>
              ) : null}
            </Field>
            <DocumentField id="ft-doc" value={draft.documentName} onChange={(v) => set("documentName", v)} />
            <Field label="Exemption" htmlFor="ft-exemption" hint="Cases not counted toward the limits (art. 60)" className="sm:col-span-2">
              <Select value={draft.exemption} onValueChange={(v) => set("exemption", v as FixedTermExemption | typeof NO_EXEMPTION)}>
                <SelectTrigger id="ft-exemption" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_EXEMPTION}>None</SelectItem>
                  {EXEMPTIONS.map((x) => (
                    <SelectItem key={x.value} value={x.value}>
                      {x.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {draft.exemption !== NO_EXEMPTION ? (
              <Field label="Note" htmlFor="ft-note" hint="Optional · e.g. who they replace, or the season" className="sm:col-span-2">
                <Textarea id="ft-note" rows={2} value={draft.exemptionNote} onChange={(ev) => set("exemptionNote", ev.target.value)} />
              </Field>
            ) : null}
          </div>

          <p
            role={preview.tone === "error" ? "alert" : "status"}
            className={cn(
              "t-14 rounded-lg border px-3.5 py-3",
              preview.tone === "error"
                ? "border-[var(--status-danger-border)] bg-[var(--status-danger-tint)] text-[var(--status-danger)]"
                : "border-hairline bg-app text-fg",
            )}
          >
            {preview.text}
            {preview.tone !== "error" && draft.from && (draft.openEnded || draft.to) && !errors.to ? (
              <span className="t-12 block text-fg-2">
                {draft.openEnded ? `From ${formatLong(draft.from)}, end not fixed` : `${formatLong(draft.from)} to ${formatLong(draft.to)}`}
                {entries.length ? ` · ${plural(entries.length, "entry", "entries")} on file before this` : ""}
              </span>
            ) : null}
          </p>

          <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
            {showErrors && !valid ? <p className="t-12 mr-auto self-center text-danger">Check the highlighted fields.</p> : null}
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={!!errors.limit}>
              {renewal ? "Record renewal" : "Record contract"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The document picker: a file input that keeps only the name, or the chosen name to remove. */
function DocumentField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Document" htmlFor={value ? undefined : id} hint="Only the file name is kept on record.">
      {value ? (
        <div role="group" aria-label="Document" className="flex min-h-9 items-center gap-2 rounded-lg border border-hairline bg-app px-3 py-1.5">
          <PaperclipIcon className="size-3.5 shrink-0 text-icon" />
          <span className="t-14 min-w-0 flex-1 truncate text-fg">{value}</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange("")} aria-label="Remove the document">
            <XIcon />
          </Button>
        </div>
      ) : (
        <Input
          id={id}
          type="file"
          accept=".pdf,image/*"
          onChange={(ev) => {
            const file = ev.target.files?.[0];
            if (file) onChange(file.name);
          }}
        />
      )}
    </Field>
  );
}

/**
 * Record, after the fact, when a saved entry was signed, its document or its exemption (dates
 * and type stay as recorded).
 */
function EditFixedTermDialog({ entry, employee: e, onClose }: { entry: FixedTermContract | null; employee: Employee; onClose: () => void }) {
  const update = useAppStore((s) => s.updateFixedTerm);
  const entries = e.fixedTerms ?? [];
  const [draft, setDraft] = useState<FixedTermEditDraft>(() => (entry ? toEditDraft(entry) : toEditDraft({ id: "", kind: "contract", from: "" })));
  const [showErrors, setShowErrors] = useState(false);
  const [lastId, setLastId] = useState(entry?.id ?? null);
  // Start from the entry each time it opens (setState during render, React's pattern for resetting state)
  if ((entry?.id ?? null) !== lastId) {
    setLastId(entry?.id ?? null);
    if (entry) {
      setDraft(toEditDraft(entry));
      setShowErrors(false);
    }
  }

  const set = <K extends keyof FixedTermEditDraft>(k: K, v: FixedTermEditDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const errors = entry ? fixedTermEditProblems(draft, entry, entries) : { signedOn: null, limit: null };
  const valid = Object.values(errors).every((x) => !x);

  return (
    <Dialog open={!!entry} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-5 overflow-y-auto p-5 sm:max-w-[560px]">
        <form
          className="contents"
          noValidate
          onSubmit={(ev) => {
            ev.preventDefault();
            setShowErrors(true);
            if (!valid || !entry) return;
            update(e.id, entry.id, toFixedTermPatch(draft));
            onClose();
          }}
        >
          <DialogHeader className="gap-1.5">
            <DialogTitle className="t-16">{entry?.kind === "renewal" ? "Edit renewal" : "Edit contract"}</DialogTitle>
            <DialogDescription className="t-14">
              {entry ? `${formatLong(entry.from)} to ${entry.to ? formatLong(entry.to) : "end not fixed"}` : null}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Signed on" htmlFor="ft-edit-signed" error={showErrors ? errors.signedOn : null}>
              <Input id="ft-edit-signed" type="date" value={draft.signedOn} onChange={(ev) => set("signedOn", ev.target.value)} aria-invalid={showErrors && !!errors.signedOn} />
              {!draft.signedOn ? (
                <span className="t-12 flex items-start gap-1.5 text-warning">
                  <AlertTriangleIcon className="mt-px size-3.5 shrink-0" />
                  {UNSIGNED_WARNING}
                </span>
              ) : null}
            </Field>
            <DocumentField id="ft-edit-doc" value={draft.documentName} onChange={(v) => set("documentName", v)} />
            <Field label="Exemption" htmlFor="ft-edit-exemption" hint="Cases not counted toward the limits (art. 60)" className="sm:col-span-2">
              <Select value={draft.exemption} onValueChange={(v) => set("exemption", v as FixedTermExemption | typeof NO_EXEMPTION)}>
                <SelectTrigger id="ft-edit-exemption" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_EXEMPTION}>None</SelectItem>
                  {EXEMPTIONS.map((x) => (
                    <SelectItem key={x.value} value={x.value}>
                      {x.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {draft.exemption !== NO_EXEMPTION ? (
              <Field label="Note" htmlFor="ft-edit-note" hint="Optional · e.g. who they replace, or the season" className="sm:col-span-2">
                <Textarea id="ft-edit-note" rows={2} value={draft.exemptionNote} onChange={(ev) => set("exemptionNote", ev.target.value)} />
              </Field>
            ) : null}
          </div>

          {errors.limit ? (
            <p role="alert" className="t-14 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-tint)] px-3.5 py-3 text-[var(--status-danger)]">
              {errors.limit}
            </p>
          ) : null}

          <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
            {showErrors && !valid ? <p className="t-12 mr-auto self-center text-danger">Check the highlighted fields.</p> : null}
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={!!errors.limit}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
