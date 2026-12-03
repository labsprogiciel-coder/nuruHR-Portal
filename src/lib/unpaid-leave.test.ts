import { describe, expect, it } from "vitest";
import {
  annualEntitlement,
  COUNTED_IN,
  DEDUCTED,
  serviceYears,
  sickPayTier,
  suspendedDays,
  unpaidLeaveReduction,
} from "./labour-code";
import { computeLeaveStats, entitlementBonuses, LEAVE_COLORS, LEAVE_TYPES } from "./leave";
import { computePayslip, normalizeSlip, unpaidLeaveDeduction } from "./payroll";
import { createSeed } from "./seed";
import { requestsOf, sickDays } from "./sick-pay";
import { allRequests, employmentEnd, freezeRuns, monthShare } from "./team";
import type { Employee, Holiday, LeaveRequest, LeaveStatus, LeaveType, TeamRequest } from "./types";
import {
  careRun,
  childCareCheck,
  childCareLastDay,
  isUnpaid,
  paidLeaveSuspensions,
  spouseCareCheck,
  spouseCareLastDay,
  trainingCheck,
  under18Check,
  unpaidLeaveCheck,
  unpaidLeaveHint,
  unpaidLeaveMonth,
  type OtherRequest,
} from "./unpaid-leave";

const NEW_TYPES: LeaveType[] = ["Child care", "Spouse care", "Training or event", "Under-18 leave"];

const r = (type: LeaveType, from: string, to: string, status: LeaveStatus = "approved", id?: string): OtherRequest => ({ id, type, status, from, to });

describe("unpaid leave types", () => {
  it("are listed, coloured, counted by the Code's unit and never deducted", () => {
    for (const t of NEW_TYPES) {
      expect(LEAVE_TYPES).toContain(t);
      expect(LEAVE_COLORS[t]).toBe("cyan");
      expect(DEDUCTED[t]).toBe(false);
      expect(isUnpaid(t)).toBe(true);
      expect(unpaidLeaveHint(t)).toMatch(/^Unpaid · not taken from annual leave · /);
    }
    expect(COUNTED_IN).toMatchObject({ "Child care": "calendar", "Spouse care": "calendar", "Training or event": "working", "Under-18 leave": "calendar" });
    expect(isUnpaid("Annual leave")).toBe(false);
    expect(unpaidLeaveHint("Sick")).toBeNull();
  });
});

