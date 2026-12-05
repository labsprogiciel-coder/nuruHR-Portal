import { describe, expect, it } from "vitest";
import { annualEntitlement, seniorityBonusDays, SICK_PAY_TIERS, sickPayTier } from "./labour-code";
import { computeLeaveStats } from "./leave";
import { formatMoney } from "./money";
import { computePayslip, PAYROLL_RULES, progressiveTax, STATUTORY_PAYROLL } from "./payroll";
import {
  applyVerification,
  baseRules,
  boundedCarryover,
  carryoverCap,
  carryVerification,
  cloneRules,
  diffRules,
  effectiveDateProblem,
  firstVersion,
  impactOf,
  laterVersionsChanging,
  latestPublished,
  leaveYearRules,
  leaveYearWarning,
  nextVersionNumber,
  openDraft,
  payrollRulesFor,
  rulesAt,
  runRules,
  sickTiersOn,
  STATUTORY_RULES,
  statutoryRules,
  submitProblems,
  validatePolicy,
  versionAt,
  versionLabel,
  versionNumberAt,
} from "./policies";
import { createSeed } from "./seed";
import { sickDays, sickYear } from "./sick-pay";
import { allRequests, employees } from "./team";
import type { Employee, PolicyRules, PolicyVersion } from "./types";

/** A version with the statutory rules, changed by `edit`. */
function version(n: number, effectiveFrom: string, edit: (r: PolicyRules) => void = () => {}, status: PolicyVersion["status"] = "published"): PolicyVersion {
  const rules = statutoryRules();
  edit(rules);
  return { id: `pol-${n}`, version: n, status, effectiveFrom, rules, preparedBy: "Aminata Ouédraogo", preparedAt: "2026-01-01T00:00:00.000Z" };
}

const employee = (patch: Partial<Employee> = {}): Employee => ({
  id: "e1",
  name: "Test Person",
  initials: "TP",
  email: "t@example.com",
  phone: "",
  jobTitle: "Engineer",
  department: "Engineering",
  manager: "",
  location: "",
  startDate: "2010-03-01",
  contract: "CDI",
  monthlySalary: 600_000,
  cnssNumber: "",
  dependents: 0,
  carryoverDays: 0,
  ...patch,
});

describe("statutory rules", () => {
  it("are built from the Labour Code and PAYROLL_RULES", () => {
    expect(STATUTORY_RULES.leave).toEqual({ annualDays: 30, carryoverMax: 30, seniorityExtra: [], sickPayTiers: [...SICK_PAY_TIERS] });
    expect(STATUTORY_RULES.payroll.cnss).toEqual({ ceiling: 800_000, employee: 0.055, employer: { pension: 0.085, family: 0.06, workAccidents: 0.015 } });
    expect(STATUTORY_RULES.payroll.iuts.brackets.at(-1)).toEqual([null, 0.25]);
    expect(STATUTORY_RULES.payroll.iuts.brackets.slice(0, -1)).toEqual(PAYROLL_RULES.iuts.brackets.slice(0, -1));
    expect(STATUTORY_RULES.payroll.time).toEqual({ monthlyHours: 173.33, overtime: { first: 0.15, beyond: 0.35 }, daysPerMonth: 30 });
    expect(STATUTORY_RULES.verification).toEqual({ cnss: { verified: true }, iuts: { verified: false }, time: { verified: false } });
    expect(validatePolicy(statutoryRules())).toEqual({});
  });

  it("give the same payslips as before policies existed", () => {
    const e = employee({ monthlySalary: 1_450_000, dependents: 2, executive: true, allowances: { housing: 150_000, transport: 40_000, function: 75_000, other: 10_000 } });
    const input = { overtime15: 4, overtime35: 2, bonus: 50_000, absenceDays: 1 };
    expect(computePayslip(e, input, 0, 1, { half: 2, unpaid: 1 }, 1, STATUTORY_PAYROLL)).toEqual(computePayslip(e, input, 0, 1, { half: 2, unpaid: 1 }, 1));
    expect(computePayslip(e, input, 0, 1, undefined, 0, rulesAt([], "2026-12-01").payroll)).toEqual(computePayslip(e, input));
  });

  it("survive JSON: the last IUTS band keeps no upper bound (Infinity would not)", () => {
    // Why brackets use null: Infinity becomes null in JSON anyway
    expect(JSON.parse(JSON.stringify(PAYROLL_RULES.iuts.brackets)).at(-1)).toEqual([null, 0.25]);
    const back = JSON.parse(JSON.stringify(statutoryRules())) as PolicyRules;
    expect(back).toEqual(statutoryRules());
    expect(progressiveTax(1_000_000, back.payroll.iuts.brackets)).toBe(progressiveTax(1_000_000));
    const e = employee({ monthlySalary: 3_000_000 });
    expect(computePayslip(e, {}, 0, 1, undefined, 0, back.payroll)).toEqual(computePayslip(e));
    expect(cloneRules(statutoryRules())).toEqual(statutoryRules());
  });
});

