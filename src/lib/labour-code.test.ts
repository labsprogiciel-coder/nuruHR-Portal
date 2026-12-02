import { describe, expect, it } from "vitest";
import { dependentChildCount, underYoungMotherAge, YOUNG_MOTHER_DAYS_PER_CHILD, youngMotherBonusDays } from "./labour-code";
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