describe("child care (art. 184)", () => {
  it("lasts 6 months less a day, or a year for a seriously ill child", () => {
    expect(childCareLastDay("2027-01-15")).toBe("2027-07-14");
    expect(childCareLastDay("2027-01-15", true)).toBe("2028-01-14");
    // No 31 August: the period ends on the last day of the month
    expect(childCareLastDay("2027-02-28")).toBe("2027-08-27");
    expect(childCareLastDay("2026-08-31")).toBe("2027-02-28");
  });

  it("blocks a request longer than allowed", () => {
    expect(childCareCheck({ type: "Child care", from: "2027-01-15", to: "2027-07-14" }, [], "2026-11-01").error).toBeNull();
    expect(childCareCheck({ type: "Child care", from: "2027-01-15", to: "2027-07-15" }, [], "2026-11-01").error).toBe(
      "At most 6 months per request: end by 2027-07-14 (art. 184).",
    );
    expect(childCareCheck({ type: "Child care", from: "2027-01-15", to: "2027-12-31", seriousIllness: true }, [], "2026-11-01").error).toBeNull();
    expect(childCareCheck({ type: "Child care", from: "2027-01-15", to: "2028-01-15", seriousIllness: true }, [], "2026-11-01").error).toMatch(/^At most 1 year/);
  });

  it("is renewable once: a third period in a row is blocked", () => {
    const first = r("Child care", "2027-01-15", "2027-07-14");
    const renewal = r("Child care", "2027-07-15", "2028-01-14", "pending");
    expect(childCareCheck({ type: "Child care", from: "2027-07-15", to: "2028-01-14" }, [first], "2026-11-01").error).toBeNull();
    expect(childCareCheck({ type: "Child care", from: "2028-01-15", to: "2028-07-14" }, [first, renewal], "2026-11-01").error).toBe(
      "Renewable once: this would be a third period in a row (art. 184).",
    );
    // After a break it is a new leave; declined requests don't count
    expect(childCareCheck({ type: "Child care", from: "2028-01-16", to: "2028-07-14" }, [first, renewal], "2026-11-01").error).toBeNull();
    expect(childCareCheck({ type: "Child care", from: "2028-01-15", to: "2028-07-14" }, [first, { ...renewal, status: "declined" }], "2026-11-01").error).toBeNull();
  });

  it("joins the periods on both sides of a request into one run", () => {
    const before = r("Child care", "2027-01-01", "2027-01-31");
    const after = r("Child care", "2027-03-01", "2027-03-31");
    const other = r("Spouse care", "2027-04-01", "2027-04-30");
    expect(careRun({ type: "Child care", from: "2027-02-01", to: "2027-02-28" }, [after, other, before])).toEqual([
      { from: "2027-01-01", to: "2027-01-31" },
      { from: "2027-02-01", to: "2027-02-28" },
      { from: "2027-03-01", to: "2027-03-31" },
    ]);
  });

  it("warns when asked less than a month ahead, unless the child is seriously ill", () => {
    const draft = { type: "Child care" as const, from: "2027-01-15", to: "2027-03-31" };
    expect(childCareCheck(draft, [], "2026-12-15").warning).toBeNull();
    expect(childCareCheck(draft, [], "2026-12-16").warning).toBe("Asked less than a month before it starts (by 2026-12-15): the employer may refuse (art. 184).");
    expect(childCareCheck({ ...draft, seriousIllness: true }, [], "2026-12-16").warning).toBeNull();
    // A request already sent is measured from when it was sent
    expect(childCareCheck({ ...draft, submittedAt: "2026-11-01T09:00:00.000Z" }, [], "2027-01-10").warning).toBeNull();
    expect(childCareCheck({ ...draft, submittedAt: "2027-01-02T09:00:00.000Z" }, [], "2026-11-01").warning).not.toBeNull();
  });

  it("doesn't check the notice on leave HR records once agreed, late or backdated", () => {
    const late = { type: "Child care" as const, from: "2026-12-10", to: "2027-05-09" };
    const ctx = { today: "2026-12-03", holidays: [] };
    expect(unpaidLeaveCheck(late, [], ctx).warning).not.toBeNull();
    expect(unpaidLeaveCheck(late, [], { ...ctx, recorded: true })).toEqual({ error: null, warning: null });
    expect(unpaidLeaveCheck({ ...late, from: "2026-11-01" }, [], { ...ctx, recorded: true }).warning).toBeNull();
    // The limits still hold
    expect(unpaidLeaveCheck({ ...late, to: "2027-06-10" }, [], { ...ctx, recorded: true }).error).toMatch(/^At most 6 months/);
  });
});

describe("spouse care (art. 109 point 15)", () => {
  it("allows 3 months per request", () => {
    expect(spouseCareLastDay("2026-03-02")).toBe("2026-06-01");
    expect(spouseCareCheck({ type: "Spouse care", from: "2026-03-02", to: "2026-06-01" }, []).error).toBeNull();
    expect(spouseCareCheck({ type: "Spouse care", from: "2026-03-02", to: "2026-06-02" }, []).error).toBe("At most 3 months per request: end by 2026-06-01 (art. 109).");
  });

  it("allows 6 months in a row with the renewal", () => {
    const first = r("Spouse care", "2026-03-02", "2026-06-01");
    expect(spouseCareCheck({ type: "Spouse care", from: "2026-06-02", to: "2026-09-01" }, [first]).error).toBeNull();
    const second = r("Spouse care", "2026-06-02", "2026-07-31", "pending");
    expect(spouseCareCheck({ type: "Spouse care", from: "2026-08-01", to: "2026-09-01" }, [first, second]).error).toBeNull();
    expect(spouseCareCheck({ type: "Spouse care", from: "2026-08-01", to: "2026-09-15" }, [first, second]).error).toBe(
      "Renewable once: 6 months in a row at most, to 2026-09-01 (art. 109).",
    );
  });
});

