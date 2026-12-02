import { describe, expect, it } from "vitest";
import {
  birthCheck,
  breastfeedingPeriod,
  inPostBirthWeeks,
  lateCertifiedStart,
  maternityEnd,
  maternityExtension,
  maternityStartProblem,
  maternityStartWindow,
  noWorkUntil,
  onMaternityLeave,
  postBirthLimitEnd,
} from "./labour-code";
import { diffDays } from "./dates";
import type { LeaveRequest } from "./types";

const approved = (from: string, to: string, extra: Partial<LeaveRequest> = {}) => ({ type: "Maternity" as const, status: "approved" as const, from, to, ...extra });

describe("maternity start window (art. 169)", () => {
  it("runs from 8 to 4 weeks before the due date", () => {
    expect(maternityStartWindow("2027-02-15")).toEqual({ earliest: "2026-12-21", latest: "2027-01-18" });
    expect(maternityStartProblem({ from: "2027-01-11", dueDate: "2027-02-15" })).toBeNull();
    expect(maternityStartProblem({ from: "2026-12-21", dueDate: "2027-02-15" })).toBeNull();
    expect(maternityStartProblem({ from: "2027-01-18", dueDate: "2027-02-15" })).toBeNull();
    expect(maternityStartProblem({ from: "2026-12-20", dueDate: "2027-02-15" })).toBe("Start between 2026-12-21 and 2027-01-18 (art. 169)");
    expect(maternityStartProblem({ from: "2027-01-19", dueDate: "2027-02-15" })).toBe("Start between 2026-12-21 and 2027-01-18 (art. 169)");
  });

  it("goes up to 2 weeks before with a doctor's certificate", () => {
    expect(maternityStartWindow("2027-02-15", true)).toEqual({ earliest: "2026-12-21", latest: "2027-02-01" });
    expect(maternityStartProblem({ from: "2027-01-25", dueDate: "2027-02-15", lateStartCertified: true })).toBeNull();
    expect(maternityStartProblem({ from: "2027-02-01", dueDate: "2027-02-15", lateStartCertified: true })).toBeNull();
    expect(maternityStartProblem({ from: "2027-02-02", dueDate: "2027-02-15", lateStartCertified: true }, (k) => `<${k}>`)).toBe(
      "Start between <2026-12-21> and <2027-02-01> (art. 169)",
    );
    // The certificate doesn't allow an earlier start
    expect(maternityStartProblem({ from: "2026-12-20", dueDate: "2027-02-15", lateStartCertified: true })).not.toBeNull();
  });

  it("isn't checked without a due date (requests saved before it was asked for)", () => {
    expect(maternityStartProblem({ from: "2027-06-01" })).toBeNull();
  });
});

describe("maternity end", () => {
  it("is 14 weeks less a day, plus the extension weeks", () => {
    expect(maternityEnd("2027-01-11")).toBe("2027-04-18");
    expect(diffDays("2027-01-11", maternityEnd("2027-01-11")) + 1).toBe(98);
    expect(maternityEnd("2027-01-11", 2)).toBe("2027-05-02");
    expect(maternityEnd("2027-01-11", 3)).toBe("2027-05-09");
    // Never more than 3 weeks
    expect(maternityEnd("2027-01-11", 5)).toBe("2027-05-09");
    expect(maternityExtension(-1)).toBe(0);
    expect(maternityExtension(undefined)).toBe(0);
  });
});

