import { describe, expect, it } from "vitest";
import { allowedReason, DEPARTURE_REASONS, departureReasons, endOfContractPaymentDue, endsFixedTermEarly, reasonLabel } from "./departure-reasons";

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