describe("training or event (art. 186)", () => {
  // 2 March 2026 is a Monday
  const used = [r("Training or event", "2026-03-02", "2026-03-13"), r("Training or event", "2026-06-01", "2026-06-03", "pending")];

  it("allows 15 working days a year, approved and pending together", () => {
    expect(trainingCheck({ type: "Training or event", from: "2026-09-07", to: "2026-09-08" }, used, []).error).toBeNull();
    expect(trainingCheck({ type: "Training or event", from: "2026-09-07", to: "2026-09-09" }, used, []).error).toBe(
      "At most 15 working days a year (art. 186): 2 days left in 2026.",
    );
    // A new year starts afresh; declined requests hold nothing
    expect(trainingCheck({ type: "Training or event", from: "2027-01-04", to: "2027-01-08" }, used, []).error).toBeNull();
    expect(trainingCheck({ type: "Training or event", from: "2026-09-07", to: "2026-09-09" }, [{ ...used[0], status: "declined" }, used[1]], []).error).toBeNull();
  });

  it("leaves weekends and public holidays out of the 15 days", () => {
    const holidays: Holiday[] = [{ id: "h", date: "2026-09-09", name: "Holiday" }];
    expect(trainingCheck({ type: "Training or event", from: "2026-09-07", to: "2026-09-09" }, used, holidays).error).toBeNull();
  });

  it("warns past 3 separate absences of paid leave and training in the year", () => {
    const paid = [r("Annual leave", "2026-01-05", "2026-01-09"), r("Annual leave", "2026-04-06", "2026-04-10", "pending"), r("Half-day leave", "2026-05-04", "2026-05-04")];
    const draft = { type: "Training or event" as const, from: "2026-09-07", to: "2026-09-08" };
    expect(paidLeaveSuspensions(paid, 2026, [], draft)).toBe(4);
    expect(trainingCheck(draft, paid, []).warning).toBe(
      "This makes more than 3 separate absences of paid leave and training or events in 2026; the Code allows 3 (art. 186).",
    );
    // Annual leave Tuesday to Friday, then training from Monday: one absence
    const joined = [paid[0], paid[1], r("Annual leave", "2026-09-01", "2026-09-04")];
    expect(paidLeaveSuspensions(joined, 2026, [], draft)).toBe(3);
    expect(trainingCheck(draft, joined, []).warning).toBeNull();
    // Sick leave isn't paid leave
    expect(trainingCheck(draft, [paid[0], paid[1], r("Sick", "2026-05-04", "2026-05-04")], []).warning).toBeNull();
  });
});

describe("under-18 leave (art. 180 al. 2)", () => {
  const birth = "2009-06-01";

  it("needs a birth date and someone under 18 on the first day", () => {
    const draft = { type: "Under-18 leave" as const, from: "2026-12-01", to: "2026-12-10" };
    expect(under18Check(draft, [], birth, []).error).toBeNull();
    expect(under18Check(draft, [], undefined, []).error).toBe("No birth date on file: under-18 leave needs one (art. 180).");
    expect(under18Check({ ...draft, from: "2027-06-01", to: "2027-06-05" }, [], birth, []).error).toBe("Only for workers under 18 on the first day of leave (art. 180).");
    expect(under18Check({ ...draft, from: "2027-05-31", to: "2027-06-05" }, [], birth, []).error).toBeNull();
  });

  it("allows 30 calendar days a year across their requests", () => {
    const taken = [r("Under-18 leave", "2026-07-01", "2026-07-25")];
    expect(under18Check({ type: "Under-18 leave", from: "2026-12-01", to: "2026-12-05" }, taken, birth, []).error).toBeNull();
    expect(under18Check({ type: "Under-18 leave", from: "2026-12-01", to: "2026-12-10" }, taken, birth, []).error).toBe(
      "At most 30 calendar days a year (art. 180): 5 days left in 2026.",
    );
  });
});