describe("after the birth (art. 169 al. 3, art. 171)", () => {
  // Due Feb 15, leave Jan 11 – Apr 18
  const leave = { from: "2027-01-11", to: "2027-04-18", dueDate: "2027-02-15" };

  it("limits the leave to 10 weeks after a birth on or after the due date", () => {
    expect(postBirthLimitEnd("2027-02-15")).toBe("2027-04-25");
    expect(postBirthLimitEnd("2027-02-15", 2)).toBe("2027-05-09");
    // Born on the due date: Apr 18 is within 10 weeks
    expect(birthCheck({ ...leave, birthDate: "2027-02-15" })).toEqual({ tooLongUntil: null, earliestReturn: null, adjustedEnd: null });
    // Extended to May 9, born on the due date: past the 10 weeks after the birth (to Apr 25)
    const long = { from: "2027-01-04", to: "2027-05-09", dueDate: "2027-02-15", birthDate: "2027-02-15" };
    expect(birthCheck(long)).toEqual({ tooLongUntil: "2027-04-25", earliestReturn: null, adjustedEnd: "2027-04-25" });
    // The extension weeks add to the limit
    expect(birthCheck({ ...long, extensionWeeks: 2 }).tooLongUntil).toBeNull();
  });

  it("doesn't apply the limit to an early birth or a late certified start", () => {
    const long = { from: "2026-12-21", to: "2027-05-09", dueDate: "2027-02-15" };
    // Born on the due date: May 9 is past the 10 weeks (to Apr 25)
    expect(birthCheck({ ...long, birthDate: "2027-02-15" }).tooLongUntil).toBe("2027-04-25");
    // Born early, even by a day: no limit
    expect(birthCheck({ ...long, birthDate: "2027-02-14" }).tooLongUntil).toBeNull();
    expect(birthCheck({ ...long, birthDate: "2027-02-01" }).tooLongUntil).toBeNull();
    // No due date on file: the birth isn't known to be early, so the limit applies
    expect(birthCheck({ ...long, dueDate: undefined, birthDate: "2027-02-01" }).tooLongUntil).toBe("2027-04-11");
    // Started 3 weeks before the due date with a certificate
    const late = { from: "2027-01-25", to: "2027-05-02", dueDate: "2027-02-15", lateStartCertified: true, birthDate: "2027-02-15" };
    expect(lateCertifiedStart(late)).toBe(true);
    expect(birthCheck(late).tooLongUntil).toBeNull();
    // A certificate without the late start isn't the exception
    expect(lateCertifiedStart({ ...late, from: "2027-01-18" })).toBe(false);
    expect(birthCheck({ ...late, from: "2026-12-21", to: "2027-05-02" }).tooLongUntil).toBe("2027-04-25");
  });

  it("asks for 6 weeks off after the birth, even if she agrees", () => {
    expect(noWorkUntil("2027-03-01")).toBe("2027-04-11");
    // Born late, on Mar 20: the leave ends Apr 18, inside the 6 weeks (to Apr 30)
    expect(birthCheck({ ...leave, birthDate: "2027-03-20" })).toEqual({ tooLongUntil: null, earliestReturn: "2027-05-01", adjustedEnd: "2027-04-30" });
    // Ending on the 6 weeks' last day is fine
    expect(birthCheck({ ...leave, to: "2027-04-30", birthDate: "2027-03-20" }).earliestReturn).toBeNull();
    expect(birthCheck(leave)).toEqual({ tooLongUntil: null, earliestReturn: null, adjustedEnd: null });
  });

  it("handles a birth before the leave starts", () => {
    // Leave Jan 18 – Apr 25 (4 weeks before the due date), born Jan 10, five weeks early
    const early = { from: "2027-01-18", to: "2027-04-25", dueDate: "2027-02-15", birthDate: "2027-01-10" };
    // Early birth: no 10-week limit; the leave already covers the 6 weeks (to Feb 20)
    expect(birthCheck(early)).toEqual({ tooLongUntil: null, earliestReturn: null, adjustedEnd: null });
    const list = [approved("2027-01-18", "2027-04-25", { birthDate: "2027-01-10" })];
    // The days between the birth and the leave start are in the 6 weeks
    expect(inPostBirthWeeks(list, "2027-01-12")).toBe(true);
    expect(onMaternityLeave(list, "2027-01-12")).toBe(false);
    expect(inPostBirthWeeks(list, "2027-02-20")).toBe(true);
    expect(inPostBirthWeeks(list, "2027-02-21")).toBe(false);
  });

  it("knows when a day is in the leave or the 6 weeks after a birth", () => {
    const list = [approved("2027-01-11", "2027-04-18", { birthDate: "2027-03-20" })];
    expect(onMaternityLeave(list, "2027-01-11")).toBe(true);
    expect(onMaternityLeave(list, "2027-04-19")).toBe(false);
    expect(onMaternityLeave([{ ...list[0], status: "pending" }], "2027-02-01")).toBe(false);
    expect(inPostBirthWeeks(list, "2027-04-30")).toBe(true);
    expect(inPostBirthWeeks(list, "2027-05-01")).toBe(false);
    expect(inPostBirthWeeks(list, "2027-03-19")).toBe(false);
  });
});

describe("breastfeeding breaks (art. 172)", () => {
  it("run 15 months from her return, the day after the leave ends", () => {
    const list = [approved("2027-01-11", "2027-04-18")];
    expect(breastfeedingPeriod(list, "2027-04-18")).toBeNull();
    expect(breastfeedingPeriod(list, "2027-04-19")).toEqual({ from: "2027-04-19", until: "2028-07-18" });
    expect(breastfeedingPeriod(list, "2028-07-18")).toEqual({ from: "2027-04-19", until: "2028-07-18" });
    expect(breastfeedingPeriod(list, "2028-07-19")).toBeNull();
    // Only approved maternity leave counts
    expect(breastfeedingPeriod([{ ...list[0], status: "pending" as const }], "2027-05-01")).toBeNull();
    expect(breastfeedingPeriod([{ ...list[0], type: "Sick" as const }], "2027-05-01")).toBeNull();
  });

  it("ends on the month's last day when the date doesn't exist there", () => {
    // Back on Nov 30, 2026: 15 months later is Feb 2028, which has 29 days
    expect(breastfeedingPeriod([approved("2026-08-23", "2026-11-29")], "2026-12-01")?.until).toBe("2028-02-29");
    // Back on May 31: ends Aug 30
    expect(breastfeedingPeriod([approved("2027-02-22", "2027-05-30")], "2027-06-01")?.until).toBe("2028-08-30");
    // Back on Jan 1: ends Mar 31 of the next year
    expect(breastfeedingPeriod([approved("2026-09-25", "2026-12-31")], "2027-01-02")?.until).toBe("2028-03-31");
  });

  it("follows the latest leave that has ended", () => {
    const list = [approved("2024-01-01", "2024-04-07"), approved("2026-01-05", "2026-04-12")];
    expect(breastfeedingPeriod(list, "2026-05-01")?.from).toBe("2026-04-13");
  });
});