describe("which version applies (rulesAt)", () => {
  const v1 = version(1, "2026-01-01", (r) => (r.leave.annualDays = 31));
  const v2 = version(2, "2026-07-01", (r) => (r.leave.annualDays = 32));
  const v3 = version(3, "2026-07-01", (r) => (r.leave.annualDays = 33));
  const draft = version(4, "2026-03-01", (r) => (r.leave.annualDays = 40), "draft");
  const pending = version(5, "2026-03-01", (r) => (r.leave.annualDays = 41), "pending");
  const discarded = version(6, "2026-03-01", (r) => (r.leave.annualDays = 42), "discarded");

  it("falls back to the statutory rules, version 0, before any version", () => {
    expect(rulesAt([], "2026-05-01")).toBe(STATUTORY_RULES);
    expect(rulesAt(undefined, "2026-05-01")).toBe(STATUTORY_RULES);
    expect(rulesAt([v1], "2025-12-31")).toBe(STATUTORY_RULES);
    expect(versionAt([v1], "2025-12-31")).toBeNull();
    expect(versionNumberAt([v1], "2025-12-31")).toBe(0);
    expect(versionLabel(0)).toBe("statutory rules");
    expect(versionLabel(undefined)).toBe("rules before versioning");
    expect(versionLabel(2)).toBe("v2");
  });

  it("takes the published version with the latest start on or before the day, the higher number on a tie", () => {
    const all = [v1, v2, v3, draft, pending, discarded];
    expect(rulesAt(all, "2026-01-01").leave.annualDays).toBe(31);
    expect(rulesAt(all, "2026-06-30").leave.annualDays).toBe(31);
    expect(rulesAt(all, "2026-07-01").leave.annualDays).toBe(33);
    expect(versionNumberAt([v3, v2, v1], "2026-12-31")).toBe(3);
    // Drafts, pending and discarded versions never apply
    expect(versionNumberAt(all, "2026-03-15")).toBe(1);
    expect(latestPublished(all)?.version).toBe(3);
    expect(openDraft(all)?.version).toBe(4);
    expect(nextVersionNumber(all)).toBe(7);
    expect(nextVersionNumber([])).toBe(1);
  });

  it("reads a payroll month on its last day and a closed month with its own version", () => {
    const raised = version(2, "2026-11-15", (r) => (r.payroll.cnss.employee = 0.06));
    const all = [version(1, "2026-01-01"), raised];
    expect(payrollRulesFor(all, "2026-10").payroll.cnss.employee).toBe(0.055);
    expect(payrollRulesFor(all, "2026-11").payroll.cnss.employee).toBe(0.06);
    expect(runRules(all, { month: "2026-12", rulesVersion: 1 }).payroll.cnss.employee).toBe(0.055);
    expect(runRules(all, { month: "2026-12", rulesVersion: 0 })).toBe(STATUTORY_RULES);
    // Validated before versioning: the rules in force at the end of the month
    expect(runRules(all, { month: "2026-12" }).payroll.cnss.employee).toBe(0.06);
  });
});