describe("unpaidLeaveCheck", () => {
  const ctx = { today: "2026-12-03", holidays: [] as Holiday[] };
  it("runs the type's rules, and none for other types or incomplete dates", () => {
    expect(unpaidLeaveCheck({ type: "Spouse care", from: "2026-03-02", to: "2026-06-02" }, [], ctx).error).toMatch(/^At most 3 months/);
    expect(unpaidLeaveCheck({ type: "Under-18 leave", from: "2026-12-07", to: "2026-12-08" }, [], ctx).error).toMatch(/^No birth date/);
    expect(unpaidLeaveCheck({ type: "Child care", from: "2026-12-07", to: "2026-12-31" }, [], { ...ctx, format: (k) => `[${k}]` }).warning).toMatch(/\[2026-11-07\]/);
    expect(unpaidLeaveCheck({ type: "Annual leave", from: "2026-03-02", to: "2027-06-02" }, [], ctx)).toEqual({ error: null, warning: null });
    expect(unpaidLeaveCheck({ type: "Spouse care", from: "2026-06-02", to: "2026-03-02" }, [], ctx)).toEqual({ error: null, warning: null });
  });
});

describe("art. 109: suspensions don't earn paid leave or seniority", () => {
  const spouse = r("Spouse care", "2026-03-02", "2026-05-01");

  it("counts approved child and spouse care days once each", () => {
    expect(suspendedDays([spouse], "2026-01-01", "2026-12-31")).toBe(61);
    expect(suspendedDays([spouse, r("Child care", "2026-04-01", "2026-04-10")], "2026-01-01", "2026-12-31")).toBe(61);
    expect(suspendedDays([spouse], "2026-04-01", "2026-04-30")).toBe(30);
    expect(suspendedDays([{ ...spouse, status: "pending" }, r("Training or event", "2026-06-01", "2026-06-05"), r("Annual leave", "2026-07-01", "2026-07-31")], "2026-01-01", "2026-12-31")).toBe(0);
  });

  it("takes yearlyDays ÷ 12 per 30 days off the allowance, to the half day", () => {
    expect(unpaidLeaveReduction(30, 61)).toBe(5);
    expect(unpaidLeaveReduction(30, 45)).toBe(4); // 3.75
    expect(unpaidLeaveReduction(30, 29)).toBe(2.5); // 2.42
    expect(unpaidLeaveReduction(36, 30)).toBe(3);
    expect(annualEntitlement(30, "2015-01-01", "2026-10-26", undefined, [spouse])).toEqual({ base: 25, seniority: 0, youngMother: 0, unpaidLeave: 5, total: 25 });
    // Only the part in the leave year counts; pending leave doesn't
    expect(annualEntitlement(30, "2015-01-01", "2026-10-26", undefined, [r("Child care", "2025-12-01", "2026-01-29")]).unpaidLeave).toBe(2.5);
    expect(annualEntitlement(30, "2015-01-01", "2026-10-26", undefined, [{ ...spouse, status: "pending" }]).unpaidLeave).toBe(0);
    // Never below nothing: hired mid-November, 2.5 days, then on child care
    expect(annualEntitlement(30, "2026-11-15", "2026-12-01", undefined, [r("Child care", "2026-11-15", "2026-12-31")])).toMatchObject({ base: 0, unpaidLeave: 2.5 });
  });

  it("leaves suspended days out of seniority", () => {
    const care = r("Child care", "2010-01-01", "2010-03-02"); // 61 days
    expect(serviceYears("2006-01-15", [], "2026-02-01")).toBe(20);
    expect(serviceYears("2006-01-15", [care], "2026-02-01")).toBe(19);
    // Leave after the date doesn't count yet
    expect(serviceYears("2006-01-15", [care], "2009-12-31")).toBe(3);
    expect(serviceYears("2006-01-15", [], "2009-12-31")).toBe(3);
    expect(annualEntitlement(30, "2006-01-15", "2026-02-01").seniority).toBe(2);
    expect(annualEntitlement(30, "2006-01-15", "2026-02-01", undefined, [care]).seniority).toBe(0);
    expect(serviceYears("", [care], "2026-02-01")).toBe(0);
    // A year completed before a suspension across 29 February stays completed
    const leap = r("Child care", "2024-01-01", "2024-02-29"); // 60 days
    expect(serviceYears("2023-01-01", [leap], "2024-03-01")).toBe(1);
    expect(serviceYears("2023-01-01", [leap], "2024-12-31")).toBe(1);
    expect(serviceYears("2023-01-01", [leap], "2025-01-01")).toBe(1);
    expect(serviceYears("2023-01-01", [leap], "2025-03-02")).toBe(2);
  });

  it("moves the sick-pay tier with seniority (art. 113)", () => {
    const care = r("Child care", "2025-06-01", "2025-06-30");
    expect(sickPayTier("2025-03-01", "2026-03-01").tier).toBe(2);
    expect(sickPayTier("2025-03-01", "2026-03-01", [care]).tier).toBe(1);
    const sick = r("Sick", "2026-03-01", "2026-03-02");
    expect(sickDays([sick], "2025-03-01", 2026)[0].tier.tier).toBe(2);
    expect(sickDays([sick, care], "2025-03-01", 2026)[0].tier.tier).toBe(1);
  });

  it("shows the reduction in the balance", () => {
    const req = (x: OtherRequest, days: number): LeaveRequest => ({ ...x, id: x.id ?? `${x.type}-${x.from}`, duration: "", days, allDay: true, notes: "", submittedAt: "2026-01-01T00:00:00.000Z" });
    const stats = computeLeaveStats(
      {
        requests: [req(spouse, 57), req(r("Annual leave", "2026-06-01", "2026-06-05"), 5)],
        settings: { contractDays: 30, carryoverDays: 0 } as never,
        holidays: [],
        profile: { startDate: "2015-01-01" },
      },
      "2026-10-26",
    );
    expect(stats).toMatchObject({ contract: 25, unpaidLeave: 5, available: 20 });
    expect(entitlementBonuses(stats)).toEqual(["−5 for unpaid leave (art. 109)"]);
    expect(entitlementBonuses({ seniority: 2, youngMother: 0, youngMotherChildren: 0, unpaidLeave: 2.5 })).toEqual(["2 for seniority", "−2.5 for unpaid leave (art. 109)"]);
  });
});

