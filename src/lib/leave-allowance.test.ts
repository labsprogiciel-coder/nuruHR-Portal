import { describe, expect, it } from "vitest";
import {
  calendarDays,
  leaveAllowanceAttention,
  leaveAllowanceDue,
  leaveAllowanceError,
  leaveAllowanceList,
  leaveAllowanceMinimum,
  leaveAllowanceStatus,
  withAssumedAllowances,
} from "./leave-allowance";
import { computePayslip } from "./payroll";
import { createSeed } from "./seed";
import type { PayrollRun, TeamRequest } from "./types";

const e = { id: "e", monthlySalary: 300_000, dependents: 0, allowances: { housing: 60_000, transport: 30_000 } };
const runWith = (month: string, slip: ReturnType<typeof computePayslip>): PayrollRun => ({ month, status: "paid", validatedAt: "", lines: { e: slip } });
const leave = (id: string, from: string, to: string, extra: Partial<TeamRequest> = {}): TeamRequest => ({
  id,
  employeeId: "e",
  status: "approved",
  type: "Annual leave",
  duration: "",
  days: 0,
  from,
  to,
  allDay: true,
  notes: "",
  submittedAt: "",
  ...extra,
});

describe("leave allowance minimum (art. 194, 215)", () => {
  it("averages the pay elements of the 12 months before the leave, without transport", () => {
    const runs = {
      // Inside the window (Dec 2025 – Nov 2026): 360 000 and 360 000 + 40 000 bonus
      "2026-10": runWith("2026-10", computePayslip(e)),
      "2026-11": runWith("2026-11", computePayslip(e, { bonus: 40_000 })),
      // Outside: the leave's own month and 13 months before
      "2026-12": runWith("2026-12", computePayslip(e, { bonus: 1_000_000 })),
      "2025-11": runWith("2025-11", computePayslip(e, { bonus: 1_000_000 })),
    };
    const m = leaveAllowanceMinimum(e, runs, { from: "2026-12-07", to: "2026-12-16" });
    expect(m).toMatchObject({ months: 2, monthlyAverage: 380_000, days: 10 });
    // 380 000 ÷ 30 × 10 calendar days
    expect(m.minimum).toBe(126_667);
  });

  it("counts overtime and the pro-rated base, and averages only the months with a payslip", () => {
    const part = computePayslip(e, { overtime15: 10 }, 0, 0.5);
    const m = leaveAllowanceMinimum(e, { "2026-06": runWith("2026-06", part) }, { from: "2027-01-04", to: "2027-01-04" });
    expect(m.months).toBe(1);
    expect(m.monthlyAverage).toBe(part.base + part.allowances.housing! + part.overtime);
    expect(m.minimum).toBe(Math.round(m.monthlyAverage / 30));
  });

  it("falls back to the current base and allowances (no transport) with no payslip", () => {
    const m = leaveAllowanceMinimum(e, {}, { from: "2027-02-27", to: "2027-03-02" });
    // Calendar days over the end of February: Feb 27, 28, Mar 1, 2
    expect(m).toMatchObject({ months: 0, monthlyAverage: 360_000, days: 4, minimum: 48_000 });
    expect(calendarDays("2028-02-28", "2028-03-01")).toBe(3);
    // Another employee's payslips don't count
    expect(leaveAllowanceMinimum({ ...e, id: "x" }, { "2026-10": runWith("2026-10", computePayslip(e, { bonus: 90_000 })) }, { from: "2026-12-01", to: "2026-12-01" }).months).toBe(0);
  });
});

describe("leave allowance status", () => {
  it("is due the day before the leave, due soon within 3 days, late once the leave starts", () => {
    const r = { from: "2026-12-07" };
    expect(leaveAllowanceDue(r)).toBe("2026-12-06");
    expect(leaveAllowanceStatus(r, "2026-12-01")).toEqual({ kind: "due", due: "2026-12-06", daysLeft: 5 });
    expect(leaveAllowanceStatus(r, "2026-12-03")).toEqual({ kind: "due-soon", due: "2026-12-06", daysLeft: 3 });
    expect(leaveAllowanceStatus(r, "2026-12-06").kind).toBe("due-soon");
    expect(leaveAllowanceStatus(r, "2026-12-07")).toEqual({ kind: "late", due: "2026-12-06" });
    expect(leaveAllowanceStatus({ ...r, allowancePaidOn: "2026-12-05" }, "2026-12-09")).toEqual({ kind: "paid", due: "2026-12-06", paidOn: "2026-12-05", late: false });
    expect(leaveAllowanceStatus({ ...r, allowancePaidOn: "2026-12-07" }, "2026-12-09")).toMatchObject({ kind: "paid", late: true });
  });

  it("lists approved annual leave within 45 days, and past leave only while unpaid", () => {
    const list = [
      leave("soon", "2026-12-07", "2026-12-10"),
      leave("soon-paid", "2026-12-20", "2026-12-24", { allowancePaidOn: "2026-12-01", allowanceAmount: 1 }),
      leave("far", "2027-01-20", "2027-01-24"),
      leave("past-unpaid", "2026-11-20", "2026-11-22"),
      leave("past-paid", "2026-11-10", "2026-11-12", { allowancePaidOn: "2026-11-09" }),
      leave("pending", "2026-12-08", "2026-12-09", { status: "pending" }),
      leave("sick", "2026-12-08", "2026-12-09", { type: "Sick" }),
    ];
    expect(leaveAllowanceList(list, "2026-12-03").map((r) => r.id)).toEqual(["past-unpaid", "soon", "soon-paid"]);
    expect(leaveAllowanceAttention(list, "2026-12-03").map((r) => r.id)).toEqual(["past-unpaid", "soon"]);
  });

  it("accepts an amount of zero or more paid up to today", () => {
    expect(leaveAllowanceError("2026-12-03", 0, "2026-12-03")).toBeNull();
    expect(leaveAllowanceError("2026-12-04", 10, "2026-12-03")).toMatch(/future/);
    expect(leaveAllowanceError("2026-12-03", -1, "2026-12-03")).toMatch(/zero or more/);
    expect(leaveAllowanceError("2026-12-03", Number.NaN, "2026-12-03")).not.toBeNull();
  });
});

describe("assumed allowances (v16)", () => {
  it("marks leave started before the date as paid the day before, at the minimum", () => {
    const list = [leave("past", "2026-11-10", "2026-11-12"), leave("future", "2026-12-07", "2026-12-08"), leave("kept", "2026-10-01", "2026-10-01", { allowancePaidOn: "2026-10-01", allowanceAmount: 5 })];
    const out = withAssumedAllowances(list, () => e, {}, "2026-12-03");
    expect(out[0]).toMatchObject({ allowancePaidOn: "2026-11-09", allowanceAmount: 36_000 });
    expect(out[1]).toBe(list[1]);
    expect(out[2]).toBe(list[2]);
  });

  it("seeds paid allowances for leave taken, and one due soon for Boukary", () => {
    const seed = createSeed();
    const all = [...seed.requests, ...seed.teamRequests].filter((r) => r.status === "approved" && r.type === "Annual leave");
    expect(all.filter((r) => r.from < "2026-12-01").every((r) => r.allowancePaidOn && r.allowanceAmount! > 0)).toBe(true);
    const boukary = seed.teamRequests.find((r) => r.id === "tr-15")!;
    expect(boukary.allowancePaidOn).toBeUndefined();
    expect(leaveAllowanceStatus(boukary, "2026-12-03").kind).toBe("due-soon");
  });
});
