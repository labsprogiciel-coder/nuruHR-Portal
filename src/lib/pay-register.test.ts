import { describe, expect, it } from "vitest";
import { registerCsvRows, registerEntries, registerRetention } from "./pay-register";
import { computePayslip } from "./payroll";
import { allRequests, employees } from "./team";
import { createSeed } from "./seed";
import type { PayrollRun, TeamRequest } from "./types";

describe("pay register (art. 221)", () => {
  const slip = computePayslip({ monthlySalary: 300_000, dependents: 0 });
  const runs: Record<string, PayrollRun> = {
    "2026-10": { month: "2026-10", status: "paid", validatedAt: "2026-10-26T09:00:00.000Z", paidAt: "2026-11-10T09:00:00.000Z", lines: { a: slip, gone: slip } },
    "2026-11": { month: "2026-11", status: "validated", validatedAt: "2026-11-27T09:00:00.000Z", lines: { a: slip } },
  };
  const allowance: TeamRequest = {
    id: "r1",
    employeeId: "a",
    status: "approved",
    type: "Annual leave",
    duration: "",
    days: 3,
    from: "2026-12-07",
    to: "2026-12-09",
    allDay: true,
    notes: "",
    submittedAt: "",
    allowancePaidOn: "2026-12-01",
    allowanceAmount: 30_000,
  };
  const people = [
    { id: "a", name: "Awa", cnssNumber: "BF-1" },
    { id: "gone", name: "Former employee", cnssNumber: "BF-2" },
  ];

  it("lists every frozen payslip and leave allowance paid, newest first, former employees included", () => {
    const entries = registerEntries(runs, [allowance, { ...allowance, id: "r2", allowancePaidOn: undefined }], people);
    expect(entries.map((e) => [e.kind, e.date, e.name])).toEqual([
      ["leave-allowance", "2026-12-01", "Awa"],
      ["payslip", "2026-11-27", "Awa"],
      ["payslip", "2026-11-10", "Awa"],
      ["payslip", "2026-11-10", "Former employee"],
    ]);
    expect(entries[1]).toMatchObject({ month: "2026-11", paidOn: null, toPay: slip.toPay });
    expect(entries[2]).toMatchObject({ month: "2026-10", paidOn: "2026-11-10", gross: slip.gross, cnss: slip.cnssEmployee, iuts: slip.iuts });
  });

  it("keeps a recorded allowance even if its leave is later cancelled", () => {
    const entries = registerEntries({}, [{ ...allowance, status: "cancelled" }], people);
    expect(entries.map((e) => [e.kind, e.date])).toEqual([["leave-allowance", "2026-12-01"]]);
  });

  it("is kept 10 years after the last entry", () => {
    expect(registerRetention([{ date: "2026-11-10" }, { date: "2026-12-01" }])).toEqual({ lastEntry: "2026-12-01", keepUntil: "2036-12-01" });
    // 29 February moves to the 28th
    expect(registerRetention([{ date: "2028-02-29" }])!.keepUntil).toBe("2038-02-28");
    expect(registerRetention([])).toBeNull();
  });

  it("exports every entry as CSV rows", () => {
    const entries = registerEntries(runs, [allowance], people);
    const rows = registerCsvRows(entries);
    expect(rows).toHaveLength(entries.length + 1);
    expect(rows[1]).toEqual(["2026-12-01", "Leave allowance (art. 194)", "2026-12-07 to 2026-12-09", "Awa", "BF-1", "", "", "", "", "", "", 30_000, "2026-12-01"]);
    expect(rows[2].slice(0, 4)).toEqual(["2026-11-27", "Payslip", "2026-11", "Awa"]);
  });

  it("covers the demo's closed months and allowances", () => {
    const seed = createSeed();
    const entries = registerEntries(seed.payrollRuns, allRequests(seed), employees(seed));
    const payslips = entries.filter((e) => e.kind === "payslip");
    expect(payslips.length).toBe(Object.values(seed.payrollRuns).reduce((n, r) => n + Object.keys(r.lines ?? {}).length, 0));
    expect(entries.some((e) => e.kind === "leave-allowance")).toBe(true);
    expect(entries.every((e) => !e.name.startsWith("emp-"))).toBe(true);
  });
});
