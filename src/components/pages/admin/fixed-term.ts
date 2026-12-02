import { addDays, formatLong } from "@/lib/dates";
import { CDD_MAX_CONTRACTS, CDD_MAX_RENEWALS, fixedTermCount, fixedTermLengthProblem, nextFixedTermFrom } from "@/lib/labour-code";
import type { Employee, FixedTermContract, FixedTermExemption } from "@/lib/types";

/** The select's value for "no exemption": Radix Select can't use an empty string. */
export const NO_EXEMPTION = "none";

/** The Renew / Add a contract dialog's fields, as typed. */
export type FixedTermDraft = {
  kind: FixedTermContract["kind"];
  from: string;
  to: string;
  /** "End not fixed in advance" (art. 56): no `to`, and no 2-year limit (art. 61) */
  openEnded: boolean;
  signedOn: string;
  documentName: string;
  exemption: FixedTermExemption | typeof NO_EXEMPTION;
  exemptionNote: string;
};

/** The latest entry in the history (they're kept oldest first). */
const latest = (entries: FixedTermContract[]) => entries[entries.length - 1] as FixedTermContract | undefined;

/** A fresh draft: it starts the day after the latest contract ends, or on the start date. */
export function newFixedTermDraft(kind: FixedTermContract["kind"], entries: FixedTermContract[], startDate: string): FixedTermDraft {
  const last = latest(entries);
  return {
    kind,
    from: !last ? startDate : last.to ? addDays(last.to, 1) : "",
    to: "",
    openEnded: false,
    signedOn: "",
    documentName: "",
    exemption: NO_EXEMPTION,
    exemptionNote: "",
  };
}

/** The entry the draft records. */
export function toFixedTerm(d: FixedTermDraft): Omit<FixedTermContract, "id"> {
  const exemption = d.exemption === NO_EXEMPTION ? undefined : d.exemption;
  return {
    kind: d.kind,
    from: d.from,
    to: d.openEnded ? undefined : d.to,
    signedOn: d.signedOn || undefined,
    documentName: d.documentName.trim() || undefined,
    exemption,
    exemptionNote: exemption ? d.exemptionNote.trim() || undefined : undefined,
  };
}

export const PAST_LIMIT =
  "Past the limit: this would make the contract permanent (art. 59). Record an exemption or change the contract to permanent.";

/**
 * What the entry would make, before saving: "Renewal 2 of 2 · the last one", an exempt entry, or
 * the art. 59 error once past the limits (which blocks saving: see fixedTermProblems).
 */
export function fixedTermPreview(d: FixedTermDraft, entries: FixedTermContract[]): { tone: "info" | "error"; text: string } {
  if (d.exemption !== NO_EXEMPTION) return { tone: "info", text: "Exempt (art. 60) · not counted toward the limits" };
  const after = fixedTermCount([...entries, toFixedTerm(d)]);
  if (after.overLimit) return { tone: "error", text: PAST_LIMIT };
  const last = after.contracts === CDD_MAX_CONTRACTS || (d.kind === "renewal" && after.renewals === CDD_MAX_RENEWALS);
  const position = d.kind === "renewal" ? `Renewal ${after.renewals} of ${CDD_MAX_RENEWALS}` : `Contract ${after.contracts} of ${CDD_MAX_CONTRACTS}`;
  return { tone: "info", text: last ? `${position} · the last one` : position };
}

/** What's wrong with the draft, if anything. A missing signature only warns (art. 62). */
export function fixedTermProblems(d: FixedTermDraft, entries: FixedTermContract[]) {
  const last = latest(entries);
  // It must start after the previous one: after its end, or after its start when that's open
  const after = last ? (last.to ?? last.from) : null;
  return {
    from: !d.from
      ? "Pick the first day."
      : after && d.from <= after
        ? `Start after ${formatLong(after)}, when the previous contract ${last?.to ? "ends" : "starts"}.`
        : null,
    to: d.openEnded
      ? null
      : !d.to
        ? "Pick the last day, or tick “End not fixed in advance”."
        : d.from && d.to < d.from
          ? "The end can't be before the start."
          : fixedTermLengthProblem(d),
    signedOn: d.signedOn && !d.openEnded && d.to && d.signedOn > d.to ? "It must be signed by its last day." : null,
    limit: fixedTermPreview(d, entries).tone === "error" ? PAST_LIMIT : null,
  };
}

/**
 * The employee dialog's work visa check: a non-national's CDD needs the visa before work starts
 * (art. 63–65). A CDI's visa date is only used for the renewal alert (art. 73).
 */
export function visaProblem(d: { contract: string; nonNational: boolean; workVisaOn: string; startDate: string }): string | null {
  if (!d.nonNational || d.contract !== "CDD" || !d.workVisaOn || !d.startDate) return null;
  return d.workVisaOn > d.startDate ? "The visa must be obtained before work starts (art. 63-65)" : null;
}

/**
 * How the employee dialog handles a fixed-term end, given the saved record:
 * - "managed": already a CDD with a history; the end follows the latest entry (Contract tab).
 * - "switch": back on a CDD with a history from another contract type; the end typed here starts
 *   a new contract from `from` (see withFixedTerms in the store).
 * - "first": a CDD with no history; the end typed here makes its first contract, from the start.
 * - "other": not a CDD.
 */
