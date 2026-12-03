import { describe, expect, it } from "vitest";
import { SICK_PAY_DAYS_PER_MONTH, SICK_PAY_TIERS, sickPayQuota, sickPayTier, sickPayTierLabel } from "./labour-code";
import { computePayslip, normalizeSlip, PAYROLL_RULES } from "./payroll";
import { createSeed } from "./seed";
import { requestSickPay, requestsOf, sickAbsences, sickDays, sickDeduction, sickMonth, sickSplitLabel, sickYear, type SickRequest } from "./sick-pay";
import { allRequests, freezeRuns } from "./team";
import type { LeaveStatus, TeamRequest } from "./types";

const sick = (from: string, to: string, status: LeaveStatus = "approved", id?: string): SickRequest => ({ id, type: "Sick", status, from, to });

/** Someone with `years` completed years on 1 March 2026. */
const startFor = (years: number) => `${2026 - years}-03-01`;

describe("art. 113 tiers", () => {
  it.each([
    [0, 1, 30, 30],
    [1, 2, 30, 90],
    [5, 2, 30, 90],
    [6, 3, 90, 90],
    [10, 3, 90, 90],
    [11, 4, 120, 120],
    [15, 4, 120, 120],
    [16, 5, 150, 150],
    [40, 5, 150, 150],
  ])("%i completed years: tier %i, %i days full then %i half", (years, tier, full, half) => {
    const t = sickPayTier(startFor(years), "2026-03-01");
    expect(t.tier).toBe(tier);
    expect(sickPayQuota(t)).toEqual({ full, half });
  });

  it("counts completed years on the day: the day before the anniversary is still the lower tier", () => {
    expect(sickPayTier("2025-03-01", "2026-02-28").tier).toBe(1);
    expect(sickPayTier("2025-03-01", "2026-03-01").tier).toBe(2);
  });

  it("treats someone with no start date as under a year", () => {
    expect(sickPayTier(undefined, "2026-03-01").tier).toBe(1);
    expect(sickPayTier("", "2026-03-01").tier).toBe(1);
  });

  it("labels each tier", () => {
    expect(SICK_PAY_TIERS.map(sickPayTierLabel)).toEqual([
      "Less than 1 year of service: 1 month full pay + 1 month half pay",
      "1–5 years of service: 1 month full pay + 3 months half pay",
      "6–10 years of service: 3 months full pay + 3 months half pay",
      "11–15 years of service: 4 months full pay + 4 months half pay",
      "More than 15 years of service: 5 months full pay + 5 months half pay",
    ]);
  });

  it("prices a month like the payroll's unpaid absence", () => {
    expect(SICK_PAY_DAYS_PER_MONTH).toBe(PAYROLL_RULES.time.daysPerMonth);
  });
});