describe("legal minimums (validatePolicy)", () => {
  const errors = (edit: (r: PolicyRules) => void) => {
    const r = statutoryRules();
    edit(r);
    return validatePolicy(r);
  };

  it("keeps days a year at 30 or more, in whole or half days, and the carry-over cap within 0–30", () => {
    expect(errors((r) => (r.leave.annualDays = 29))).toEqual({ "leave.annualDays": "The Labour Code sets at least 30 days (art. 180)." });
    expect(errors((r) => (r.leave.annualDays = 30.5))).toEqual({});
    expect(errors((r) => (r.leave.annualDays = 32.3))["leave.annualDays"]).toMatch(/half days/);
    expect(errors((r) => (r.leave.annualDays = 61))["leave.annualDays"]).toMatch(/At most 60/);
    expect(errors((r) => (r.leave.annualDays = Number.NaN))["leave.annualDays"]).toMatch(/art\. 180/);
    expect(errors((r) => (r.leave.carryoverMax = -1))["leave.carryoverMax"]).toMatch(/0 and 30/);
    expect(errors((r) => (r.leave.carryoverMax = 31))["leave.carryoverMax"]).toMatch(/0 and 30/);
    expect(errors((r) => (r.leave.carryoverMax = 0))).toEqual({});
  });

  it("checks company seniority steps: years 1–50, days 1–30, one step per year", () => {
    expect(errors((r) => (r.leave.seniorityExtra = [{ years: 10, days: 1 }, { years: 15, days: 3 }]))).toEqual({});
    expect(errors((r) => (r.leave.seniorityExtra = [{ years: 0, days: 1 }]))).toHaveProperty("leave.seniorityExtra.0.years");
    expect(errors((r) => (r.leave.seniorityExtra = [{ years: 51, days: 1 }]))).toHaveProperty("leave.seniorityExtra.0.years");
    expect(errors((r) => (r.leave.seniorityExtra = [{ years: 10.5, days: 1 }]))).toHaveProperty("leave.seniorityExtra.0.years");
    expect(errors((r) => (r.leave.seniorityExtra = [{ years: 10, days: 0 }]))).toHaveProperty("leave.seniorityExtra.0.days");
    expect(errors((r) => (r.leave.seniorityExtra = [{ years: 10, days: 31 }]))).toHaveProperty("leave.seniorityExtra.0.days");
    expect(errors((r) => (r.leave.seniorityExtra = [{ years: 10, days: 1 }, { years: 10, days: 2 }]))).toEqual({
      "leave.seniorityExtra.1.years": "There is already a step at 10 years.",
    });
  });

  it("keeps each sick-pay band at least at the legal months, on the five art. 113 bands", () => {
    expect(errors((r) => (r.leave.sickPayTiers[1].halfMonths = 4))).toEqual({});
    expect(errors((r) => (r.leave.sickPayTiers[2].fullMonths = 2))).toEqual({
      "leave.sickPayTiers.2.fullMonths": "The Labour Code sets at least 3 months on full pay here (art. 113).",
    });
    expect(errors((r) => (r.leave.sickPayTiers[0].halfMonths = 0))["leave.sickPayTiers.0.halfMonths"]).toMatch(/at least 1 month on half pay/);
    expect(errors((r) => (r.leave.sickPayTiers[0].fullMonths = 1.5))["leave.sickPayTiers.0.fullMonths"]).toMatch(/Whole months/);
    expect(errors((r) => (r.leave.sickPayTiers[4].fullMonths = 13))["leave.sickPayTiers.4.fullMonths"]).toMatch(/At most 12/);
    expect(errors((r) => (r.leave.sickPayTiers[1].maxYears = 4))).toHaveProperty("leave.sickPayTiers.1");
    expect(errors((r) => r.leave.sickPayTiers.pop())).toHaveProperty("leave.sickPayTiers");
  });

  it("keeps rates between 0 and 1, caps and the ceiling sound", () => {
    expect(errors((r) => (r.payroll.cnss.employee = 1.2))).toEqual({ "payroll.cnss.employee": "A rate is between 0% and 100%." });
    expect(errors((r) => (r.payroll.cnss.employer.family = -0.01))).toHaveProperty("payroll.cnss.employer.family");
    expect(errors((r) => (r.payroll.cnss.ceiling = 0))).toHaveProperty("payroll.cnss.ceiling");
    expect(errors((r) => (r.payroll.iuts.abatement.executive = 2))).toHaveProperty("payroll.iuts.abatement.executive");
    expect(errors((r) => (r.payroll.iuts.exempt.housing.cap = -1))).toHaveProperty("payroll.iuts.exempt.housing.cap");
    expect(errors((r) => (r.payroll.iuts.exempt.transport.share = 1.5))).toHaveProperty("payroll.iuts.exempt.transport.share");
    expect(errors((r) => (r.payroll.iuts.exempt.function.cap = 0))).toEqual({});
  });

  it("keeps IUTS bands strictly ascending, the last one unbounded", () => {
    expect(errors((r) => (r.payroll.iuts.brackets[2] = [50_000, 0.139]))).toEqual({ "payroll.iuts.brackets.2.0": "Each band ends above the one before." });
    expect(errors((r) => (r.payroll.iuts.brackets[6] = [400_000, 0.25]))).toEqual({ "payroll.iuts.brackets.6.0": "The last band has no upper bound." });
    expect(errors((r) => (r.payroll.iuts.brackets[3] = [null, 0.157]))).toHaveProperty("payroll.iuts.brackets.3.0");
    expect(errors((r) => (r.payroll.iuts.brackets[1] = [50_000, 1.21]))).toEqual({ "payroll.iuts.brackets.1.1": "A rate is between 0% and 100%." });
    expect(errors((r) => (r.payroll.iuts.brackets = []))).toHaveProperty("payroll.iuts.brackets");
    expect(errors((r) => (r.payroll.iuts.brackets = [[null, 0.2]]))).toEqual({});
  });

  it("keeps the family reduction at 0 with no dependents and non-decreasing", () => {
    expect(errors((r) => (r.payroll.iuts.familyReduction = [0, 0.1, 0.1, 0.15, 0.2]))).toEqual({});
    expect(errors((r) => (r.payroll.iuts.familyReduction[0] = 0.05))).toEqual({ "payroll.iuts.familyReduction.0": "No dependents, no reduction." });
    expect(errors((r) => (r.payroll.iuts.familyReduction[3] = 0.09))).toHaveProperty("payroll.iuts.familyReduction.3");
    expect(errors((r) => (r.payroll.iuts.familyReduction[4] = 1.1))).toHaveProperty("payroll.iuts.familyReduction.4");
    expect(errors((r) => r.payroll.iuts.familyReduction.pop())).toHaveProperty("payroll.iuts.familyReduction");
  });

  it("keeps hours a month above 0, premiums at 0 or more, and days a month fixed", () => {
    expect(errors((r) => (r.payroll.time.monthlyHours = 0))).toHaveProperty("payroll.time.monthlyHours");
    expect(errors((r) => (r.payroll.time.overtime.first = -0.1))).toHaveProperty("payroll.time.overtime.first");
    expect(errors((r) => (r.payroll.time.overtime.beyond = 0))).toEqual({});
    expect(errors((r) => (r.payroll.time.daysPerMonth = 26))).toHaveProperty("payroll.time.daysPerMonth");
  });
});

