"use client";

import { useState } from "react";
import { PrinterIcon } from "lucide-react";
import { Field } from "@/components/dialogs/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatLong } from "@/lib/dates";
import { yearsOfService } from "@/lib/labour-code";
import { formatDays, plural } from "@/lib/leave";
import { formatMoney } from "@/lib/money";
import { departureInitiator, limitationDate, noticeApplies, noticeEnd, noticeLength, noticeSummary, writtenNotificationApplies } from "@/lib/notice";
import { escapeHtml, frenchDate, openPrintable } from "@/lib/print";
import type { Asset, DepartureNotice, DepartureReason, Employee, LeaveRequest } from "@/lib/types";
import { selectWorkspaceName, useAppStore } from "@/stores/app-store";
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
import { NoticeSummaryView, printNoticeLetter } from "./notice-section";

export { DEPARTURE_REASONS } from "./departure-reasons";

/**
 * Record that someone is leaving: their last day, why, and what to settle. The leave payout is
 * an estimate on a 30-day month; the final settlement (solde de tout compte) is for HR to confirm.
 * A CDI ended by one party also records how it was notified (art. 75) and shows the notice, its
 * indemnities and the art. 84, 87, 89 and 90 lines (see notice.ts). The letter (dismissal, or
 * acknowledgement of a resignation) prints from here before recording, and from the employee
 * file afterwards.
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
  /** Their leave requests, for the maternity rules (art. 171) and leave around the notice (art. 90) */
  leave?: LeaveRequest[];
  today: string;
  onClose: () => void;
}) {
  const record = useAppStore((s) => s.recordDeparture);
  const runs = useAppStore((s) => s.payrollRuns);
  const company = useAppStore(selectWorkspaceName);
  const fixedTermEnding = !!e.contractEnd && e.contractEnd >= today;
  // A CDI outside its trial: a resignation handed over today, served in full (art. 76), so nothing shows as owed until HR edits it
  const noticeServed = noticeEnd(today, noticeLength(e.category));
  const initialDate = fixedTermEnding ? e.contractEnd! : noticeApplies(e, "Resignation", today) && noticeApplies(e, "Resignation", noticeServed) ? noticeServed : today;
  const initial = { date: initialDate, reason: allowedReason(e, initialDate, fixedTermEnding ? "End of contract" : "Resignation", leave), note: "" };
  const initialNotice = { notifiedOn: today, inWriting: true, reasonStated: true, leftEarlyForNewJob: false, motive: "" };
  const [draft, setDraft] = useState(initial);
  const [notice, setNotice] = useState(initialNotice);
  const [returnAssets, setReturnAssets] = useState(true);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDraft(initial);
      setNotice(initialNotice);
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
  // Before their last day they still work with their equipment: it comes back from the Equipment page later
  const assetsLater = !!draft.date && draft.date > today;

  // A CDI ended by one party: written notification (art. 75), notice (art. 76–78, 90)
  const written = !!draft.date && writtenNotificationApplies(e, draft.reason, draft.date);
  const dismissal = departureInitiator(draft.reason) === "employer";
  const noticeError = !written
    ? null
    : !notice.notifiedOn
      ? "Pick the day it was handed over."
      : notice.notifiedOn < e.startDate
        ? "It can't be before they started."
        : notice.notifiedOn > draft.date
          ? "The letter must be handed over on or before their last day."
          : null;
  const recorded: DepartureNotice | undefined = written
    ? {
        notifiedOn: notice.notifiedOn,
        inWriting: notice.inWriting,
        reasonStated: notice.reasonStated,
        ...(draft.reason === "Dismissal" && notice.leftEarlyForNewJob ? { leftEarlyForNewJob: true } : {}),
        ...(notice.motive.trim() ? { motive: notice.motive.trim() } : {}),
        // The category that sets the notice now, kept so a later edit doesn't rewrite it (art. 76, 90)
        ...(e.category ? { category: e.category } : {}),
      }
    : undefined;
  const summary = recorded && !noticeError ? noticeSummary({ employee: e, reason: draft.reason, lastDay: draft.date, notice: recorded, runs, leave }) : null;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-5 overflow-y-auto p-5 sm:max-w-[520px]">
        <form
          className="contents"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (dateError || noticeError) return;
            const reason = allowedReason(e, draft.date, draft.reason, leave);
            record(
              e.id,
              { date: draft.date, reason, note: draft.note.trim() || undefined, ...(recorded && reason === draft.reason ? { notice: recorded } : {}) },
              returnAssets && !assetsLater,
            );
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

          {written ? (
            <section aria-labelledby="dep-notice-title" className="grid gap-3 rounded-lg border border-hairline p-3.5">
              <div className="grid gap-0.5">
                <p id="dep-notice-title" className="t-14 font-medium text-fg">
                  {draft.reason === "Serious misconduct" ? "Dismissal letter" : "Notice (préavis)"}
                </p>
                <p className="t-12 leading-[1.4] text-fg-2">
                  {dismissal ? "The employer" : "The worker"} must notify the end of the contract in writing, stating the reason; the notice runs from the day the letter
                  is handed over (art. 75).
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={dismissal ? "Letter handed over on" : "Resignation received on"} htmlFor="dep-notified" error={noticeError}>
                  <Input
                    id="dep-notified"
                    type="date"
                    min={e.startDate}
                    value={notice.notifiedOn}
                    onChange={(ev) => setNotice((n) => ({ ...n, notifiedOn: ev.target.value }))}
                    aria-invalid={!!noticeError}
                  />
                </Field>
                <Field label="Reason given (motif)" htmlFor="dep-motive" hint="Optional · printed in the letter">
                  <Input
                    id="dep-motive"
                    value={notice.motive}
                    onChange={(ev) => {
                      const motive = ev.target.value;
                      // A reason entered here is printed in the letter, so the letter states it
                      setNotice((n) => ({ ...n, motive, reasonStated: motive.trim() ? true : n.reasonStated }));
                    }}
                  />
                </Field>
              </div>
              <div className="grid gap-2.5">
                <NoticeCheck id="dep-writing" checked={notice.inWriting} onChange={(v) => setNotice((n) => ({ ...n, inWriting: v }))} label="Notified in writing" />
                <NoticeCheck
                  id="dep-stated"
                  checked={notice.reasonStated}
                  onChange={(v) => setNotice((n) => ({ ...n, reasonStated: v }))}
                  label="Reason stated in the letter"
                  hint={
                    notice.reasonStated && !notice.motive.trim()
                      ? "No reason entered above: write it on the dotted line of the printed letter."
                      : !notice.reasonStated && notice.motive.trim()
                        ? "The printed letter states the reason given above."
                        : undefined
                  }
                />
                {draft.reason === "Dismissal" ? (
                  <NoticeCheck
                    id="dep-new-job"
                    checked={notice.leftEarlyForNewJob}
                    onChange={(v) => setNotice((n) => ({ ...n, leftEarlyForNewJob: v }))}
                    label="Left early for a new job (art. 77)"
                    hint="They told you and leave before the end of the notice: they owe no indemnity (art. 77). We assume you owe none for the rest either; to verify."
                  />
                ) : null}
              </div>
              {summary ? <NoticeSummaryView summary={summary} lastDay={draft.date} onUseNoticeEnd={setDate} /> : null}
              {recorded && !noticeError ? (
                <div className="grid gap-1.5">
                  {!notice.inWriting ? (
                    <p className="t-12 leading-[1.4] text-fg-2">
                      Printing the letter and handing it over notifies the ending in writing: then tick &ldquo;Notified in writing&rdquo; and set the day it was
                      handed over.
                    </p>
                  ) : null}
                  <Button type="button" size="sm" className="w-fit" onClick={() => printNoticeLetter(e, { reason: draft.reason, date: draft.date, notice: recorded }, company)}>
                    <PrinterIcon /> {dismissal ? "Print dismissal letter" : "Print acknowledgement"}
                  </Button>
                </div>
              ) : null}
            </section>
          ) : null}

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
                  <Checkbox
                    id="dep-assets"
                    checked={returnAssets && !assetsLater}
                    disabled={assetsLater}
                    onCheckedChange={(v) => setReturnAssets(v === true)}
                    className="mt-0.5"
                  />
                  <Label htmlFor="dep-assets" className="t-14 grid gap-0.5 font-normal text-fg">
                    Mark their equipment as returned
                    <span className="t-12 text-fg-2">{assets.map((a) => a.name).join(", ")}</span>
                    {assetsLater ? (
                      <span className="t-12 text-fg-2">They keep it until their last day: return it to stock from the Equipment page on or after {formatLong(draft.date)}.</span>
                    ) : null}
                  </Label>
                </div>
              </div>
            ) : null}
            {endOfContractPaymentDue(e, draft) ? <p className="t-12 leading-[1.4] text-fg">{END_OF_CONTRACT_PAYMENT}</p> : null}
            {draft.date && !written ? (
              <p className="t-12 leading-[1.4] text-fg-2">Claims about the ending are time-barred after {formatLong(limitationDate(draft.date))} (art. 89).</p>
            ) : null}
            <p className="t-12 leading-[1.4] text-fg-2">
              Check the final settlement (solde de tout compte) with your accountant: notice, severance and the exact leave pay depend on the contract, the
              collective agreement and the Labour Code. Sums shown here are estimates, to verify.
            </p>
          </section>

          <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={!!dateError || !!noticeError}>
              Record departure
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NoticeCheck({ id, checked, onChange, label, hint }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" />
      <Label htmlFor={id} className="t-14 grid gap-0.5 font-normal text-fg">
        {label}
        {hint ? <span className="t-12 text-fg-2">{hint}</span> : null}
      </Label>
    </div>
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