describe("sick days in a year", () => {
  const start = startFor(3); // tier 2: 30 full, 90 half

  it("counts calendar days, weekends included, start and end inclusive", () => {
    const y = sickYear([sick("2026-03-06", "2026-03-10")], start, "2026-06-01"); // Fri to Tue
    expect(y).toMatchObject({ used: 5, full: 5, half: 0, unpaid: 0, fullLeft: 25, halfLeft: 90 });
  });

  it("ignores declined, pending and cancelled requests, and other leave types", () => {
    const reqs: SickRequest[] = [
      sick("2026-03-01", "2026-03-10", "declined"),
      sick("2026-04-01", "2026-04-10", "pending"),
      sick("2026-05-01", "2026-05-10", "cancelled"),
      { type: "Annual leave", status: "approved", from: "2026-06-01", to: "2026-06-10" },
    ];
    expect(sickYear(reqs, start, "2026-12-01").used).toBe(0);
  });

  it("never counts a day twice when requests overlap", () => {
    const reqs = [sick("2026-03-01", "2026-03-20"), sick("2026-03-10", "2026-03-25"), sick("2026-03-12", "2026-03-15")];
    expect(sickAbsences(reqs)).toEqual([{ from: "2026-03-01", to: "2026-03-25" }]);
    expect(sickYear(reqs, start, "2026-12-01").used).toBe(25);
  });

  it("joins back-to-back certificates into one absence, but not ones with a gap", () => {
    expect(sickAbsences([sick("2026-03-11", "2026-03-20"), sick("2026-03-01", "2026-03-10")])).toEqual([{ from: "2026-03-01", to: "2026-03-20" }]);
    expect(sickAbsences([sick("2026-03-01", "2026-03-10"), sick("2026-03-12", "2026-03-20")])).toHaveLength(2);
  });

  it("pays in order: full, then half, then nothing once the year's allowance is used", () => {
    // Tier 1: 30 full + 30 half. 70 days from 1 March: 30 full, 30 half, 10 unpaid
    const days = sickDays([sick("2026-03-01", "2026-05-09")], startFor(0), 2026);
    expect(days).toHaveLength(70);
    expect(days[29]).toMatchObject({ date: "2026-03-30", pay: "full" });
    expect(days[30]).toMatchObject({ date: "2026-03-31", pay: "half" });
    expect(days[59]).toMatchObject({ date: "2026-04-29", pay: "half" });
    expect(days[60]).toMatchObject({ date: "2026-04-30", pay: "unpaid" });
    expect(sickYear([sick("2026-03-01", "2026-05-09")], startFor(0), "2026-03-01")).toMatchObject({
      used: 70,
      full: 30,
      half: 30,
      unpaid: 10,
      fullLeft: 0,
      halfLeft: 0,
    });
  });

  it("adds up separate absences in the same year", () => {
    const reqs = [sick("2026-02-01", "2026-02-20"), sick("2026-06-01", "2026-06-20")]; // 20 + 20
    const days = sickDays(reqs, start, 2026);
    expect(days.filter((d) => d.pay === "full")).toHaveLength(30);
    expect(days.filter((d) => d.pay === "half").map((d) => d.date)[0]).toBe("2026-06-11");
    expect(sickYear(reqs, start, "2026-07-01")).toMatchObject({ used: 40, fullLeft: 0, halfLeft: 80 });
  });

  it("starts again on 1 January", () => {
    const reqs = [sick("2025-02-01", "2025-04-30")]; // 89 days in 2025, tier 2 then
    expect(sickYear(reqs, start, "2025-12-31")).toMatchObject({ used: 89, full: 30, half: 59 });
    expect(sickYear(reqs, start, "2026-01-01")).toMatchObject({ used: 0, fullLeft: 30, halfLeft: 90 });
  });

  it("splits a request over New Year between the two years, each with its own allowance", () => {
    // Tier 1 (less than a year): 50 days in December 2025 – January 2026
    const reqs = [sick("2025-12-02", "2026-01-20")];
    const hired = "2025-06-01";
    expect(sickYear(reqs, hired, "2025-12-31")).toMatchObject({ used: 30, full: 30, half: 0 });
    // The count starts again: all 20 January days are on full pay
    expect(sickYear(reqs, hired, "2026-01-31")).toMatchObject({ used: 20, full: 20, half: 0, fullLeft: 10 });
  });

  it("reads the tier on the first day of the absence, even when it started the year before", () => {
    // Anniversary on 1 January 2026, but the absence began in December: tier 1 still applies
    const reqs = [sick("2025-12-20", "2026-03-10")];
    const days = sickDays(reqs, "2025-01-01", 2026);
    expect(days[0].tier.tier).toBe(1);
    expect(days.filter((d) => d.pay === "full")).toHaveLength(30);
    expect(days.filter((d) => d.pay === "half")).toHaveLength(30);
    expect(days.filter((d) => d.pay === "unpaid")).toHaveLength(9); // 69 days in all
  });

  it("moves to the higher tier for an absence that starts after the anniversary", () => {
    // Hired 1 May 2025: tier 1 in March 2026, tier 2 from 1 May 2026
    const hired = "2025-05-01";
    const reqs = [sick("2026-03-01", "2026-04-14"), sick("2026-06-01", "2026-06-30")];
    const days = sickDays(reqs, hired, 2026);
    // First absence (tier 1): 30 full, 15 half
    expect(days.slice(0, 45).map((d) => d.tier.tier)).toEqual(Array(45).fill(1));
    expect(days.slice(30, 45).every((d) => d.pay === "half")).toBe(true);
    // Second absence (tier 2): 45 days used already, still under 30 + 90, so half pay
    expect(days.slice(45).every((d) => d.tier.tier === 2 && d.pay === "half")).toBe(true);
    expect(sickYear(reqs, hired, "2026-07-01")).toMatchObject({ used: 75, fullLeft: 0, halfLeft: 45 });
  });

  it("would have paid the second absence in full had the first stayed under the new tier's quota", () => {
    // Tier 1 absence of 20 days, then tier 2 (30 full): 10 more full days, then half
    const hired = "2025-05-01";
    const days = sickDays([sick("2026-03-01", "2026-03-20"), sick("2026-06-01", "2026-06-15")], hired, 2026);
    expect(days.filter((d) => d.pay === "full")).toHaveLength(30);
    expect(days.filter((d) => d.pay === "half")).toHaveLength(5);
  });

  it("uses the lowest tier for someone with no start date", () => {
    expect(sickYear([sick("2026-03-01", "2026-04-29")], undefined, "2026-06-01")).toMatchObject({ used: 60, full: 30, half: 30, fullLeft: 0, halfLeft: 0 });
  });

  it("keeps each employee's requests apart", () => {
    const reqs: TeamRequest[] = [
      { ...(sick("2026-03-01", "2026-03-10") as TeamRequest), id: "a", employeeId: "e1" },
      { ...(sick("2026-03-01", "2026-03-20") as TeamRequest), id: "b", employeeId: "e2" },
    ];
    expect(sickYear(requestsOf(reqs, "e1"), start, "2026-06-01").used).toBe(10);
    expect(sickYear(requestsOf(reqs, "e2"), start, "2026-06-01").used).toBe(20);
  });
});