describe("what changed (diffRules)", () => {
  it("lists nothing for the same rules, and ignores verification", () => {
    const a = statutoryRules();
    const b = statutoryRules();
    b.verification.iuts = { verified: true, by: "X", against: "CGI 2026", on: "2026-03-01" };
    expect(diffRules(a, b)).toEqual([]);
  });

  it("says each change in words", () => {
    const b = statutoryRules();
    b.leave.annualDays = 32;
    b.leave.seniorityExtra = [{ years: 10, days: 1 }];
    b.leave.sickPayTiers[1].halfMonths = 4;
    b.payroll.cnss.employee = 0.06;
    b.payroll.iuts.exempt.housing.cap = 80_000;
    b.payroll.time.overtime.first = 0.2;
    const changes = diffRules(statutoryRules(), b);
    expect(changes.map((c) => [c.key, c.label, c.from, c.to])).toEqual([
      ["leave.annualDays", "Paid leave a year", "30 days", "32 days"],
      ["leave.seniorityExtra", "Company seniority steps", "None", "+1 day after 10 years"],
      ["leave.sickPayTiers.1", "Sick pay, 1–5 years", "1 month full + 3 months half pay", "1 month full + 4 months half pay"],
      ["payroll.cnss.employee", "CNSS employee rate", "5.5%", "6%"],
      ["payroll.iuts.exempt.housing.cap", "Tax-free housing allowance, monthly cap", formatMoney(75_000), formatMoney(80_000)],
      ["payroll.time.overtime.first", "Overtime premium, first hours", "+15%", "+20%"],
    ]);
  });

  it("shows an added or removed IUTS band against a dash", () => {
    const b = statutoryRules();
    b.payroll.iuts.brackets = [...b.payroll.iuts.brackets.slice(0, -1), [400_000, 0.25], [null, 0.27]];
    const changes = diffRules(statutoryRules(), b);
    expect(changes.map((c) => c.key)).toEqual(["payroll.iuts.brackets.6", "payroll.iuts.brackets.7"]);
    expect(changes[1]).toMatchObject({ label: "IUTS band 8", from: "—" });
    expect(diffRules(b, statutoryRules()).find((c) => c.key === "payroll.iuts.brackets.7")).toMatchObject({ to: "—" });
  });
});

