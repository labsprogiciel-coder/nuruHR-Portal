import { describe, expect, it } from "vitest";
import {
  dependentChildCount,
  latestTrialEnd,
  TRIAL_DAYS_HOURLY,
  trialLastDay,
  trialLengthDays,
  underYoungMotherAge,
  YOUNG_MOTHER_DAYS_PER_CHILD,
  youngMotherBonusDays,
} from "./labour-code";
import type { Dependent } from "./types";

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