describe("sick days in a payroll month", () => {
  it("splits a request across two months", () => {
    // Tier 1: 10 March – 28 April is 50 days: 30 full (to 8 April), 20 half
    const reqs = [sick("2026-03-10", "2026-04-28")];
    expect(sickMonth(reqs, startFor(0), "2026-03")).toEqual({ full: 22, half: 0, unpaid: 0 });
    expect(sickMonth(reqs, startFor(0), "2026-04")).toEqual({ full: 8, half: 20, unpaid: 0 });
    expect(sickMonth(reqs, startFor(0), "2026-05")).toEqual({ full: 0, half: 0, unpaid: 0 });
  });

  it("clips to the month for a request spanning New Year", () => {
    const reqs = [sick("2025-11-20", "2026-01-05")]; // tier 1 from 2025-06-01
    expect(sickMonth(reqs, "2025-06-01", "2025-12")).toEqual({ full: 19, half: 12, unpaid: 0 });
    expect(sickMonth(reqs, "2025-06-01", "2026-01")).toEqual({ full: 5, half: 0, unpaid: 0 });
  });
});

describe("a sick request being filled in", () => {
  const start = "2025-12-01"; // tier 1 all through 2026's first months
  it("prices the new days after the year's other sick leave", () => {
    const others = [sick("2026-02-01", "2026-02-25", "approved", "a")]; // 25 full
    expect(requestSickPay(others, start, { from: "2026-03-01", to: "2026-03-10" })).toEqual({ full: 5, half: 5, unpaid: 0 });
    expect(sickSplitLabel({ full: 5, half: 5, unpaid: 0 })).toBe("Paid in full: 5 days · half pay: 5 days");
    expect(sickSplitLabel({ full: 0, half: 0, unpaid: 1 })).toBe("Unpaid: 1 day");
  });

  it("leaves out the request being edited", () => {
    const others = [sick("2026-03-01", "2026-03-30", "approved", "edit")];
    expect(requestSickPay(others, start, { from: "2026-03-01", to: "2026-03-10" })).toEqual({ full: 10, half: 0, unpaid: 0 });
    expect(requestSickPay(others, start, { from: "2026-04-01", to: "2026-04-10" })).toEqual({ full: 0, half: 10, unpaid: 0 });
    expect(requestSickPay(others, start, { from: "2026-04-01", to: "2026-04-10" }, "edit")).toEqual({ full: 10, half: 0, unpaid: 0 });
  });

  it("counts both years of a request over New Year, and nothing for bad dates", () => {
    expect(requestSickPay([], "2025-06-01", { from: "2025-12-01", to: "2026-01-31" })).toEqual({ full: 60, half: 2, unpaid: 0 }); // 31 days each year: 30 full, 1 half;
    expect(requestSickPay([], start, { from: "2026-03-10", to: "2026-03-01" })).toEqual({ full: 0, half: 0, unpaid: 0 });
  });
});