describe("leave rules from a policy", () => {
  it("gives the larger of the legal and the company seniority step reached", () => {
    const steps = [{ years: 10, days: 1 }];
    expect(seniorityBonusDays(9, steps)).toBe(0);
    expect(seniorityBonusDays(10, steps)).toBe(1);
    expect(seniorityBonusDays(19, steps)).toBe(1);
    // Not added to the legal steps
    expect(seniorityBonusDays(21, steps)).toBe(2);
    expect(seniorityBonusDays(21, [{ years: 20, days: 3 }])).toBe(3);
    expect(seniorityBonusDays(31, [{ years: 15, days: 5 }])).toBe(6);
    // Without company steps, the legal ones as before
    expect([19, 20, 25, 30].map((y) => seniorityBonusDays(y))).toEqual([0, 2, 4, 6]);
    expect(annualEntitlement(32, "2014-05-01", "2026-10-26", undefined, [], steps)).toMatchObject({ base: 32, seniority: 1, total: 33 });
  });

  it("raises sick pay with the bands in force on the first day of the absence", () => {
    const raised = statutoryRules();
    raised.leave.sickPayTiers[1] = { ...raised.leave.sickPayTiers[1], fullMonths: 2 };
    expect(sickPayTier("2023-01-01", "2026-05-04", [], raised.leave.sickPayTiers)).toMatchObject({ tier: 2, fullMonths: 2 });
    const versions = [version(1, "2026-01-01"), { ...version(2, "2026-06-01"), rules: raised }];
    const sick = (from: string, to: string) => ({ type: "Sick" as const, status: "approved" as const, from, to });
    // 45 days from May 20: the absence began under v1 (30 days full pay), the rest at half pay
    const may = sickDays([sick("2026-05-20", "2026-07-03")], "2023-01-01", 2026, sickTiersOn(versions));
    expect(may.filter((d) => d.pay === "full")).toHaveLength(30);
    // The same absence from June 2: under v2, 60 days full pay
    const june = sickDays([sick("2026-06-02", "2026-07-16")], "2023-01-01", 2026, sickTiersOn(versions));
    expect(june.every((d) => d.pay === "full")).toBe(true);
    expect(sickYear([], "2023-01-01", "2026-06-10", sickTiersOn(versions)).fullLeft).toBe(60);
    expect(sickYear([], "2023-01-01", "2026-05-10", sickTiersOn(versions)).fullLeft).toBe(30);
  });

  it("takes days a year from the version in force on 1 January, seniority from the day itself", () => {
    const state = { requests: [], settings: { carryoverDays: 0 }, holidays: [], profile: { startDate: "2015-03-01" } };
    const v2 = version(2, "2027-01-01", (r) => {
      r.leave.annualDays = 32;
      r.leave.seniorityExtra = [{ years: 10, days: 1 }];
    });
    const v3 = version(3, "2027-06-01", (r) => {
      r.leave.annualDays = 35;
      r.leave.seniorityExtra = [{ years: 10, days: 3 }];
    });
    const policies = [version(1, "2026-01-01"), v2, v3];
    expect(computeLeaveStats({ ...state, policies }, "2026-12-31").contract).toBe(30);
    expect(computeLeaveStats({ ...state, policies }, "2027-01-01").contract).toBe(33);
    // v3 starts on June 1: its seniority step applies at once, its 35 days only from 1 January 2028
    expect(computeLeaveStats({ ...state, policies }, "2027-07-01")).toMatchObject({ contract: 35, seniority: 3 });
    expect(computeLeaveStats({ ...state, policies }, "2028-01-01").contract).toBe(38);
    expect(leaveYearRules(policies, "2027-12-31").annualDays).toBe(32);
    expect(carryoverCap(policies, "2027-07-01")).toBe(30);
    // No policies: the statutory rules, as before
    expect(computeLeaveStats(state, "2027-07-01").contract).toBe(30);
  });

  it("warns when a draft changes yearly figures from another day than 1 January", () => {
    const base = statutoryRules();
    const draft = version(2, "2027-06-01", (r) => (r.leave.annualDays = 32));
    expect(leaveYearWarning(draft, base)).toMatch(/change from 1 January 2028/);
    expect(leaveYearWarning({ ...draft, effectiveFrom: "2027-01-01" }, base)).toBeNull();
    // Seniority alone applies from the day itself: no warning
    expect(leaveYearWarning(version(2, "2027-06-01", (r) => (r.leave.seniorityExtra = [{ years: 5, days: 1 }])), base)).toBeNull();
  });
});