export function contractEndMode(
  contract: string,
  saved: Pick<Employee, "contract" | "fixedTerms"> | undefined,
  today: string,
): { mode: "managed" | "switch" | "first" | "other"; from?: string } {
  const entries = saved?.fixedTerms ?? [];
  if (contract !== "CDD") return { mode: "other" };
  if (!entries.length) return { mode: "first" };
  if (saved?.contract === "CDD") return { mode: "managed" };
  return { mode: "switch", from: nextFixedTermFrom(entries, today) };
}

export const SWITCH_PAST_LIMIT =
  "Past the limit: leave this empty, then record the contract from the Contract tab with an exemption (art. 59-60).";

/** Whether one more counted contract would pass the art. 59 limits. */
export function newContractPastLimit(entries: Pick<FixedTermContract, "kind" | "exemption">[] | undefined): boolean {
  return fixedTermCount([...(entries ?? []), { kind: "contract" }]).overLimit;
}

/**
 * The contract end the employee dialog saves: none for a CDI, the saved one for a CDD whose end
 * the Contract tab manages, or the one typed.
 */
export function contractEndToSave(
  d: { contract: string; contractEnd: string },
  saved: Pick<Employee, "contract" | "contractEnd" | "fixedTerms"> | undefined,
  today: string,
): string | undefined {
  if (d.contract === "CDI") return undefined;
  return contractEndMode(d.contract, saved, today).mode === "managed" ? saved?.contractEnd : d.contractEnd || undefined;
}

/**
 * The employee dialog's start date and contract end checks.
 * The end is needed for any fixed-term contract other than a CDD managed in the Contract tab, and
 * a CDD's must keep to two years (art. 61). When a history's first contract moves with the start
 * date, the start can't pass that contract's end (or the next contract's start), and the contract
 * still keeps to two years.
 */
export function employeeContractProblems(
  d: { contract: string; startDate: string; contractEnd: string },
  saved: Pick<Employee, "contract" | "startDate" | "fixedTerms"> | undefined,
  today: string,
): { startDate: string | null; contractEnd: string | null } {
  const { mode, from } = contractEndMode(d.contract, saved, today);
  const entries = saved?.fixedTerms ?? [];
  const first = entries[0];
  const second = entries[1];
  const moves = d.contract === "CDD" && !!first && !!saved && first.from === saved.startDate && d.startDate !== saved.startDate;
  const startDate =
    moves && d.startDate && ((first.to && d.startDate > first.to) || (second && d.startDate >= second.from))
      ? "The start date must be before the first contract ends."
      : moves && d.startDate && first.to
        ? fixedTermLengthProblem({ from: d.startDate, to: first.to })
        : null;
  if (d.contract === "CDI" || mode === "managed") return { startDate, contractEnd: null };
  // Back on a CDD with the limits reached: a new counted contract would pass them (art. 59), so
  // it's left empty here and recorded with its exemption from the Contract tab (art. 60)
  if (mode === "switch" && newContractPastLimit(entries)) return { startDate, contractEnd: d.contractEnd ? SWITCH_PAST_LIMIT : null };
  const begins = mode === "switch" ? from! : d.startDate;
  const contractEnd = !d.contractEnd
    ? "A fixed-term contract needs an end date."
    : d.contractEnd <= begins
      ? mode === "switch"
        ? `The new contract starts ${formatLong(begins)}: end it after that.`
        : "The end date must be after the start date."
      : d.contract === "CDD"
        ? fixedTermLengthProblem({ from: begins, to: d.contractEnd })
        : null;
  return { startDate, contractEnd };
}

/** What can be changed on a saved entry: its signature, document and exemption. */
export type FixedTermEditDraft = Pick<FixedTermDraft, "signedOn" | "documentName" | "exemption" | "exemptionNote">;

export function toEditDraft(x: FixedTermContract): FixedTermEditDraft {
  return { signedOn: x.signedOn ?? "", documentName: x.documentName ?? "", exemption: x.exemption ?? NO_EXEMPTION, exemptionNote: x.exemptionNote ?? "" };
}

/** The changes the edit records. */
export function toFixedTermPatch(d: FixedTermEditDraft): Pick<FixedTermContract, "signedOn" | "documentName" | "exemption" | "exemptionNote"> {
  const exemption = d.exemption === NO_EXEMPTION ? undefined : d.exemption;
  return {
    signedOn: d.signedOn || undefined,
    documentName: d.documentName.trim() || undefined,
    exemption,
    exemptionNote: exemption ? d.exemptionNote.trim() || undefined : undefined,
  };
}

/**
 * What's wrong with editing a saved entry: it must be signed by its last day, and taking off an
 * exemption can't pass the art. 59 limits when the history was within them.
 */
export function fixedTermEditProblems(d: FixedTermEditDraft, entry: FixedTermContract, entries: FixedTermContract[]) {
  const edited = entries.map((x) => (x.id === entry.id ? { ...x, ...toFixedTermPatch(d) } : x));
  return {
    signedOn: d.signedOn && entry.to && d.signedOn > entry.to ? "It must be signed by its last day." : null,
    limit: fixedTermCount(edited).overLimit && !fixedTermCount(entries).overLimit ? PAST_LIMIT : null,
  };
}
