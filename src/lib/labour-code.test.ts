import { describe, expect, it } from "vitest";
import {
  CDD_MAX_MONTHS,
  currentRun,
  dependentChildCount,
  fixedTermAtLimit,
  fixedTermCount,
  fixedTermLastDay,
  fixedTermLengthProblem,
  monthsSpan,
  runMonths,
  visaRenewalDue,
  latestTrialEnd,
  TRIAL_DAYS_HOURLY,
  trialLastDay,
  trialLengthDays,
  underYoungMotherAge,
  YOUNG_MOTHER_DAYS_PER_CHILD,
  youngMotherBonusDays,
} from "./labour-code";
import type { Dependent, FixedTermExemption } from "./types";

const child = (d: Partial<Dependent>) => ({ employeeId: "emp-a", relationship: "child" as const, status: "approved" as const, ...d });

describe("young-mother leave bonus (art. 182)", () => {
  it("takes the age on 1 January of the leave year", () => {
    // Turns 22 on 1 January 2026: no longer under 22 that year
    expect(underYoungMotherAge("2004-01-01", "2026-06-15")).toBe(false);
    // Turns 22 on 2 January 2026: still 21 on 1 January, so the whole of 2026 counts
    expect(underYoungMotherAge("2004-01-02", "2026-06-15")).toBe(true);
    expect(underYoungMotherAge("2004-01-02", "2026-12-31")).toBe(true);
    expect(underYoungMotherAge("2004-01-02", "2027-01-01")).toBe(false);
  });

  it("counts approved children only", () => {
    const register = [
      child({}),
      child({ status: "declared" }),
      child({ status: "rejected" }),
      child({ relationship: "spouse" }),
      child({ relationship: "other" }),
      child({ employeeId: "emp-b" }),
      // Not tied to the IUTS switch
      { ...child({}), countsForIuts: false },
    ];
    expect(dependentChildCount(register, "emp-a")).toBe(2);
    expect(dependentChildCount(register, "emp-b")).toBe(1);
    expect(dependentChildCount([], "emp-a")).toBe(0);
  });

  it("gives 2 days per child to women under 22 only", () => {
    const today = "2026-10-26";
    const her = { sex: "female" as const, birthDate: "2005-04-10", children: 2 };
    expect(youngMotherBonusDays(her, today)).toBe(2 * YOUNG_MOTHER_DAYS_PER_CHILD);
    expect(youngMotherBonusDays({ ...her, children: 1 }, today)).toBe(2);
    expect(youngMotherBonusDays({ ...her, children: 0 }, today)).toBe(0);
    expect(youngMotherBonusDays({ ...her, sex: "male" }, today)).toBe(0);
    expect(youngMotherBonusDays({ ...her, sex: undefined }, today)).toBe(0);
    expect(youngMotherBonusDays({ ...her, birthDate: undefined }, today)).toBe(0);
    expect(youngMotherBonusDays({ ...her, birthDate: "2004-01-01" }, today)).toBe(0);
    expect(youngMotherBonusDays({ ...her, birthDate: "2004-01-02" }, today)).toBe(4);
    expect(youngMotherBonusDays(undefined, today)).toBe(0);
  });
});