describe("drafts: when they can apply and be sent", () => {
  const v1 = version(1, "2026-01-01");
  const runs = { "2026-11": { month: "2026-11", status: "validated" as const, validatedAt: "2026-12-01T00:00:00.000Z" } };
  const ctx = { today: "2026-12-05", versions: [v1], payrollRuns: runs };
  const payrollDraft = (from: string) => version(2, from, (r) => (r.payroll.cnss.employee = 0.06), "draft");
  const leaveDraft = (from: string) => version(2, from, (r) => (r.leave.annualDays = 32), "draft");

  it("never applies before today or before the latest published version", () => {
    expect(effectiveDateProblem(leaveDraft("2026-12-04"), ctx)).toMatch(/never change the past/);
    expect(effectiveDateProblem(leaveDraft("2026-12-05"), ctx)).toBeNull();
    expect(effectiveDateProblem(leaveDraft(""), ctx)).toMatch(/Pick the day/);
    const later = version(3, "2027-03-01");
    expect(effectiveDateProblem({ ...leaveDraft("2027-02-01"), id: "pol-4" }, { ...ctx, versions: [v1, later] })).toMatch(/Version 3 applies from March 1, 2027/);
    expect(effectiveDateProblem({ ...leaveDraft("2027-03-01"), id: "pol-4" }, { ...ctx, versions: [v1, later] })).toBeNull();
  });

  it("keeps payroll changes out of validated months, leave changes may start in one", () => {
    const dec = { ...ctx, today: "2026-11-20" };
    expect(effectiveDateProblem(payrollDraft("2026-11-25"), dec)).toBe("Payroll for November 2026 is already validated: payroll changes can apply from December 1, 2026.");
    expect(effectiveDateProblem(payrollDraft("2026-12-01"), dec)).toBeNull();
    expect(effectiveDateProblem(leaveDraft("2026-11-25"), dec)).toBeNull();
  });

  it("can't be sent with no change, a figure below the minimum or no reason", () => {
    const nothing = version(2, "2027-01-01", () => {}, "draft");
    expect(submitProblems(nothing, ctx, "Because")).toEqual(["This draft doesn't change anything yet."]);
    const below = version(2, "2027-01-01", (r) => (r.leave.annualDays = 28), "draft");
    expect(submitProblems(below, ctx, "Because")[0]).toMatch(/below the legal minimum/);
    expect(submitProblems(leaveDraft("2027-01-01"), ctx, "  ")).toEqual(["Say why the rules change."]);
    expect(submitProblems(leaveDraft("2027-01-01"), ctx, "Staff meeting")).toEqual([]);
    expect(baseRules(ctx.versions)).toBe(v1.rules);
  });

  it("keeps a block's verification only while its figures don't change", () => {
    const base = statutoryRules();
    base.verification.cnss = { verified: true, by: "R. S.", against: "CNSS circular 2026", on: "2026-03-14" };
    const same = carryVerification(statutoryRules(), base);
    expect(same.verification.cnss).toEqual(base.verification.cnss);
    const changed = statutoryRules();
    changed.payroll.cnss.ceiling = 900_000;
    expect(carryVerification(changed, base).verification).toEqual({ cnss: { verified: false }, iuts: { verified: false }, time: { verified: false } });
  });
});

