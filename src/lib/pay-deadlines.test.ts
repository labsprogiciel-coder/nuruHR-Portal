import { describe, expect, it } from "vitest";
import { judgesPay, lastDayOfMonth, latestMonthToPay, payAttention, payDateError, payDeadline, payStatus } from "./pay-deadlines";
import type { PayrollRun } from "./types";

const run = (month: string, status: PayrollRun["status"], paidAt?: string): PayrollRun => ({ month, status, validatedAt: `${month}-25T09:00:00.000Z`, paidAt });

describe("pay deadline (art. 218)", () => {
  it("is the last day of the month + 8 days, across month and year ends", () => {
    expect(lastDayOfMonth("2026-11")).toBe("2026-11-30");
    expect(payDeadline("2026-11")).toBe("2026-12-08");
    expect(payDeadline("2026-10")).toBe("2026-11-08");
    expect(payDeadline("2026-12")).toBe("2027-01-08");
    // February: 28 days, 29 in a leap year
    expect(payDeadline("2027-02")).toBe("2027-03-08");
    expect(lastDayOfMonth("2028-02")).toBe("2028-02-29");
    expect(payDeadline("2028-02")).toBe("2028-03-08");
    expect(payDeadline("2026-01")).toBe("2026-02-08");
  });

  it("reads upcoming, due soon and overdue for an unpaid month", () => {
    expect(payStatus("2026-11", undefined, "2026-12-03")).toEqual({ kind: "upcoming", deadline: "2026-12-08", daysLeft: 5 });
    expect(payStatus("2026-11", undefined, "2026-12-05")).toEqual({ kind: "due-soon", deadline: "2026-12-08", daysLeft: 3 });
    expect(payStatus("2026-11", run("2026-11", "validated"), "2026-12-08")).toEqual({ kind: "due-soon", deadline: "2026-12-08", daysLeft: 0 });
    expect(payStatus("2026-11", run("2026-11", "validated"), "2026-12-11")).toEqual({ kind: "overdue", deadline: "2026-12-08", daysOverdue: 3 });
  });

  it("reads paid on time and paid late from the paid date", () => {
    expect(payStatus("2026-10", run("2026-10", "paid", "2026-10-30T09:00:00.000Z"), "2026-12-03")).toEqual({ kind: "paid-on-time", deadline: "2026-11-08", paidOn: "2026-10-30" });
    expect(payStatus("2026-10", run("2026-10", "paid", "2026-11-08T17:00:00.000Z"), "2026-12-03").kind).toBe("paid-on-time");
    expect(payStatus("2026-10", run("2026-10", "paid", "2026-11-10T09:00:00.000Z"), "2026-12-03")).toEqual({ kind: "paid-late", deadline: "2026-11-08", paidOn: "2026-11-10", daysLate: 2 });
    // A paid run saved without a date is read as on time
    expect(payStatus("2026-10", run("2026-10", "paid"), "2026-12-03").kind).toBe("paid-on-time");
  });

  it("flags the latest ended month when due soon or overdue, and older validated months left unpaid", () => {
    expect(latestMonthToPay("2026-12-03")).toBe("2026-11");
    expect(latestMonthToPay("2027-01-02")).toBe("2026-12");
    expect(payAttention({}, "2026-12-03")).toEqual([]);
    expect(payAttention({}, "2026-12-06").map((a) => [a.month, a.status.kind])).toEqual([["2026-11", "due-soon"]]);
    expect(payAttention({ "2026-11": run("2026-11", "paid", "2026-12-05T09:00:00.000Z") }, "2026-12-06")).toEqual([]);
    const runs = { "2026-10": run("2026-10", "validated"), "2026-11": run("2026-11", "validated") };
    expect(payAttention(runs, "2026-12-10").map((a) => [a.month, a.status.kind])).toEqual([
      ["2026-10", "overdue"],
      ["2026-11", "overdue"],
    ]);
    // The current month isn't due yet
    expect(payAttention({ "2026-11": run("2026-11", "paid", "2026-12-04T09:00:00.000Z"), "2026-12": run("2026-12", "validated") }, "2026-12-30")).toEqual([]);
  });

  it("accepts a paid-on day from the month's first day to today", () => {
    expect(payDateError("2026-11", "2026-12-03", "2026-12-03")).toBeNull();
    expect(payDateError("2026-11", "2026-11-01", "2026-12-03")).toBeNull();
    expect(payDateError("2026-11", "2026-10-31", "2026-12-03")).toMatch(/before the month/);
    expect(payDateError("2026-11", "2026-12-04", "2026-12-03")).toMatch(/future/);
    expect(payDateError("2026-11", "", "2026-12-03")).not.toBeNull();
  });
});

describe("which months are judged against the deadline", () => {
  const run: PayrollRun = { month: "2026-08", status: "validated", validatedAt: "2026-08-27T09:00:00.000Z", lines: {} };
  it("judges a month with a run, or the latest month to pay and later when someone is on payroll", () => {
    expect(judgesPay("2026-08", run, "2026-12-03", true)).toBe(true);
    expect(judgesPay("2026-11", undefined, "2026-12-03", true)).toBe(true);
    expect(judgesPay("2026-12", undefined, "2026-12-03", true)).toBe(true);
  });
  it("doesn't call months never run here overdue", () => {
    expect(judgesPay("2026-08", undefined, "2026-12-03", true)).toBe(false);
    expect(judgesPay("2026-11", undefined, "2026-12-03", false)).toBe(false);
  });
});