describe("trial period (art. 49 and 50)", () => {
  it("lasts 8 days when paid by the hour or day", () => {
    expect(TRIAL_DAYS_HOURLY).toBe(8);
    expect(trialLastDay("2027-02-01", "hourly")).toBe("2027-02-08");
    expect(trialLastDay("2027-02-25", "hourly")).toBe("2027-03-04");
    expect(trialLengthDays("2027-02-01", "hourly")).toBe(8);
  });

  it("lasts one calendar month for staff, across month ends", () => {
    expect(trialLastDay("2027-02-01", "staff")).toBe("2027-02-28");
    expect(trialLastDay("2027-01-15", "staff")).toBe("2027-02-14");
    // 31 January: February has no 31st, so the month ends on its last day
    expect(trialLastDay("2027-01-31", "staff")).toBe("2027-02-28");
    expect(trialLastDay("2027-01-30", "staff")).toBe("2027-02-28");
    expect(trialLastDay("2027-01-28", "staff")).toBe("2027-02-27");
    // Leap year 2028
    expect(trialLastDay("2028-01-31", "staff")).toBe("2028-02-29");
    expect(trialLastDay("2028-02-01", "staff")).toBe("2028-02-29");
    expect(trialLastDay("2028-01-29", "staff")).toBe("2028-02-28");
    expect(trialLastDay("2027-03-31", "staff")).toBe("2027-04-30");
    expect(trialLastDay("2027-12-15", "staff")).toBe("2028-01-14");
    expect(trialLengthDays("2027-02-01", "staff")).toBe(28);
    expect(trialLengthDays("2028-02-01", "staff")).toBe(29);
  });

  it("lasts three months for managers, supervisors and technicians", () => {
    expect(trialLastDay("2027-02-01", "supervisor")).toBe("2027-04-30");
    expect(trialLastDay("2027-11-30", "supervisor")).toBe("2028-02-29");
    expect(trialLengthDays("2027-02-01", "supervisor")).toBe(89);
  });

  it("doubles with the one written renewal", () => {
    expect(latestTrialEnd("2027-02-01", "hourly")).toBe("2027-02-08");
    expect(latestTrialEnd("2027-02-01", "hourly", { renewed: true })).toBe("2027-02-16");
    expect(latestTrialEnd("2027-02-01", "staff", { renewed: true })).toBe("2027-03-31");
    expect(latestTrialEnd("2027-02-01", "supervisor", { renewed: true })).toBe("2027-07-31");
  });

  it("adds an agreed extension for a suspension, up to the trial's length", () => {
    expect(latestTrialEnd("2027-02-01", "staff", { extensionDays: 10 })).toBe("2027-03-10");
    expect(latestTrialEnd("2027-02-01", "staff", { renewed: true, extensionDays: 10 })).toBe("2027-04-10");
    // At most the initial length: 28 days in February 2027
    expect(latestTrialEnd("2027-02-01", "staff", { extensionDays: 28 })).toBe("2027-03-28");
    expect(latestTrialEnd("2027-02-01", "staff", { extensionDays: 60 })).toBe("2027-03-28");
    expect(latestTrialEnd("2027-02-01", "hourly", { extensionDays: 30 })).toBe("2027-02-16");
    expect(latestTrialEnd("2027-02-01", "staff", { extensionDays: -5 })).toBe("2027-02-28");
  });
});

