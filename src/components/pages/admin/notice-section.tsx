"use client";

import { AlertTriangleIcon } from "lucide-react";
import { formatLong, formatRange } from "@/lib/dates";
import { plural } from "@/lib/leave";
import { formatMoney } from "@/lib/money";
import {
  departureInitiator,
  limitationDate,
  noticeEnd,
  noticeCategory,
  noticeLength,
  noticeLengthLabel,
  otherParty,
  partyLabel,
  type Initiator,
  type NoticeSpan,
  type NoticeSummary,
} from "@/lib/notice";
import { escapeHtml, frenchDate, openPrintable } from "@/lib/print";
import type { DepartureNotice, DepartureReason, Employee } from "@/lib/types";

/** One line of the notice summary: what, the figure, and an optional note. Its own term/value list. */
function Row({ label, value, note, warn }: { label: string; value: React.ReactNode; note?: React.ReactNode; warn?: boolean }) {
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
      <dt className="text-fg-2">{label}</dt>
      <dd className={`text-right tabular-nums ${warn ? "text-warning" : "text-fg"}`}>{value}</dd>
      {note ? <dd className="t-12 col-span-2 leading-[1.4] text-fg-2">{note}</dd> : null}
    </dl>
  );
}

/** How the art. 78 estimate is worked out, labelled as an assumption */
function indemnityBasis(length: NoticeSpan): string {
  const how = "days" in length ? "average pay ÷ 30 a day" : `${noticeLengthLabel(length)} of average pay, pro-rated over the days of the notice`;
  return `Estimate on ${how}, to verify: art. 78 owes the pay and benefits of all kinds the worker would have had for the notice not observed.`;
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className="t-12 flex items-start gap-1.5 leading-[1.4] text-warning">
      <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/**
 * What the notice means in days and money (art. 76–90), for the departure dialog. Sums are
 * estimates on the average monthly pay (art. 85); the settlement is for HR to confirm.
 */
export function NoticeSummaryView({ summary: s, lastDay, onUseNoticeEnd }: { summary: NoticeSummary; lastDay: string; onUseNoticeEnd?: (end: string) => void }) {
  const n = s.notice;
  return (
    <div className="t-14 grid gap-2.5">
      {n ? (
        <>
          <Row
            label="Notice (art. 76)"
            value={`${noticeLengthLabel(n.length)} · ends ${formatLong(n.end)}`}
            note={n.length.assumed ? "Category not set: assumed 1 month, to verify. Set the category on the employee file." : undefined}
            warn={n.length.assumed}
          />
          <Row label="Days off to look for a job (art. 77)" value={plural(n.freeDays, "working day", "working days")} note="2 working days a week of notice, on full pay. Full weeks counted; to verify." />
          {n.shortfallDays > 0 ? (
            <Row
              label="Notice not observed (art. 78)"
              value={n.indemnity ? formatMoney(n.indemnity.amount) : "Nothing owed"}
              warn={!!n.indemnity}
              note={
                n.indemnity
                  ? `${plural(n.shortfallDays, "day", "days")} before the end of the notice: owed by ${partyLabel(n.indemnity.owedBy)} to ${partyLabel(otherParty(n.indemnity.owedBy))} (indemnité compensatrice de préavis). ${indemnityBasis(n.length)}`
                  : `${plural(n.shortfallDays, "day", "days")} early: a dismissed worker who leaves for a new job owes no indemnity (art. 77). We assume the employer owes nothing for the rest of the notice either; to verify.`
              }
            />
          ) : null}
          {n.shortfallDays > 0 && onUseNoticeEnd ? (
            <button type="button" className="t-12 w-fit text-brand underline" onClick={() => onUseNoticeEnd(n.end)}>
              Make {formatLong(n.end)}, the end of the notice, their last day
            </button>
          ) : null}
        </>
      ) : (
        <p className="t-12 leading-[1.4] text-fg">
          No notice is due for serious misconduct (faute lourde, art. 79), subject to the court&rsquo;s assessment. The dismissal must still be notified in writing,
          stating the reason (art. 75).
        </p>
      )}
      {s.surcharge ? (
        <Row
          label="Ended around annual leave (art. 90)"
          value={`+ ${formatMoney(s.surcharge.amount)}`}
          warn
          note={`Notified ${s.surcharge.when === "during" ? "during" : "less than 15 days before"} their annual leave (${formatRange(s.surcharge.leave.from, s.surcharge.leave.to)}): the notice indemnity grows by ${s.surcharge.basis}, owed by ${partyLabel(s.surcharge.owedBy)}. To verify: ${s.surcharge.assumed ? "category not set, so " : ""}paid by the month is assumed unless the category is paid by the hour or day.`}
        />
      ) : null}
      {s.irregularity ? (
        <Row
          label="Irregular ending (art. 83, 84)"
          value={formatMoney(s.irregularity.amount)}
          warn
          note={`${s.irregularity.missing.map((m) => (m === "writing" ? "Not notified in writing" : "Reason not stated in the letter")).join(" and ")}: ${partyLabel(s.irregularity.owedBy)} owes ${partyLabel(otherParty(s.irregularity.owedBy))} ${plural(s.irregularity.months, "month", "months")} of average pay.`}
        />
      ) : null}
      {s.resignationReasonMissing ? <Warning>The letter should state the reason (art. 75). The Code sets no sum for this; to verify.</Warning> : null}
      {s.severance ? <p className="t-12 leading-[1.4] text-fg">{s.severance}</p> : null}
      {s.damagesCaps ? (
        <p className="t-12 leading-[1.4] text-fg-2">
          If a court finds the dismissal abusive (art. 80, 82), it sets damages on top of notice and severance: at most {formatMoney(s.damagesCaps.employer)} (24 months)
          when the employer is at fault, {formatMoney(s.damagesCaps.worker)} (6 months) when the worker is (art. 87). For information only.
        </p>
      ) : null}
      <Row
        label="Average monthly pay (art. 85)"
        value={formatMoney(s.pay.monthly)}
        note={
          s.pay.fallback
            ? "No closed payslip in the 6 months before the last day: current salary and allowances, transport left out. To verify."
            : `Over ${plural(s.pay.months, "closed month", "closed months")} of the 6 before the last day${s.pay.sinceHire ? " (since hire)" : ""}: base, allowances other than transport, overtime and bonus. To verify.`
        }
      />
      <Row label="Claims time-barred after" value={`${formatLong(limitationDate(lastDay))} (art. 89)`} />
    </div>
  );
}

/** The notice summary on the employee file once a departure with a notice is recorded. */
export function noticeRows(
  e: Pick<Employee, "category">,
  dep: { reason: DepartureReason; date: string; notice?: DepartureNotice },
  summary: NoticeSummary | null = null,
): [string, React.ReactNode][] {
  const rows: [string, React.ReactNode][] = [];
  const n = dep.notice;
  if (n) {
    rows.push(["Notified on", formatLong(n.notifiedOn)]);
    if (dep.reason !== "Serious misconduct") {
      const length = noticeLength(noticeCategory(e, n));
      const end = noticeEnd(n.notifiedOn, length);
      rows.push([
        "Notice (art. 76)",
        <span key="notice" className="grid gap-0.5">
          <span>
            {noticeLengthLabel(length)} · ends {formatLong(end)}
          </span>
          {length.assumed ? <span className="t-12 text-warning">Category not set: assumed 1 month, to verify</span> : null}
          {dep.date < end ? (
            <span className="t-12 text-fg-2">
              Last day before the end of the notice{n.leftEarlyForNewJob ? ": left early for a new job (art. 77)" : " (art. 78)"}
            </span>
          ) : null}
        </span>,
      ]);
    } else {
      rows.push(["Notice", "None for serious misconduct (art. 79)"]);
    }
    const missing = [!n.inWriting ? "not notified in writing" : null, !n.reasonStated ? "reason not stated" : null].filter(Boolean).join(", ");
    rows.push([
      "Letter (art. 75)",
      missing ? (
        <span key="letter" className="inline-flex items-start gap-1.5 text-warning">
          <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {missing[0].toUpperCase() + missing.slice(1)} (art. 83, 84)
        </span>
      ) : (
        "In writing, reason stated"
      ),
    ]);
    const owed = (amount: number, by: Initiator) => `${formatMoney(amount)} · owed by ${partyLabel(by)}`;
    if (summary?.notice?.indemnity) rows.push(["Notice not observed (art. 78)", owed(summary.notice.indemnity.amount, summary.notice.indemnity.owedBy)]);
    if (summary?.surcharge) rows.push(["Ended around annual leave (art. 90)", `+ ${owed(summary.surcharge.amount, summary.surcharge.owedBy)}`]);
    if (summary?.irregularity) rows.push(["Irregular ending (art. 84)", owed(summary.irregularity.amount, summary.irregularity.owedBy)]);
  }
  rows.push(["Claims time-barred after", `${formatLong(limitationDate(dep.date))} (art. 89)`]);
  return rows;
}

const frenchLength = (length: NoticeSpan) => {
  if ("days" in length) return length.days === 8 ? "huit (8) jours" : `${length.days} jours`;
  return length.months === 1 ? "un (1) mois" : length.months === 3 ? "trois (3) mois" : `${length.months} mois`;
};

const DOTS = "……………………………………………………………………………………";

/**
 * The written notification of the end of a CDI (art. 75): a dismissal letter with its notice, a
 * dismissal for serious misconduct (no notice, art. 79), or the employer's acknowledgement of a
 * resignation. In French, ready to print or save as PDF. Without a recorded reason (motif), the
 * letter leaves a line to fill in by hand. A last day before the end of the notice is stated too:
 * on a dismissal the rest is waived and paid (art. 78) or left for a new job (art. 77); on a
 * resignation the notice not served is owed (art. 78). The notice follows the recorded category.
 */
export function printNoticeLetter(
  e: Pick<Employee, "name" | "sex" | "jobTitle" | "location" | "category">,
  dep: { reason: DepartureReason; date: string; notice: DepartureNotice },
  company: string,
) {
  const initiator = departureInitiator(dep.reason);
  if (!initiator) return;
  const n = dep.notice;
  const length = noticeLength(noticeCategory(e, n));
  const end = noticeEnd(n.notifiedOn, length);
  // A last day before the end of the notice: the rest of it isn't served (art. 77, 78)
  const early = dep.date < end;
  const lastDay = frenchDate(dep.date);
  const motive = n.motive?.trim() ? `<strong>${escapeHtml(n.motive.trim())}</strong>` : DOTS;
  const civility = e.sex === "female" ? "Madame" : e.sex === "male" ? "Monsieur" : "Madame, Monsieur";
  const name = escapeHtml(e.name);
  const notified = frenchDate(n.notifiedOn);
  const dispensed = e.sex === "female" ? "dispensée" : e.sex === "male" ? "dispensé" : "dispensé(e)";
  const duringNotice = `Pendant le préavis, chaque partie reste tenue de ses obligations (article 77). Vous disposez de deux jours ouvrables par semaine, avec plein salaire, pour rechercher un emploi.`;

  let title: string;
  let subject: string;
  let paragraphs: string[];
  if (dep.reason === "Serious misconduct") {
    title = "LETTRE DE LICENCIEMENT";
    subject = "Notification de licenciement pour faute lourde";
    paragraphs = [
      `Nous vous notifions par la présente votre licenciement pour faute lourde, pour le motif suivant : ${motive}.`,
      `Conformément à l'article 79 du Code du travail, ce licenciement intervient sans préavis. Votre contrat prend fin le <strong>${frenchDate(dep.date)}</strong>.`,
      `Les sommes qui vous restent dues, ainsi que votre certificat de travail, sont tenues à votre disposition.`,
    ];
  } else if (initiator === "employer") {
    title = "LETTRE DE LICENCIEMENT";
    subject = "Notification de licenciement et du préavis";
    paragraphs = [
      `Nous vous notifions par la présente votre licenciement, pour le motif suivant : ${motive}.`,
      `Conformément aux articles 75 et 76 du Code du travail, vous bénéficiez d'un préavis de <strong>${frenchLength(length)}</strong>, qui court à compter de la remise de la présente lettre, le <strong>${notified}</strong>, et prend fin le <strong>${frenchDate(end)}</strong>.`,
      // An early departure for a new job (art. 77) happens after this letter is handed over: it is
      // shown on the file, not reported here. Only the employer's waiver (art. 78) is decided now.
      ...(early && !n.leftEarlyForNewJob
        ? [
            `Votre dernier jour de travail est fixé au <strong>${lastDay}</strong> : vous serez ${dispensed} d'effectuer le reste du préavis, qui vous sera payé (article 78).`,
            duringNotice,
          ]
        : [
            `${duringNotice} Si vous devez occuper immédiatement un nouvel emploi, vous pourrez quitter l'entreprise avant la fin du préavis, après nous en avoir informés, sans payer d'indemnité (article 77).`,
          ]),
    ];
  } else {
    title = "ACCUSÉ DE RÉCEPTION DE DÉMISSION";
    subject = "Votre démission";
    paragraphs = [
      `Nous accusons réception de votre lettre de démission, qui nous a été remise le <strong>${notified}</strong>, pour le motif suivant : ${motive}.`,
      `Conformément aux articles 75 et 76 du Code du travail, votre préavis de <strong>${frenchLength(length)}</strong> court à compter de cette date et prend fin le <strong>${frenchDate(end)}</strong>.`,
      early
        ? `Votre dernier jour de travail est fixé au <strong>${lastDay}</strong>, avant la fin du préavis : conformément à l'article 78, vous êtes redevable d'une indemnité correspondant au préavis non effectué.`
        : `${duringNotice} Si vous souhaitez partir avant la fin du préavis, une indemnité correspondant au préavis non effectué est due (article 78).`,
      ...(early ? [duringNotice] : []),
    ];
  }

  const body = `
  <p class="company">${escapeHtml(company)}</p>
  <p class="to">${civility === "Madame, Monsieur" ? "" : `${civility} `}${name}<br>${escapeHtml(e.jobTitle)}</p>
  <p class="place">${escapeHtml(e.location)}, le ${notified}</p>
  <h1>${title}</h1>
  <p><strong>Objet :</strong> ${subject}${initiator === "employer" ? "<br><span class=\"muted\">Remise en main propre contre décharge</span>" : ""}</p>
  <p>${civility},</p>
  ${paragraphs.map((p) => `<p>${p}</p>`).join("\n  ")}
  <p>Nous vous prions d'agréer, ${civility}, l'expression de nos salutations distinguées.</p>
  <div class="sign">
    <p>La Direction<br><span class="muted">(signature et cachet)</span></p>
    ${initiator === "employer" ? `<p>Reçu en main propre le ${"…".repeat(12)}<br><span class="muted">Signature du travailleur</span></p>` : ""}
  </div>`;
  openPrintable(
    `${title === "LETTRE DE LICENCIEMENT" ? "Lettre de licenciement" : "Accusé de réception de démission"} – ${e.name}`,
    body,
    `body { font-size: 15px; line-height: 1.6; max-width: 640px; }
  h1 { font-size: 18px; letter-spacing: 2px; text-align: center; margin: 40px 0 28px; }
  .company { font-weight: bold; }
  .to { margin-left: 55%; }
  .place { text-align: right; }
  .sign { margin-top: 56px; display: flex; justify-content: space-between; gap: 24px; }`,
  );
}