describe("sick leave on the payslip", () => {
  const e = { monthlySalary: 600_000, dependents: 0 };

  it("takes off half a day for each half-pay day and a day for each unpaid day, at salary ÷ 30", () => {
    expect(sickDeduction(600_000, { half: 4, unpaid: 2 })).toBe(80_000); // 4 × 10 000 + 2 × 20 000
    const s = computePayslip(e, {}, 0, 1, { half: 4, unpaid: 2 });
    expect(s.sick).toEqual({ half: 4, unpaid: 2, amount: 80_000 });
    expect(s.gross).toBe(520_000);
    expect(s.abatement).toBe(130_000); // 25% of base after both deductions
  });

  it("adds to the manual unpaid absence", () => {
    const s = computePayslip(e, { absenceDays: 3 }, 0, 1, { half: 2, unpaid: 0 });
    expect(s.absence).toBe(60_000);
    expect(s.sick?.amount).toBe(20_000);
    expect(s.gross).toBe(520_000);
    expect(s.abatement).toBe(130_000);
  });

  it("never takes off more than the base salary, absence and sick leave together", () => {
    const s = computePayslip({ ...e, allowances: { transport: 25_000 } }, { absenceDays: 20 }, 0, 1, { half: 0, unpaid: 15 });
    expect(s.absence).toBe(400_000);
    expect(s.sick).toEqual({ half: 0, unpaid: 15, amount: 200_000 });
    expect(s.gross).toBe(25_000); // the allowance only
    expect(s.abatement).toBe(0);
    // Pro-rated month: the cap is the base earned
    const part = computePayslip(e, {}, 0, 0.5, { half: 0, unpaid: 20 });
    expect(part.base).toBe(300_000);
    expect(part.sick?.amount).toBe(300_000);
    expect(part.gross).toBe(0);
  });

  it("leaves the payslip as before without sick days, and reads old payslips without the field", () => {
    const plain = computePayslip(e);
    expect(computePayslip(e, {}, 0, 1, { half: 0, unpaid: 0 })).toEqual(plain);
    expect(plain).not.toHaveProperty("sick");
    expect(normalizeSlip({ gross: 100, net: 90 }).sick).toBeUndefined();
  });

  it("freezes closed months with their sick leave, and leaves frozen ones alone", () => {
    const seed = createSeed();
    const team = seed.team.filter((x) => x.id === "emp-ousmane");
    const requests: TeamRequest[] = [{ ...(sick("2026-08-01", "2026-09-20") as TeamRequest), id: "s", employeeId: "emp-ousmane", days: 0, duration: "", allDay: true, notes: "", submittedAt: "" }];
    const runs = freezeRuns({ "2026-09": { month: "2026-09", status: "paid", validatedAt: "" } }, team, requests);
    // Tier 1: 31 August days (30 full, 1 half), then 20 September days at half pay
    expect(runs["2026-09"].lines!["emp-ousmane"].sick).toEqual({ half: 20, unpaid: 0, amount: 150_000 });
    expect(freezeRuns(runs, team, [])["2026-09"]).toBe(runs["2026-09"]);
  });

  it("counts only sick days while employed, in the month someone leaves or starts", () => {
    const seed = createSeed();
    const base = seed.team.find((x) => x.id === "emp-ousmane")!;
    const leaver = { ...base, departure: { date: "2026-09-10", reason: "Other" as const, recordedAt: "" } };
    const requests: TeamRequest[] = [{ ...(sick("2026-08-01", "2026-09-20") as TeamRequest), id: "s", employeeId: "emp-ousmane", days: 0, duration: "", allDay: true, notes: "", submittedAt: "" }];
    // 10 September days at half pay, not the 20 booked
    expect(sickMonth(requests, leaver.startDate, "2026-09", "2026-09-10")).toEqual({ full: 0, half: 10, unpaid: 0 });
    const runs = freezeRuns({ "2026-09": { month: "2026-09", status: "paid", validatedAt: "" } }, [leaver], requests);
    expect(runs["2026-09"].lines!["emp-ousmane"].sick).toEqual({ half: 10, unpaid: 0, amount: 75_000 });
    // Days booked before a start date count for nothing
    expect(sickMonth([sick("2026-03-01", "2026-03-31")], "2026-03-20", "2026-03")).toEqual({ full: 12, half: 0, unpaid: 0 });
  });

  it("shows half pay in the seed's draft month", () => {
    const seed = createSeed();
    const ousmane = seed.team.find((x) => x.id === "emp-ousmane")!;
    expect(sickMonth(requestsOf(allRequests(seed), ousmane.id), ousmane.startDate, "2026-11")).toEqual({ full: 0, half: 3, unpaid: 0 });
    // October is closed with full pay: nothing taken off
    expect(seed.payrollRuns["2026-10"].lines![ousmane.id].sick).toBeUndefined();
  });
});