describe("fixed-term contracts (art. 59–61)", () => {
  const c = (kind: "contract" | "renewal", exemption?: FixedTermExemption) => ({ kind, exemption });

  it("counts a renewal as a renewal and as a contract", () => {
    expect(fixedTermCount([])).toEqual({ contracts: 0, renewals: 0, overLimit: false });
    expect(fixedTermCount(undefined)).toEqual({ contracts: 0, renewals: 0, overLimit: false });
    expect(fixedTermCount([c("contract"), c("renewal")])).toEqual({ contracts: 2, renewals: 1, overLimit: false });
    expect(fixedTermCount([c("contract"), c("renewal"), c("renewal")])).toEqual({ contracts: 3, renewals: 2, overLimit: false });
    // A fourth contract, or a third renewal, is past the limit
    expect(fixedTermCount([c("contract"), c("contract"), c("contract"), c("contract")]).overLimit).toBe(true);
    expect(fixedTermCount([c("contract"), c("renewal"), c("renewal"), c("renewal")])).toEqual({ contracts: 4, renewals: 3, overLimit: true });
    // Three renewals alone pass both limits' renewal side
    expect(fixedTermCount([c("renewal"), c("renewal"), c("renewal")])).toEqual({ contracts: 3, renewals: 3, overLimit: true });
  });

  it("leaves exempt entries out (art. 60)", () => {
    const list = [c("contract", "seasonal"), c("contract"), c("renewal"), c("renewal", "replacement"), c("renewal")];
    expect(fixedTermCount(list)).toEqual({ contracts: 3, renewals: 2, overLimit: false });
    expect(fixedTermAtLimit(list)).toBe(true);
    expect(fixedTermAtLimit([c("contract", "one-day"), c("contract"), c("renewal")])).toBe(false);
    // Two counted renewals after an exempt contract: a third renewal would pass the limit
    expect(fixedTermAtLimit([c("contract", "activity-peak"), c("renewal"), c("renewal")])).toBe(true);
  });

  it("limits each contract to two years, across month ends", () => {
    expect(CDD_MAX_MONTHS).toBe(24);
    expect(fixedTermLastDay("2027-01-01")).toBe("2028-12-31");
    expect(fixedTermLastDay("2027-03-15")).toBe("2029-03-14");
    // 31 January: same day two years on, less a day
    expect(fixedTermLastDay("2027-01-31")).toBe("2029-01-30");
    // Leap days: from 29 February the target month has no 29th, so it ends on the 28th
    expect(fixedTermLastDay("2028-02-29")).toBe("2030-02-28");
    expect(fixedTermLastDay("2026-03-01")).toBe("2028-02-29");
    expect(fixedTermLastDay("2027-03-01")).toBe("2029-02-28");
    expect(fixedTermLengthProblem({ from: "2027-01-01", to: "2028-12-31" })).toBeNull();
    expect(fixedTermLengthProblem({ from: "2027-01-01", to: "2029-01-01" })).toBe("At most 2 years (art. 61)");
    expect(fixedTermLengthProblem({ from: "2028-02-29", to: "2030-03-01" })).toBe("At most 2 years (art. 61)");
    // An end not fixed in advance has no limit
    expect(fixedTermLengthProblem({ from: "2020-01-01", to: undefined })).toBeNull();
  });

  it("measures months in calendar months", () => {
    expect(monthsSpan("2027-03-01", "2027-05-31")).toBe(3);
    expect(monthsSpan("2025-11-17", "2026-12-31")).toBe(13.5);
    expect(monthsSpan("2027-01-01", "2027-01-15")).toBe(0.5);
    expect(monthsSpan("2027-01-31", "2027-02-28")).toBe(1);
    expect(monthsSpan("2027-02-01", "2027-01-01")).toBe(0);
  });

  it("adds up the current run of back-to-back entries", () => {
    const today = "2027-03-01";
    const run = [
      { from: "2025-01-01", to: "2025-06-30" },
      // a long break: an earlier run
      { from: "2025-09-01", to: "2025-12-31" },
      { from: "2026-01-01", to: "2026-06-30" },
      // one day off (Jul 1) doesn't break it
      { from: "2026-07-02", to: "2026-12-31" },
    ];
    expect(currentRun(run, today).map((x) => x.from)).toEqual(["2025-09-01", "2026-01-01", "2026-07-02"]);
    expect(runMonths(run, today)).toBe(16);
    // Two days off do
    const gap = [...run.slice(0, 3), { from: "2026-07-03", to: "2026-12-31" }];
    expect(currentRun(gap, today).map((x) => x.from)).toEqual(["2026-07-03"]);
    expect(runMonths(gap, today)).toBe(6);
    // Order doesn't matter, and an open end runs to today
    expect(runMonths([{ from: "2027-01-01", to: undefined }, { from: "2026-07-01", to: "2026-12-31" }], today)).toBe(8);
    expect(runMonths([], today)).toBe(0);
  });

  it("dates a CDI's visa renewal two years on (art. 73)", () => {
    expect(visaRenewalDue("2025-03-10")).toBe("2027-03-10");
    expect(visaRenewalDue("2024-02-29")).toBe("2026-02-28");
  });
});
