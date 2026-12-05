import { PAYROLL_RULES } from "./payroll";
import type { Dependent, DependentRelationship, Employee } from "./types";

/**
 * Age at which a child's entry is flagged for HR to look at again. This is a review prompt, not
 * a rule: who still counts as a dependent for IUTS (age limits, studies, disability…) has not
 * been verified against the Code général des impôts. Confirm with an accountant; HR decides per
 * person with the "counts for IUTS" switch.
 */
export const REVIEW_AGE = 21;

export const RELATIONSHIPS: { value: DependentRelationship; label: string }[] = [
  { value: "spouse", label: "Spouse" },
  { value: "child", label: "Child" },
  { value: "other", label: "Other dependent" },
];

export const relationshipLabel = (r: DependentRelationship) => RELATIONSHIPS.find((x) => x.value === r)?.label ?? r;

/** Full years between `birthDate` and `date` (both YYYY-MM-DD); 0 before the first birthday or for a future date. */
export function ageOn(birthDate: string, date: string) {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = date.split("-").map(Number);
  const age = y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
  return Math.max(0, age);
}

/** "3 years", "1 year" or, under a year, "5 months" / "Newborn". */
export function ageLabel(birthDate: string, date: string) {
  const years = ageOn(birthDate, date);
  if (years >= 1) return years === 1 ? "1 year" : `${years} years`;
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = date.split("-").map(Number);
  const months = Math.max(0, (y - by) * 12 + (m - bm) - (d < bd ? 1 : 0));
  return months === 0 ? "Newborn" : months === 1 ? "1 month" : `${months} months`;
}

const of = (dependents: Dependent[], employeeId: string) => dependents.filter((d) => d.employeeId === employeeId);

/** How many of an employee's dependents lower their IUTS: approved, and HR said they count. */
export function iutsDependantCount(dependents: Dependent[], employeeId: string) {
  return of(dependents, employeeId).filter((d) => d.status === "approved" && d.countsForIuts).length;
}

/** How many of an employee's approved dependents are in the health cover. */
export function coveredCount(dependents: Dependent[], employeeId: string) {
  return of(dependents, employeeId).filter((d) => d.status === "approved" && d.healthCover).length;
}

/** A child at or past REVIEW_AGE: HR should check whether they still count. Not a rule. */
export function needsReview(d: Pick<Dependent, "relationship" | "birthDate" | "status">, today: string) {
  return d.status !== "rejected" && d.relationship === "child" && !!d.birthDate && ageOn(d.birthDate, today) >= REVIEW_AGE;
}

/**
 * The IUTS family reduction rate payroll applies for this many counted dependents (capped like
 * payroll). `table` is the in-force policy's (see rulesAt in policies.ts), the statutory one by default.
 */
export function familyReductionRate(count: number, table: readonly number[] = PAYROLL_RULES.iuts.familyReduction) {
  return table[Math.min(Math.max(0, count), table.length - 1)];
}

/**
 * The team with each `Employee.dependents` recomputed from the register. Employees whose count
 * didn't change keep their object, so nothing re-renders or records history needlessly.
 */
export function withDerivedCounts(team: Employee[], dependents: Dependent[]): Employee[] {
  let changed = false;
  const next = team.map((e) => {
    const n = iutsDependantCount(dependents, e.id);
    if (n === e.dependents) return e;
    changed = true;
    return { ...e, dependents: n };
  });
  return changed ? next : team;
}

/**
 * Register entries standing in for a bare count saved before the register existed: one approved
 * placeholder per dependent, so each employee's count, and so their payroll, stays the same.
 */
export function placeholderDependents(team: Pick<Employee, "id" | "dependents">[], at: string): Dependent[] {
  return team.flatMap((e) =>
    Array.from({ length: Math.max(0, Math.floor(e.dependents ?? 0)) }, (_, i) => ({
      id: `dep-${e.id}-${i + 1}`,
      employeeId: e.id,
      fullName: `Dependant ${i + 1}`,
      relationship: "other" as const,
      status: "approved" as const,
      countsForIuts: true,
      // Health cover was never recorded before the register, so don't claim it
      healthCover: false,
      note: "Added from the earlier count — add names and details",
      declaredBy: "hr" as const,
      declaredAt: at,
      decidedAt: at,
    })),
  );
}

export type DependentDraft = {
  fullName: string;
  relationship: DependentRelationship;
  birthDate: string;
};

/** What's wrong with a dependent's details, if anything. Dates are YYYY-MM-DD, so they compare as strings. */
export function dependentProblems(d: DependentDraft, today: string) {
  const words = d.fullName.trim().split(/\s+/).filter(Boolean);
  return {
    fullName: words.length >= 2 && words.every((w) => /\p{L}/u.test(w)) ? null : "Enter their first name and family name.",
    birthDate:
      d.relationship === "child" && !d.birthDate
        ? "A child needs a date of birth."
        : d.birthDate && d.birthDate > today
          ? "The date of birth can't be in the future."
          : d.birthDate && d.birthDate < "1900-01-01"
            ? "Check the date of birth."
            : null,
  };
}
