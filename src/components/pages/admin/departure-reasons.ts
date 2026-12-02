import { inPostBirthWeeks, onMaternityLeave } from "@/lib/labour-code";
import type { DepartureReason, Employee, LeaveRequest } from "@/lib/types";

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

export const MATERNITY_DISMISSAL_NOTE = "No dismissal during maternity leave (art. 171)";

export const POST_BIRTH_NOTE = "She can't work in the 6 weeks after the birth, even if she agrees (art. 171)";

type Facts = Pick<Employee, "contract" | "contractEnd" | "trialEnd">;

/** Her leave requests, for the maternity rules (art. 171). */
type Leave = Pick<LeaveRequest, "type" | "status" | "from" | "to" | "birthDate">[];

/**
 * A departure that would end a CDD before its term (art. 69). During the trial either party can
 * end it at any time (art. 52), so a departure on or before the trial's last day isn't one.
 */
export function endsFixedTermEarly(e: Facts, date: string): boolean {
  const inTrial = !!e.trialEnd && !!date && date <= e.trialEnd;
  return e.contract === "CDD" && !!e.contractEnd && !!date && date < e.contractEnd && !inTrial;
}

/**
 * The reasons HR can choose for a departure on `date`. During an approved maternity leave the
 * employer can't dismiss her (art. 171), so "Dismissal" isn't offered.
 * ASSUMPTION (to confirm with a labour lawyer): only "Dismissal" is taken out; "Serious
 * misconduct" stays, as do resignation and the other reasons.
 */
export function departureReasons(e: Facts, date: string, leave: Leave = []): DepartureReason[] {
  const reasons = endsFixedTermEarly(e, date) ? EARLY_CDD_REASONS : DEPARTURE_REASONS;
  return onMaternityLeave(leave, date) ? reasons.filter((r) => r !== "Dismissal") : reasons;
}

/** The art. 171 lines to show for a departure on `date`: during maternity leave, and in the 6 weeks after a recorded birth. */
export function maternityDepartureNotes(leave: Leave, date: string): string[] {
  return [onMaternityLeave(leave, date) ? MATERNITY_DISMISSAL_NOTE : null, inPostBirthWeeks(leave, date) ? POST_BIRTH_NOTE : null].filter(
    (n): n is string => !!n,
  );
}

/** How a reason reads in the select: the written agreement is named as art. 69 does when it ends a CDD early. */
export function reasonLabel(reason: DepartureReason, early: boolean): string {
  return early && reason === "Mutual agreement" ? "Written agreement (art. 69)" : reason;
}

/** Keeps the chosen reason when it's still offered for `date`, or picks the first one that is. */
export function allowedReason(e: Facts, date: string, reason: DepartureReason, leave: Leave = []): DepartureReason {
  const offered = departureReasons(e, date, leave);
  return offered.includes(reason) ? reason : offered[0];
}

/** A CDD reaching its term: the end-of-contract payment is due (art. 71). The amount isn't worked out here. */
export function endOfContractPaymentDue(e: Facts, draft: { date: string; reason: DepartureReason }): boolean {
  return e.contract === "CDD" && !!e.contractEnd && draft.date === e.contractEnd && draft.reason === "End of contract";
}
