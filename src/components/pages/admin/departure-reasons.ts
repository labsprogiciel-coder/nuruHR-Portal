import type { DepartureReason, Employee } from "@/lib/types";

export const DEPARTURE_REASONS: DepartureReason[] = [
  "Resignation",
  "End of contract",
  "Dismissal",
  "Serious misconduct",
  "Mutual agreement",
  "Retirement",
  "Other",
];

/** Before its term, a CDD ends only by written agreement of both parties or for serious misconduct (art. 69). */
export const EARLY_CDD_REASONS: DepartureReason[] = ["Mutual agreement", "Serious misconduct"];

export const EARLY_CDD_NOTE = "A fixed-term contract can only end early by written agreement or for serious misconduct (art. 69).";

export const END_OF_CONTRACT_PAYMENT = "End-of-contract payment due, per your collective agreement (art. 71).";

type Facts = Pick<Employee, "contract" | "contractEnd" | "trialEnd">;

/**
 * A departure that would end a CDD before its term (art. 69). During the trial either party can
 * end it at any time (art. 52), so a departure on or before the trial's last day isn't one.
 */
export function endsFixedTermEarly(e: Facts, date: string): boolean {
  const inTrial = !!e.trialEnd && !!date && date <= e.trialEnd;
  return e.contract === "CDD" && !!e.contractEnd && !!date && date < e.contractEnd && !inTrial;
}

/** The reasons HR can choose for a departure on `date`. */
export function departureReasons(e: Facts, date: string): DepartureReason[] {
  return endsFixedTermEarly(e, date) ? EARLY_CDD_REASONS : DEPARTURE_REASONS;
}

/** How a reason reads in the select: the written agreement is named as art. 69 does when it ends a CDD early. */
export function reasonLabel(reason: DepartureReason, early: boolean): string {
  return early && reason === "Mutual agreement" ? "Written agreement (art. 69)" : reason;
}

/** Keeps the chosen reason when it's still offered for `date`, or picks the first one that is. */
export function allowedReason(e: Facts, date: string, reason: DepartureReason): DepartureReason {
  const offered = departureReasons(e, date);
  return offered.includes(reason) ? reason : offered[0];
}

/** A CDD reaching its term: the end-of-contract payment is due (art. 71). The amount isn't worked out here. */
export function endOfContractPaymentDue(e: Facts, draft: { date: string; reason: DepartureReason }): boolean {
  return e.contract === "CDD" && !!e.contractEnd && draft.date === e.contractEnd && draft.reason === "End of contract";
}
