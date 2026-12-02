import { describe, expect, it } from "vitest";
import {
  allowedReason,
  DEPARTURE_REASONS,
  departureReasons,
  endOfContractPaymentDue,
  endsFixedTermEarly,
  MATERNITY_DISMISSAL_NOTE,
  maternityDepartureNotes,
  POST_BIRTH_NOTE,
  reasonLabel,
} from "./departure-reasons";

const cdd = { contract: "CDD" as const, contractEnd: "2026-12-31" };

describe("departure reasons for a fixed-term contract (art. 69, 71)", () => {
  it("offers only written agreement or serious misconduct before the term", () => {
    expect(endsFixedTermEarly(cdd, "2026-11-30")).toBe(true);
    expect(departureReasons(cdd, "2026-11-30")).toEqual(["Mutual agreement", "Serious misconduct"]);
    expect(reasonLabel("Mutual agreement", true)).toBe("Written agreement (art. 69)");
    expect(reasonLabel("Mutual agreement", false)).toBe("Mutual agreement");
    // On or after the term, and for other contracts, every reason
    expect(departureReasons(cdd, "2026-12-31")).toBe(DEPARTURE_REASONS);
    expect(departureReasons(cdd, "2027-01-15")).toBe(DEPARTURE_REASONS);
    expect(departureReasons({ contract: "CDI" }, "2026-11-30")).toBe(DEPARTURE_REASONS);
    expect(departureReasons({ contract: "Intern", contractEnd: "2026-12-31" }, "2026-11-30")).toBe(DEPARTURE_REASONS);
    expect(departureReasons({ contract: "CDD" }, "2026-11-30")).toBe(DEPARTURE_REASONS);
    expect(DEPARTURE_REASONS).toContain("Serious misconduct");
  });

  it("switches to an allowed reason when the date moves before the term", () => {
    expect(allowedReason(cdd, "2026-11-30", "End of contract")).toBe("Mutual agreement");
    expect(allowedReason(cdd, "2026-11-30", "Serious misconduct")).toBe("Serious misconduct");
    expect(allowedReason(cdd, "2026-12-31", "End of contract")).toBe("End of contract");
  });

  it("offers every reason during the trial, which either party can end (art. 52)", () => {
    const trial = { ...cdd, trialEnd: "2026-03-31" };
    expect(endsFixedTermEarly(trial, "2026-03-15")).toBe(false);
    expect(endsFixedTermEarly(trial, "2026-03-31")).toBe(false);
    expect(departureReasons(trial, "2026-03-31")).toBe(DEPARTURE_REASONS);
    expect(allowedReason(trial, "2026-03-15", "Resignation")).toBe("Resignation");
    // Once the trial is over, art. 69 applies again
    expect(endsFixedTermEarly(trial, "2026-04-01")).toBe(true);
    expect(allowedReason(trial, "2026-04-01", "Resignation")).toBe("Mutual agreement");
  });

  it("reminds HR of the end-of-contract payment only at the term", () => {
    expect(endOfContractPaymentDue(cdd, { date: "2026-12-31", reason: "End of contract" })).toBe(true);
    expect(endOfContractPaymentDue(cdd, { date: "2026-12-31", reason: "Resignation" })).toBe(false);
    expect(endOfContractPaymentDue(cdd, { date: "2026-12-30", reason: "End of contract" })).toBe(false);
    expect(endOfContractPaymentDue({ contract: "Intern", contractEnd: "2026-12-31" }, { date: "2026-12-31", reason: "End of contract" })).toBe(false);
  });
});

describe("departure reasons during maternity leave (art. 171)", () => {
  const cdi = { contract: "CDI" as const };
  const leave = [{ type: "Maternity" as const, status: "approved" as const, from: "2027-01-11", to: "2027-04-18", birthDate: "2027-03-20" }];

  it("doesn't offer dismissal while she's on approved maternity leave", () => {
    expect(departureReasons(cdi, "2027-02-01", leave)).not.toContain("Dismissal");
    expect(departureReasons(cdi, "2027-02-01", leave)).toEqual(DEPARTURE_REASONS.filter((r) => r !== "Dismissal"));
    expect(departureReasons(cdi, "2027-02-01", leave)).toContain("Resignation");
    expect(allowedReason(cdi, "2027-02-01", "Dismissal", leave)).toBe("Resignation");
    expect(maternityDepartureNotes(leave, "2027-02-01")).toEqual([MATERNITY_DISMISSAL_NOTE]);
    // Before and after the leave, every reason
    expect(departureReasons(cdi, "2027-01-10", leave)).toBe(DEPARTURE_REASONS);
    expect(departureReasons(cdi, "2027-04-19", leave)).toBe(DEPARTURE_REASONS);
    // A pending request doesn't count
    expect(departureReasons(cdi, "2027-02-01", [{ ...leave[0], status: "pending" as const }])).toBe(DEPARTURE_REASONS);
    // Early end of a CDD: the art. 69 reasons, none of which is dismissal
    expect(departureReasons({ contract: "CDD", contractEnd: "2027-12-31" }, "2027-02-01", leave)).toEqual(["Mutual agreement", "Serious misconduct"]);
  });

  it("says she can't work in the 6 weeks after a recorded birth", () => {
    expect(maternityDepartureNotes(leave, "2027-04-10")).toEqual([MATERNITY_DISMISSAL_NOTE, POST_BIRTH_NOTE]);
    // After the leave, still inside the 6 weeks (to Apr 30): information only, every reason offered
    expect(maternityDepartureNotes(leave, "2027-04-25")).toEqual([POST_BIRTH_NOTE]);
    expect(departureReasons(cdi, "2027-04-25", leave)).toBe(DEPARTURE_REASONS);
    expect(maternityDepartureNotes(leave, "2027-05-01")).toEqual([]);
  });
});
