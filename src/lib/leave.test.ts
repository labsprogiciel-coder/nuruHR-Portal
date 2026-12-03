import { describe, expect, it } from "vitest";
import { annualEntitlement, seniorityBonusDays, yearsOfService } from "./labour-code";
import { computeLeaveStats, countedDays, entitlementBonuses, deductedDays, durationLabel, formatDays, overlappingRequest, workingDays } from "./leave";
import { createSeed } from "./seed";
import type { LeaveRequest } from "./types";

const req = (r: Partial<LeaveRequest> & Pick<LeaveRequest, "id" | "type" | "days" | "from">): LeaveRequest => ({
  status: "approved",
  duration: "",
  to: r.from,
  allDay: true,
  notes: "",
  submittedAt: "2026-01-01T00:00:00.000Z",
  ...r,
});

describe("leave rules", () => {
  it("computes the seeded balances under the Burkina Faso Labour Code", () => {
    const seed = createSeed();
    const stats = computeLeaveStats(seed, "2026-10-26");
    // 30 days a year + 4 carried over − 16.5 approved − 1 pending
    expect(stats.contract).toBe(30);
    expect(stats.carryover).toBe(4);
    expect(stats.available).toBe(16.5);
    expect(stats.pendingCount).toBe(2);
    expect(stats.pendingDays).toBe(1);
    expect(stats.upcoming).toBe(3.5);
    expect(stats.familyLeft).toBe(13); // 15 free days (art. 183) − 2 used
    expect(stats.holidays).toBe(16);
  });

  it("skips weekends and public holidays when counting working days", () => {
    const holidays = [{ id: "h", date: "2026-11-11", name: "Test" }];
    // Mon 9 → Sun 15: five weekdays minus one holiday
    expect(workingDays("2026-11-09", "2026-11-15", holidays)).toHaveLength(4);
  });

  it("counts annual leave in calendar days, minus public holidays", () => {
    const holidays = [{ id: "h", date: "2026-08-05", name: "Independence Day" }];
    expect(countedDays("Annual leave", "2026-08-03", "2026-08-09", holidays)).toHaveLength(6);
    expect(countedDays("Family event", "2026-08-03", "2026-08-09", holidays)).toHaveLength(4);
  });

  it("only deducts family events beyond 15 working days a year (art. 183)", () => {
    const d = deductedDays([
      req({ id: "a", type: "Family event", days: 9, from: "2026-02-01" }),
      req({ id: "b", type: "Family event", days: 8, from: "2026-05-01" }),
      req({ id: "c", type: "Sick", days: 3, from: "2026-06-01" }),
      req({ id: "d", type: "Annual leave", days: 5, from: "2026-07-01" }),
    ]);
    expect([...d.values()]).toEqual([0, 2, 0, 5]);
  });

  it("adds seniority days and pro-rates the hiring year", () => {
    expect(seniorityBonusDays(19)).toBe(0);
    expect(seniorityBonusDays(20)).toBe(2);
    expect(seniorityBonusDays(27)).toBe(4);
    expect(seniorityBonusDays(31)).toBe(6);
    expect(yearsOfService("2006-11-01", "2026-10-31")).toBe(19);
    expect(yearsOfService("2006-11-01", "2026-11-01")).toBe(20);
    expect(annualEntitlement(30, "2006-01-15", "2026-10-26")).toEqual({ base: 30, seniority: 2, youngMother: 0, unpaidLeave: 0, total: 32 });
    // Hired Jul 1: six full months → 15 days
    expect(annualEntitlement(30, "2026-07-01", "2026-10-26").total).toBe(15);
    // Hired Jul 10: July isn't a full month → 12.5 days
    expect(annualEntitlement(30, "2026-07-10", "2026-10-26").total).toBe(12.5);
  });

  it("adds the young-mother days to the entitlement and the balance", () => {
    const mother = { sex: "female" as const, birthDate: "2005-03-01", children: 2 };
    // Not pro-rated in the hiring year, like seniority: 15 + 4
    expect(annualEntitlement(30, "2026-07-01", "2026-10-26", mother)).toEqual({ base: 15, seniority: 0, youngMother: 4, unpaidLeave: 0, total: 19 });
    expect(annualEntitlement(30, "2020-01-01", "2026-10-26", { ...mother, sex: "male" }).youngMother).toBe(0);
    // Hired for a later year: no entitlement yet, so no young-mother days either
    expect(annualEntitlement(30, "2027-01-05", "2026-12-02", { ...mother, birthDate: "2006-05-01", children: 1 })).toEqual({ base: 0, seniority: 0, youngMother: 0, unpaidLeave: 0, total: 0 });
    const state = { requests: [], settings: { ...createSeed().settings, contractDays: 30, carryoverDays: 0 }, holidays: [] };
    const stats = computeLeaveStats({ ...state, profile: { startDate: "2024-01-01", ...mother } }, "2026-10-26");
    expect(stats).toMatchObject({ contract: 34, available: 34, seniority: 0, youngMother: 4, youngMotherChildren: 2 });
    expect(entitlementBonuses(stats)).toEqual(["4 for young mother (2 children)"]);
    expect(entitlementBonuses({ seniority: 2, youngMother: 2, youngMotherChildren: 1 })).toEqual(["2 for seniority", "2 for young mother (1 child)"]);
    // Without the facts (or without a profile at all) nothing changes
    expect(computeLeaveStats({ ...state, profile: { startDate: "2024-01-01" } }, "2026-10-26")).toMatchObject({ contract: 30, youngMother: 0 });
    expect(computeLeaveStats(state, "2026-10-26").contract).toBe(30);
  });

  it("labels durations naturally", () => {
    expect(durationLabel(1, 0)).toBe("1 day");
    expect(durationLabel(2, 4)).toBe("2 days 4 hours");
    expect(durationLabel(0, 1)).toBe("1 hour");
    expect(formatDays(0.75)).toBe("0.75");
    expect(formatDays(7)).toBe("7");
  });

  it("spots leave that overlaps a pending or approved request", () => {
    const booked = [
      req({ id: "a", type: "Annual leave", days: 5, from: "2026-11-16", to: "2026-11-20" }),
      req({ id: "b", type: "Personal", days: 0.25, from: "2026-11-25", allDay: false, start: 540, end: 660 }),
      req({ id: "c", type: "Annual leave", days: 2, from: "2026-12-01", to: "2026-12-02", status: "declined" }),
    ];
    const ask = (from: string, to = from) => ({ from, to, allDay: true });
    expect(overlappingRequest(booked, ask("2026-11-20", "2026-11-23"))?.id).toBe("a");
    expect(overlappingRequest(booked, ask("2026-11-21", "2026-11-22"))).toBeUndefined();
    // Editing a request doesn't clash with itself; declined requests don't block
    expect(overlappingRequest(booked, ask("2026-11-16", "2026-11-20"), "a")).toBeUndefined();
    expect(overlappingRequest(booked, ask("2026-12-01"))).toBeUndefined();
    // Part days clash only when the hours overlap, or with a full day
    const hours = (start: number, end: number) => ({ from: "2026-11-25", to: "2026-11-25", allDay: false, start, end });
    expect(overlappingRequest(booked, hours(600, 720))?.id).toBe("b");
    expect(overlappingRequest(booked, hours(660, 720))).toBeUndefined();
    expect(overlappingRequest(booked, ask("2026-11-25"))?.id).toBe("b");
  });

  it("counts leave over New Year in each year for the days taken in it", () => {
    const seed = createSeed();
    const holidays = seed.holidays;
    const all = countedDays("Annual leave", "2026-12-28", "2027-01-05", holidays).length;
    const in2026 = countedDays("Annual leave", "2026-12-28", "2026-12-31", holidays).length;
    const in2027 = countedDays("Annual leave", "2027-01-01", "2027-01-05", holidays).length;
    expect(in2026 + in2027).toBe(all);
    const over = req({ id: "ny", type: "Annual leave", days: all, from: "2026-12-28", to: "2027-01-05" });
    const state = { ...seed, requests: [] as LeaveRequest[] };
    const base26 = computeLeaveStats(state, "2026-11-01").available;
    const base27 = computeLeaveStats(state, "2027-02-01").available;
    expect(base26 - computeLeaveStats({ ...state, requests: [over] }, "2026-11-01").available).toBe(in2026);
    expect(base27 - computeLeaveStats({ ...state, requests: [over] }, "2027-02-01").available).toBe(in2027);
  });
});