describe("recording a check (applyVerification)", () => {
  const check = { verified: true, by: "R", against: "CGI 2026", on: "2026-12-01" };

  it("stamps the version in force and later published versions with the same figures, not one that changes them", () => {
    const versions = [
      version(1, "2026-01-01"),
      version(2, "2027-01-01", (r) => (r.leave.annualDays = 32)),
      version(3, "2027-06-01", (r) => (r.payroll.iuts.abatement.staff += 0.01)),
    ];
    const next = applyVerification(versions, "2026-12-05", "iuts", check)!;
    expect(next.map((v) => v.rules.verification.iuts.verified)).toEqual([true, true, false]);
    expect(rulesAt(next, "2027-01-02").verification.iuts).toEqual(check);
    expect(laterVersionsChanging(versions, "2026-12-05", "iuts").map((v) => v.version)).toEqual([3]);
    expect(laterVersionsChanging(versions, "2026-12-05", "cnss")).toEqual([]);
    // The inputs are left alone
    expect(versions[0].rules.verification.iuts.verified).toBe(false);
  });

  it("lets the open draft follow for an unchanged block, and needs a version in force", () => {
    const draft = version(2, "2027-01-01", (r) => (r.leave.annualDays = 32), "draft");
    const next = applyVerification([version(1, "2026-01-01"), draft], "2026-12-05", "iuts", check)!;
    expect(next[1].rules.verification.iuts).toEqual(check);
    expect(applyVerification([version(1, "2027-01-01")], "2026-12-05", "iuts", check)).toBeNull();
  });
});

describe("carry-over bounds (boundedCarryover)", () => {
  it("keeps a new value between 0 and the cap, and the value on file as it is", () => {
    expect(boundedCarryover(45, 5, 30)).toBe(30);
    expect(boundedCarryover(-2, 5, 30)).toBe(0);
    expect(boundedCarryover(12.5, 5, 30)).toBe(12.5);
    expect(boundedCarryover(35, 35, 30)).toBe(35);
    expect(boundedCarryover(Number.NaN, 5, 30)).toBe(5);
    expect(boundedCarryover(4, undefined, 0)).toBe(0);
  });
});

