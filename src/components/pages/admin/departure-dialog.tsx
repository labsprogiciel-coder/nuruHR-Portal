"use client";

import { useState } from "react";
import { Field } from "@/components/dialogs/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { yearsOfService } from "@/lib/labour-code";
import { formatDays, plural } from "@/lib/leave";
import { formatMoney } from "@/lib/money";
import { escapeHtml, frenchDate, openPrintable } from "@/lib/print";
import type { Asset, DepartureReason, Employee, LeaveRequest } from "@/lib/types";
import { useAppStore } from "@/stores/app-store";
import {
  allowedReason,
  departureReasons,
  EARLY_CDD_NOTE,
  END_OF_CONTRACT_PAYMENT,
  endOfContractPaymentDue,
  endsFixedTermEarly,
  maternityDepartureNotes,
  reasonLabel,
} from "./departure-reasons";

export { DEPARTURE_REASONS } from "./departure-reasons";

/**
 * Record that someone is leaving: their last day, why, and what to settle. The leave payout is
 * an estimate on a 30-day month; the final settlement (solde de tout compte) is for HR to confirm.
 */
export function DepartureDialog({
  open,
  employee: e,
  leaveLeft,
  assets,
  leave = [],
  today,
  onClose,
}: {
  open: boolean;
  employee: Employee;
  /** Annual leave days not taken */
  leaveLeft: number;
  /** What they still hold */
  assets: Asset[];
  /** Their leave requests, for the maternity rules (art. 171) */
  leave?: LeaveRequest[];
  today: string;
  onClose: () => void;
}) {
  const record = useAppStore((s) => s.recordDeparture);
  const fixedTermEnding = !!e.contractEnd && e.contractEnd >= today;
  const initialDate = fixedTermEnding ? e.contractEnd! : today;
  const initial = { date: initialDate, reason: allowedReason(e, initialDate, fixedTermEnding ? "End of contract" : "Resignation", leave), note: "" };
  const [draft, setDraft] = useState(initial);
  const [returnAssets, setReturnAssets] = useState(true);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDraft(initial);
      setReturnAssets(true);
    }
  }

  // Before its term, a CDD ends only by written agreement or for serious misconduct (art. 69)
  const early = endsFixedTermEarly(e, draft.date);
  const reasons = departureReasons(e, draft.date, leave);
  const maternityNotes = maternityDepartureNotes(leave, draft.date);
  const setDate = (date: string) => setDraft((d) => ({ ...d, date, reason: allowedReason(e, date, d.reason, leave) }));
  const dateError = !draft.date ? "Pick their last day." : draft.date < e.startDate ? "Their last day can't be before they started." : null;
  const years = yearsOfService(e.startDate, draft.date || today);
  const days = Math.max(0, leaveLeft);
  const payout = Math.round((days * e.monthlySalary) / 30);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-5 overflow-y-auto p-5 sm:max-w-[520px]">
        <form
          className="contents"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (dateError) return;
            record(e.id, { date: draft.date, reason: allowedReason(e, draft.date, draft.reason, leave), note: draft.note.trim() || undefined }, returnAssets);
            onClose();
          }}
        >
          <DialogHeader className="gap-1.5">
            <DialogTitle className="t-16">Record {e.name}&rsquo;s departure</DialogTitle>
            <DialogDescription className="t-14">
              They stay on the team until their last day, then move to former employees. Their file, payslips and history are kept.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Last day worked" htmlFor="dep-date" error={dateError}>
              <Input id="dep-date" type="date" min={e.startDate} value={draft.date} onChange={(ev) => setDate(ev.target.value)} aria-invalid={!!dateError} />
            </Field>
            <Field label="Reason" htmlFor="dep-reason">
              <Select value={draft.reason} onValueChange={(v) => setDraft((d) => ({ ...d, reason: v as DepartureReason }))}>
                <SelectTrigger id="dep-reason" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {reasons.map((r) => (
                    <SelectItem key={r} value={r}>
                      {reasonLabel(r, early)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {early ? <p className="t-12 leading-[1.4] text-fg-2 sm:col-span-2">{EARLY_CDD_NOTE}</p> : null}
            {maternityNotes.map((n) => (
              <p key={n} className="t-12 leading-[1.4] text-fg sm:col-span-2">
                {n}
              </p>
            ))}
            <Field label="Note" htmlFor="dep-note" hint="Optional · only HR sees it" className="sm:col-span-2">
              <Textarea id="dep-note" rows={2} value={draft.note} onChange={(ev) => setDraft((d) => ({ ...d, note: ev.target.value }))} />
            </Field>
          </div>

          <section aria-label="To settle" className="grid gap-3 rounded-lg border border-hairline bg-app p-3.5">
            <p className="t-14 font-medium text-fg">To settle</p>
            <dl className="t-14 grid gap-2">
              <div className="flex justify-between gap-3">
                <dt className="text-fg-2">Time at the company</dt>
                <dd className="text-fg">{years ? plural(years, "year", "years") : "Less than a year"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-fg-2">Leave not taken</dt>
                <dd className="text-right text-fg tabular-nums">
                  {formatDays(days)} {days === 1 ? "day" : "days"}
                  {days > 0 ? <span className="t-12 block text-fg-2">≈ {formatMoney(payout)} leave pay, at salary ÷ 30</span> : null}
                </dd>
              </div>
            </dl>
            {assets.length ? (
              <div className="grid gap-2 border-t border-hairline pt-3">
                <div className="flex items-start gap-2.5">
                  <Checkbox id="dep-assets" checked={returnAssets} onCheckedChange={(v) => setReturnAssets(v === true)} className="mt-0.5" />
                  <Label htmlFor="dep-assets" className="t-14 grid gap-0.5 font-normal text-fg">
                    Mark their equipment as returned
                    <span className="t-12 text-fg-2">{assets.map((a) => a.name).join(", ")}</span>
                  </Label>
                </div>
              </div>
            ) : null}
            {endOfContractPaymentDue(e, draft) ? <p className="t-12 leading-[1.4] text-fg">{END_OF_CONTRACT_PAYMENT}</p> : null}
            <p className="t-12 leading-[1.4] text-fg-2">
              Check the final settlement (solde de tout compte) with your accountant: notice, severance and the exact leave pay depend on the contract and the
              Labour Code.
            </p>
          </section>

          <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={!!dateError}>
              Record departure
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The work certificate (certificat de travail) the employer hands over at the end of a contract:
 * who, which job, from when to when. Opens in a new tab ready to print or save as PDF.
 */
export function printWorkCertificate(e: Employee, company: string, today: string) {
  if (!e.departure) return;
  const body = `
  <p class="company">${escapeHtml(company)}</p>
  <h1>CERTIFICAT DE TRAVAIL</h1>
  <p>Nous soussignés, ${escapeHtml(company)}, certifions que <strong>${escapeHtml(e.name)}</strong> a été employé(e) au sein de notre entreprise
  du <strong>${frenchDate(e.startDate)}</strong> au <strong>${frenchDate(e.departure.date)}</strong>, en qualité de <strong>${escapeHtml(e.jobTitle)}</strong>
  (service ${escapeHtml(e.department)}).</p>
  <p>${escapeHtml(e.name)} nous quitte libre de tout engagement.</p>
  <p>Ce certificat est délivré pour servir et valoir ce que de droit.</p>
  <p class="sign">Fait à ${escapeHtml(e.location)}, le ${frenchDate(today)}<br><br>La Direction<br><span class="muted">(signature et cachet)</span></p>`;
  openPrintable(
    `Certificat de travail – ${e.name}`,
    body,
    `body { font-size: 15px; line-height: 1.6; max-width: 640px; }
  h1 { font-size: 20px; letter-spacing: 2px; text-align: center; margin: 48px 0 40px; }
  .company { font-weight: bold; }
  .sign { margin-top: 64px; text-align: right; }`,
  );
}
