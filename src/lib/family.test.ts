import { describe, expect, it } from "vitest";
import {
  ageLabel,
  ageOn,
  coveredCount,
  dependentProblems,
  familyReductionRate,
  iutsDependantCount,
  needsReview,
  placeholderDependents,
  REVIEW_AGE,
  withDerivedCounts,
} from "./family";
import { createSeed } from "./seed";
import type { Dependent, Employee } from "./types";

const dep = (patch: Partial<Dependent>): Dependent => ({
  id: "d",
  employeeId: "e1",
  fullName: "Awa Ouédraogo",
  relationship: "child",
  birthDate: "2015-06-15",
  status: "approved",
  countsForIuts: true,
  healthCover: true,
  declaredBy: "hr",
  declaredAt: "2026-01-01T00:00:00.000Z",
  ...patch,
});

describe("ages", () => {
  it("counts full years, turning on the birthday", () => {
    expect(ageOn("2005-12-02", "2026-12-01")).toBe(20);
    expect(ageOn("2005-12-02", "2026-12-02")).toBe(21);
    expect(ageOn("2008-02-29", "2026-02-28")).toBe(17);
    expect(ageOn("2008-02-29", "2026-03-01")).toBe(18);
    // A date before the birth is never negative
    expect(ageOn("2026-11-01", "2026-10-26")).toBe(0);
  });

  it("speaks in months under a year", () => {
    expect(ageLabel("2026-10-14", "2026-10-26")).toBe("Newborn");
    expect(ageLabel("2026-10-14", "2026-12-02")).toBe("1 month");
    expect(ageLabel("2026-01-20", "2026-12-02")).toBe("10 months");
    expect(ageLabel("2025-12-02", "2026-12-02")).toBe("1 year");
    expect(ageLabel("2019-04-12", "2026-12-02")).toBe("7 years");
  });
});

describe("counts", () => {
  const list = [
    dep({ id: "a" }),
    dep({ id: "b", relationship: "spouse", birthDate: undefined, countsForIuts: false }),
    dep({ id: "c", status: "declared" }),
    dep({ id: "d", status: "rejected" }),
    dep({ id: "e", healthCover: false }),
    dep({ id: "f", employeeId: "e2" }),
  ];

  it("counts only approved dependents HR marked for IUTS, per employee", () => {
    expect(iutsDependantCount(list, "e1")).toBe(2);
    expect(iutsDependantCount(list, "e2")).toBe(1);
    expect(iutsDependantCount(list, "nobody")).toBe(0);
  });

  it("counts approved dependents in the health cover", () => {
    expect(coveredCount(list, "e1")).toBe(2);
  });

  it("keeps payroll's reduction table and its cap of four", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((n) => familyReductionRate(n))).toEqual([0, 0.08, 0.1, 0.12, 0.14, 0.14, 0.14]);
  });

  it("derives each employee's count and leaves unchanged employees alone", () => {
    const team = [{ id: "e1", dependents: 2 }, { id: "e2", dependents: 0 }] as Employee[];
    const next = withDerivedCounts(team, list);
    expect(next.map((e) => e.dependents)).toEqual([2, 1]);
    expect(next[0]).toBe(team[0]);
    expect(withDerivedCounts(next, list)).toBe(next);
  });
});

describe("review prompt", () => {
  it(`flags children aged ${REVIEW_AGE} or more, and nobody else`, () => {
    const today = "2026-12-02";
    expect(needsReview(dep({ birthDate: "2005-12-02" }), today)).toBe(true);
    expect(needsReview(dep({ birthDate: "2005-12-03" }), today)).toBe(false);
    expect(needsReview(dep({ relationship: "spouse", birthDate: "1980-01-01" }), today)).toBe(false);
    expect(needsReview(dep({ birthDate: undefined }), today)).toBe(false);
    expect(needsReview(dep({ birthDate: "2000-01-01", status: "rejected" }), today)).toBe(false);
  });
});

describe("validation", () => {
  const today = "2026-12-02";
  it("asks for two names and a past birth date for a child", () => {
    expect(dependentProblems({ fullName: "Awa", relationship: "spouse", birthDate: "" }, today).fullName).not.toBeNull();
    expect(dependentProblems({ fullName: "Dependant 1", relationship: "other", birthDate: "" }, today).fullName).not.toBeNull();
    expect(dependentProblems({ fullName: " Awa  Ouédraogo ", relationship: "spouse", birthDate: "" }, today)).toEqual({ fullName: null, birthDate: null });
    expect(dependentProblems({ fullName: "Awa Ouédraogo", relationship: "child", birthDate: "" }, today).birthDate).not.toBeNull();
    expect(dependentProblems({ fullName: "Awa Ouédraogo", relationship: "child", birthDate: "2027-01-01" }, today).birthDate).not.toBeNull();
    expect(dependentProblems({ fullName: "Awa Ouédraogo", relationship: "child", birthDate: today }, today).birthDate).toBeNull();
  });
});

describe("placeholders and the seed", () => {
  it("turns a bare count into that many approved, counted placeholders", () => {
    const list = placeholderDependents([{ id: "e1", dependents: 3 }, { id: "e2", dependents: 0 }], "2026-12-02T00:00:00.000Z");
    expect(list).toHaveLength(3);
    expect(list[0]).toMatchObject({ employeeId: "e1", fullName: "Dependant 1", relationship: "other", status: "approved", countsForIuts: true, healthCover: false });
    expect(iutsDependantCount(list, "e1")).toBe(3);
  });

  it("seeds the same counts as before the register, with one declaration waiting and one child to review", () => {
    const seed = createSeed();
    expect(Object.fromEntries(seed.team.map((e) => [e.id, e.dependents]))).toEqual({
      "emp-me": 1,
      "emp-mariam": 3,
      "emp-issouf": 4,
      "emp-boukary": 2,
      "emp-salimata": 2,
      "emp-ousmane": 0,
      "emp-rasmata": 1,
      "emp-yacouba": 0,
      "emp-awa": 0,
    });
    expect(seed.dependents.filter((d) => d.status === "declared" && d.declaredBy === "employee")).toHaveLength(1);
    expect(seed.dependents.some((d) => needsReview(d, "2026-12-02"))).toBe(true);
  });
});