describe("unpaid leave in payroll", () => {
  const holidays: Holiday[] = [{ id: "h", date: "2026-11-01", name: "All Saints’ Day" }];

  it("counts the approved days in the month, as the request counts them", () => {
    const list = [
      r("Training or event", "2026-11-18", "2026-11-20"),
      r("Under-18 leave", "2026-10-28", "2026-11-05"),
      r("Child care", "2026-12-01", "2026-12-31"),
      r("Spouse care", "2026-11-25", "2026-11-26", "pending"),
      r("Sick", "2026-11-10", "2026-11-12"),
    ];
    // 3 working days + 5 calendar days less the holiday
    expect(unpaidLeaveMonth(list, holidays, "2026-11")).toBe(7);
    expect(unpaidLeaveMonth(list, holidays, "2026-10")).toBe(4);
    expect(unpaidLeaveMonth(list, holidays, "2026-12")).toBe(31);
    // Only while employed
    expect(unpaidLeaveMonth(list, holidays, "2026-11", "2026-11-19")).toBe(2);
    expect(unpaidLeaveMonth(list, holidays, "2026-11", undefined, "2026-11-03")).toBe(2);
    expect(unpaidLeaveMonth(list, holidays, "2026-11", "2026-12-01")).toBe(0);
  });

  it("counts every day of a suspension, public holidays included, and a whole month as 30 days", () => {
    const xmas: Holiday[] = [
      { id: "a", date: "2026-12-11", name: "Proclamation Day" },
      { id: "b", date: "2026-12-25", name: "Christmas" },
      { id: "c", date: "2027-05-01", name: "Labour Day" },
    ];
    const care = [r("Child care", "2026-12-01", "2027-05-31")];
    expect(unpaidLeaveMonth(care, xmas, "2026-12")).toBe(31);
    expect(unpaidLeaveMonth(care, xmas, "2027-02")).toBe(30);
    expect(unpaidLeaveMonth(care, xmas, "2027-05")).toBe(31);
    // Part of a month: the holiday inside a suspension counts, not inside Under-18 leave
    expect(unpaidLeaveMonth([r("Spouse care", "2026-12-20", "2026-12-26")], xmas, "2026-12")).toBe(7);
    expect(unpaidLeaveMonth([r("Under-18 leave", "2026-12-20", "2026-12-26")], xmas, "2026-12")).toBe(6);
    // Overlapping requests count a day once
    expect(unpaidLeaveMonth([r("Child care", "2026-12-01", "2026-12-10"), r("Under-18 leave", "2026-12-08", "2026-12-12")], xmas, "2026-12")).toBe(11);
    // Fully on leave for the part of the month they were employed
    expect(unpaidLeaveMonth(care, xmas, "2027-02", "2027-02-15")).toBe(30);

    const worker = { monthlySalary: 300_000, dependents: 0, allowances: { transport: 25_000 } };
    for (const month of ["2026-12", "2027-02", "2027-05"]) {
      const slip = computePayslip(worker, {}, 0, 1, undefined, unpaidLeaveMonth(care, xmas, month));
      expect(slip.unpaidLeave?.amount).toBe(300_000);
      expect(slip.gross).toBe(25_000);
    }
  });

  const e: Pick<Employee, "monthlySalary" | "dependents" | "executive" | "allowances"> = { monthlySalary: 900_000, dependents: 0 };

  it("takes a thirtieth of the salary per day, like an unpaid absence", () => {
    expect(unpaidLeaveDeduction(900_000, 3)).toBe(90_000);
    const slip = computePayslip(e, {}, 0, 1, undefined, 3);
    expect(slip.unpaidLeave).toEqual({ days: 3, amount: 90_000 });
    const absent = computePayslip(e, { absenceDays: 3 });
    expect(slip).toMatchObject({ gross: absent.gross, abatement: absent.abatement, iuts: absent.iuts, net: absent.net });
    expect(computePayslip(e).unpaidLeave).toBeUndefined();
    expect(computePayslip(e, {}, 0, 1, undefined, 0).unpaidLeave).toBeUndefined();
  });

  it("never takes off more than the month's base with absence and sick leave", () => {
    const slip = computePayslip(e, { absenceDays: 20 }, 0, 1, { half: 0, unpaid: 5 }, 10);
    expect(slip.absence + slip.sick!.amount + slip.unpaidLeave!.amount).toBe(900_000);
    expect(slip.unpaidLeave).toEqual({ days: 10, amount: 150_000 });
    expect(slip.gross).toBe(0);
    expect(slip.abatement).toBe(0);
  });

  it("reads payslips frozen before it existed", () => {
    expect(normalizeSlip({ gross: 500_000, net: 400_000 }).unpaidLeave).toBeUndefined();
  });

  it("is frozen with a closed month", () => {
    const seed = createSeed();
    const boukary = seed.team.find((x) => x.id === "emp-boukary")!;
    const runs = freezeRuns({ "2026-11": { month: "2026-11", status: "validated", validatedAt: "" } }, [boukary], allRequests(seed), seed.holidays);
    expect(runs["2026-11"].lines!["emp-boukary"].unpaidLeave).toEqual({ days: 3, amount: 95_000 });
  });
});

describe("seed", () => {
  const seed = createSeed();
  const all: TeamRequest[] = allRequests(seed);

  it("shows the deduction on November's draft payslip", () => {
    const boukary = seed.team.find((x) => x.id === "emp-boukary")!;
    const days = unpaidLeaveMonth(requestsOf(all, boukary.id), seed.holidays, "2026-11", boukary.startDate, employmentEnd(boukary));
    expect(days).toBe(3);
    expect(computePayslip(boukary, seed.payrollInputs["2026-11"][boukary.id], 0, monthShare(boukary, "2026-11"), undefined, days).unpaidLeave).toEqual({ days: 3, amount: 95_000 });
  });

  it("has a child care request filed in time and within the limits", () => {
    const care = all.find((x) => x.type === "Child care")!;
    const others = requestsOf(all, care.employeeId).filter((x) => x.id !== care.id);
    expect(unpaidLeaveCheck(care, others, { today: "2026-12-03", holidays: seed.holidays })).toEqual({ error: null, warning: null });
  });
});