describe("impact of a draft (impactOf)", () => {
  const seed = createSeed();
  const team = employees(seed);
  const ctx = { requests: allRequests(seed), dependents: seed.dependents };
  const v2 = seed.policies.find((v) => v.version === 2)!;

  it("shows who gets more leave in the effective year, and the 10-year step", () => {
    const impact = impactOf(v2, baseRules(seed.policies), team, ctx);
    expect(impact.on).toBe("2027-01-01");
    const row = (id: string) => impact.rows.find((r) => r.employeeId === id)!;
    // Mariam has 11 years on 1 January 2027: +2 days a year and the +1 company step
    expect(row("emp-mariam")).toMatchObject({ leave: { current: 30, draft: 33 }, seniority: { current: 0, draft: 1 } });
    // Issouf has 22 years: the legal +2 stays larger than the company step
    expect(row("emp-issouf")).toMatchObject({ leave: { current: 32, draft: 34 }, seniority: { current: 2, draft: 2 } });
    // Leave only: pay doesn't move
    expect(impact.netPayChange).toBe(0);
    expect(impact.rows.every((r) => r.net.current === r.net.draft)).toBe(true);
    // Everyone still employed in January gets the two days; Mariam one more
    expect(impact.affected).toBe(impact.rows.length);
    expect(impact.extraLeaveDays).toBe(impact.rows.length * 2 + 1);
    // Nobody who has left by then (Yacouba's internship ends in 2026)
    expect(impact.rows.some((r) => r.employeeId === "emp-yacouba")).toBe(false);
  });

  it("leaves days a year alone when the draft starts mid-year", () => {
    const impact = impactOf({ ...v2, effectiveFrom: "2027-03-01" }, baseRules(seed.policies), team, ctx);
    expect(impact.rows.find((r) => r.employeeId === "emp-mariam")).toMatchObject({ leave: { current: 30, draft: 31 } });
    expect(impact.affected).toBe(1);
  });

  it("estimates the monthly net pay change of payroll rules", () => {
    const draft = version(2, "2027-01-01", (r) => (r.payroll.cnss.employee = 0.065), "draft");
    const impact = impactOf(draft, statutoryRules(), team, ctx);
    expect(impact.affected).toBe(impact.rows.length);
    expect(impact.netPayChange).toBeLessThan(0);
    const aminata = impact.rows.find((r) => r.employeeId === "emp-me")!;
    const e = team.find((x) => x.id === "emp-me")!;
    expect(aminata.net.current).toBe(computePayslip(e).net);
    expect(aminata.net.draft).toBe(computePayslip(e, {}, 0, 1, undefined, 0, draft.rules.payroll).net);
    expect(impact.extraLeaveDays).toBe(0);
  });
});

describe("the first version (v17 migration)", () => {
  it("keeps the yearly allowance from Settings, never below 30, from 1 January 2026 or the first payroll month", () => {
    const v1 = firstVersion({ contractDays: 32, payrollRuns: { "2026-09": {} as never }, preparedBy: "HR", at: "2026-12-03T00:00:00.000Z" });
    expect(v1).toMatchObject({ version: 1, status: "published", effectiveFrom: "2026-01-01" });
    expect(v1.rules.leave.annualDays).toBe(32);
    expect(diffRules(statutoryRules(), v1.rules).map((c) => c.key)).toEqual(["leave.annualDays"]);
    expect(firstVersion({ contractDays: 25, preparedBy: "HR", at: "" }).rules.leave.annualDays).toBe(30);
    expect(firstVersion({ preparedBy: "HR", at: "" }).rules.leave.annualDays).toBe(30);
    expect(firstVersion({ contractDays: 30, payrollRuns: { "2025-10": {} as never, "2026-01": {} as never }, preparedBy: "HR", at: "" }).effectiveFrom).toBe("2025-10-01");
  });
});
