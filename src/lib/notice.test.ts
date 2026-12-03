import { describe, expect, it } from "vitest";
import {
  averageMonthlyPay,
  damagesCaps,
  departureInitiator,
  freeDaysOff,
  irregularity,
  leaveSurcharge,
  limitationDate,
  noticeApplies,
  noticeCategory,
  noticeEnd,
  noticeIndemnity,
  noticeLength,
  noticeLengthLabel,
  noticeShortfall,
  noticeSummary,
  severanceNote,
  writtenNotificationApplies,
} from "./notice";
import { computePayslip } from "./payroll";
import { createSeed } from "./seed";
import type { DepartureNotice, PayrollRun, TeamRequest, TrialCategory } from "./types";

// Base + housing = 360 000 a month; transport is left out
const e = { id: "e", contract: "CDI" as const, category: "staff" as const, monthlySalary: 300_000, dependents: 0, allowances: { housing: 60_000, transport: 30_000 } };
const runs = (slips: Record<string, ReturnType<typeof computePayslip>>): Record<string, PayrollRun> =>
  Object.fromEntries(Object.entries(slips).map(([month, slip]) => [month, { month, status: "paid", validatedAt: "", lines: { e: slip } }]));
const leave = (from: string, to: string, extra: Partial<TeamRequest> = {}): TeamRequest => ({
  id: `lv-${from}`,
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
const written: DepartureNotice = { notifiedOn: "2026-11-20", inWriting: true, reasonStated: true };

describe("who ends the contract and when notice applies (art. 75, 79)", () => {
  it("names the party taking the initiative", () => {
    expect(departureInitiator("Dismissal")).toBe("employer");
    expect(departureInitiator("Serious misconduct")).toBe("employer");
    expect(departureInitiator("Resignation")).toBe("employee");
    for (const r of ["Mutual agreement", "Retirement", "End of contract", "Other"] as const) expect(departureInitiator(r)).toBeNull();
  });

  it("applies to a CDI ended by one party, outside the trial, and not for serious misconduct", () => {
    expect(noticeApplies(e, "Resignation", "2026-12-19")).toBe(true);
    expect(noticeApplies(e, "Dismissal", "2026-12-19")).toBe(true);
    expect(noticeApplies(e, "Mutual agreement", "2026-12-19")).toBe(false);
    // CDD, apprentice and intern contracts are excluded (art. 69, 71 apply instead)
    expect(noticeApplies({ contract: "CDD" }, "Dismissal", "2026-12-19")).toBe(false);
    expect(noticeApplies({ contract: "Intern" }, "Resignation", "2026-12-19")).toBe(false);
    // Serious misconduct: no notice, but the written reasoned letter is still required
    expect(noticeApplies(e, "Serious misconduct", "2026-12-19")).toBe(false);
    expect(writtenNotificationApplies(e, "Serious misconduct", "2026-12-19")).toBe(true);
    expect(writtenNotificationApplies({ contract: "CDD" }, "Serious misconduct", "2026-12-19")).toBe(false);
    // During the trial either party ends it without notice (art. 52)
    const trial = { ...e, trialEnd: "2026-12-31" };
    expect(noticeApplies(trial, "Resignation", "2026-12-31")).toBe(false);
    expect(writtenNotificationApplies(trial, "Dismissal", "2026-12-15")).toBe(false);
    expect(noticeApplies(trial, "Resignation", "2027-01-01")).toBe(true);
  });
});

describe("notice length and end (art. 75, 76)", () => {
  it("is 8 days, 1 month or 3 months by category; 1 month assumed when not set", () => {
    expect(noticeLength("hourly")).toEqual({ days: 8, assumed: false });
    expect(noticeLength("staff")).toEqual({ months: 1, assumed: false });
    expect(noticeLength("supervisor")).toEqual({ months: 3, assumed: false });
    expect(noticeLength(undefined)).toEqual({ months: 1, assumed: true });
    expect(noticeLengthLabel({ days: 8 })).toBe("8 days");
    expect(noticeLengthLabel({ months: 1 })).toBe("1 month");
    expect(noticeLengthLabel({ months: 3 })).toBe("3 months");
  });

  it("counts the handover day as the first day", () => {
    expect(noticeEnd("2026-12-03", { days: 8 })).toBe("2026-12-10");
    expect(noticeEnd("2026-11-20", { months: 1 })).toBe("2026-12-19");
    expect(noticeEnd("2026-12-31", { months: 1 })).toBe("2027-01-30");
    expect(noticeEnd("2026-12-28", { days: 8 })).toBe("2027-01-04");
    expect(noticeEnd("2026-11-15", { months: 3 })).toBe("2027-02-14");
  });

  it("ends on the month's last day when the target month is shorter", () => {
    expect(noticeEnd("2027-01-31", { months: 1 })).toBe("2027-02-28");
    expect(noticeEnd("2027-01-30", { months: 1 })).toBe("2027-02-28");
    expect(noticeEnd("2027-01-29", { months: 1 })).toBe("2027-02-28");
    expect(noticeEnd("2027-01-28", { months: 1 })).toBe("2027-02-27");
    // Leap year
    expect(noticeEnd("2028-01-31", { months: 1 })).toBe("2028-02-29");
    expect(noticeEnd("2028-01-29", { months: 1 })).toBe("2028-02-28");
    expect(noticeEnd("2026-11-30", { months: 3 })).toBe("2027-02-28");
    expect(noticeEnd("2027-03-31", { months: 1 })).toBe("2027-04-30");
  });
});

describe("days off to look for a job (art. 77)", () => {
  it("gives 2 working days per full week of notice", () => {
    expect(freeDaysOff("2026-11-20", "2026-12-19")).toBe(8);
    expect(freeDaysOff("2026-12-03", "2026-12-10")).toBe(2);
    expect(freeDaysOff("2026-12-03", "2026-12-09")).toBe(2);
    expect(freeDaysOff("2026-12-03", "2026-12-08")).toBe(0);
    expect(freeDaysOff("2026-12-03", "2026-12-01")).toBe(0);
    expect(freeDaysOff("2026-11-15", "2027-02-14")).toBe(26);
  });
});

describe("notice not observed (art. 78)", () => {
  it("counts calendar days from the day after the last day worked to the end of the notice", () => {
    expect(noticeShortfall("2026-11-20", "2026-12-10", { months: 1 })).toBe(9);
    expect(noticeShortfall("2026-11-20", "2026-12-18", { months: 1 })).toBe(1);
    expect(noticeShortfall("2026-11-20", "2026-12-19", { months: 1 })).toBe(0);
    expect(noticeShortfall("2026-11-20", "2026-12-31", { months: 1 })).toBe(0);
    // No notice at all: left the day before, or on the day, it was notified
    expect(noticeShortfall("2026-11-20", "2026-11-15", { months: 1 })).toBe(30);
    expect(noticeShortfall("2026-12-03", "2026-12-03", { days: 8 })).toBe(7);
  });

  it("costs a whole month of pay for a whole month not observed, whatever the month's length", () => {
    // Feb 1 to Feb 28: 28 days
    expect(noticeIndemnity(360_000, "2027-02-01", { months: 1 }, noticeShortfall("2027-02-01", "2027-01-31", { months: 1 }))).toBe(360_000);
    // Dec 1 to Dec 31: 31 days
    expect(noticeIndemnity(360_000, "2026-12-01", { months: 1 }, 31)).toBe(360_000);
    // 3 months from Dec 1, none observed: 89 days
    expect(noticeIndemnity(360_000, "2026-12-01", { months: 3 }, noticeShortfall("2026-12-01", "2026-11-30", { months: 3 }))).toBe(1_080_000);
    // Half of a 28-day month
    expect(noticeIndemnity(360_000, "2027-02-01", { months: 1 }, 14)).toBe(180_000);
    // 8 days' notice: average pay ÷ 30 a day
    expect(noticeIndemnity(360_000, "2026-12-03", { days: 8 }, 7)).toBe(84_000);
    expect(noticeIndemnity(360_000, "2026-12-03", { days: 8 }, 0)).toBe(0);
  });
});

describe("average global monthly pay (art. 85, 88)", () => {
  it("falls back to the current salary and allowances, without transport, with no payslip", () => {
    expect(averageMonthlyPay(e, {}, "2026-12-15")).toEqual({ monthly: 360_000, months: 0, fallback: true, sinceHire: false });
  });

  it("averages the full-month payslips of the 6 months before the month of departure", () => {
    const slip = computePayslip(e);
    const raised = computePayslip({ ...e, monthlySalary: 400_000 });
    const r = runs({
      "2026-05": computePayslip({ ...e, monthlySalary: 900_000 }), // before the window
      "2026-06": slip,
      "2026-07": slip,
      "2026-08": slip,
      "2026-09": slip,
      "2026-10": raised,
      "2026-11": raised,
      "2026-12": computePayslip({ ...e, monthlySalary: 900_000 }), // the month of departure
    });
    expect(averageMonthlyPay(e, r, "2026-12-15")).toEqual({ monthly: Math.round((4 * 360_000 + 2 * 460_000) / 6), months: 6, fallback: false, sinceHire: false });
  });

  it("averages since hire with under 6 months' service, leaving out the part month of hire", () => {
    const r = runs({
      "2026-09": computePayslip(e, {}, 0, 0.5),
      "2026-10": computePayslip(e, { bonus: 60_000 }),
      "2026-11": computePayslip(e),
    });
    expect(averageMonthlyPay({ ...e, startDate: "2026-09-16" }, r, "2026-12-15")).toEqual({ monthly: 390_000, months: 2, fallback: false, sinceHire: true });
    // Long service but only two closed months on record: not "since hire"
    expect(averageMonthlyPay({ ...e, startDate: "2010-01-04" }, r, "2026-12-15").sinceHire).toBe(false);
    // Only the part month: the current pay is used
    expect(averageMonthlyPay(e, runs({ "2026-11": computePayslip(e, {}, 0, 0.5) }), "2026-12-15").fallback).toBe(true);
  });
});

describe("notice ended around annual leave (art. 90)", () => {
  const booked = [leave("2026-12-10", "2026-12-20")];
  const ends = "2027-01-31";
  it("adds 1 month's pay when notified less than 15 days before the leave", () => {
    expect(leaveSurcharge(e, booked, "2026-11-30", ends, 360_000)).toMatchObject({ amount: 360_000, basis: "1 month's pay", assumed: false, when: "before" });
    expect(leaveSurcharge(e, booked, "2026-11-26", ends, 360_000)?.when).toBe("before");
    expect(leaveSurcharge(e, booked, "2026-11-25", ends, 360_000)).toBeNull();
  });

  it("adds it when notified during the leave", () => {
    expect(leaveSurcharge(e, booked, "2026-12-10", ends, 360_000)?.when).toBe("during");
    expect(leaveSurcharge(e, booked, "2026-12-20", ends, 360_000)?.when).toBe("during");
    expect(leaveSurcharge(e, booked, "2026-12-21", ends, 360_000)).toBeNull();
  });

  it("doesn't count leave starting after the working relationship ends", () => {
    // 8 days' notice from Dec 1 ends Dec 8: the leave from Dec 12 is never taken
    expect(leaveSurcharge({ category: "hourly" }, [leave("2026-12-12", "2026-12-20")], "2026-12-01", "2026-12-08", 360_000)).toBeNull();
    // Leaving on Dec 9, before the leave starts on Dec 10
    expect(leaveSurcharge(e, booked, "2026-11-30", "2026-12-09", 360_000)).toBeNull();
    expect(leaveSurcharge(e, booked, "2026-11-30", "2026-12-10", 360_000)?.when).toBe("before");
  });

  it("adds 8 days' pay for a worker paid by the hour or day", () => {
    expect(leaveSurcharge({ category: "hourly" }, booked, "2026-12-01", "2026-12-10", 360_000)).toMatchObject({ amount: 96_000, basis: "8 days' pay", assumed: false });
  });

  it("assumes paid by the month when the category isn't set, to verify", () => {
    expect(leaveSurcharge({}, booked, "2026-12-01", ends, 360_000)).toMatchObject({ amount: 360_000, basis: "1 month's pay", assumed: true });
  });

  it("only counts approved annual leave", () => {
    expect(leaveSurcharge(e, [leave("2026-12-10", "2026-12-20", { status: "pending" })], "2026-12-01", ends, 360_000)).toBeNull();
    expect(leaveSurcharge(e, [leave("2026-12-10", "2026-12-20", { type: "Sick" })], "2026-12-01", ends, 360_000)).toBeNull();
  });
});

describe("irregular ending (art. 83, 84)", () => {
  it("owes the worker 3 months when a dismissal isn't in writing or doesn't state the reason", () => {
    expect(irregularity({ initiator: "employer", inWriting: true, reasonStated: true, averageMonthly: 360_000 })).toBeNull();
    expect(irregularity({ initiator: "employer", inWriting: true, reasonStated: false, averageMonthly: 360_000 })).toEqual({
      owedBy: "employer",
      months: 3,
      amount: 1_080_000,
      missing: ["reason"],
    });
    expect(irregularity({ initiator: "employer", inWriting: false, reasonStated: false, averageMonthly: 360_000 })?.missing).toEqual(["writing", "reason"]);
  });

  it("owes the employer 1 month when a resignation isn't in writing", () => {
    expect(irregularity({ initiator: "employee", inWriting: false, reasonStated: true, averageMonthly: 360_000 })).toEqual({
      owedBy: "employee",
      months: 1,
      amount: 360_000,
      missing: ["writing"],
    });
    expect(irregularity({ initiator: "employee", inWriting: true, reasonStated: false, averageMonthly: 360_000 })).toBeNull();
  });
});

describe("severance, damages and limitation (art. 81, 87, 89)", () => {
  it("names severance on a dismissal without a number, and says it isn't due for serious misconduct", () => {
    expect(severanceNote("Dismissal")).toContain("collective agreement");
    expect(severanceNote("Dismissal")).not.toMatch(/\d{3}/);
    expect(severanceNote("Serious misconduct")).toContain("No severance");
    expect(severanceNote("Resignation")).toBeNull();
  });

  it("shows the damages caps on a dismissal only", () => {
    expect(damagesCaps("Dismissal", 360_000)).toEqual({ worker: 2_160_000, employer: 8_640_000 });
    expect(damagesCaps("Resignation", 360_000)).toBeNull();
    expect(damagesCaps("Serious misconduct", 360_000)).toBeNull();
  });

  it("bars claims 5 years after the last day", () => {
    expect(limitationDate("2026-12-19")).toBe("2031-12-19");
    expect(limitationDate("2028-02-29")).toBe("2033-02-28");
  });
});

describe("notice summary", () => {
  const base = { employee: e, runs: {}, leave: [] as TeamRequest[] };

  it("is null when no written notification is required", () => {
    expect(noticeSummary({ ...base, reason: "Mutual agreement", lastDay: "2026-12-19", notice: written })).toBeNull();
    expect(noticeSummary({ ...base, employee: { ...e, contract: "CDD" }, reason: "Dismissal", lastDay: "2026-12-19", notice: written })).toBeNull();
  });

  it("owes the worker the notice not observed on a dismissal", () => {
    const s = noticeSummary({ ...base, reason: "Dismissal", lastDay: "2026-12-10", notice: written })!;
    expect(s.notice).toMatchObject({ end: "2026-12-19", shortfallDays: 9, freeDays: 6, indemnity: { owedBy: "employer", amount: 108_000 }, leftEarlyForNewJob: false });
    expect(s.irregularity).toBeNull();
    expect(s.severance).toContain("art. 81");
    expect(s.damagesCaps).toEqual({ worker: 2_160_000, employer: 8_640_000 });
  });

  it("owes nothing when a dismissed worker leaves early for a new job (art. 77)", () => {
    const s = noticeSummary({ ...base, reason: "Dismissal", lastDay: "2026-12-10", notice: { ...written, leftEarlyForNewJob: true } })!;
    expect(s.notice).toMatchObject({ shortfallDays: 9, indemnity: null, leftEarlyForNewJob: true });
  });

  it("has the worker owe the notice not observed on a resignation", () => {
    const s = noticeSummary({ ...base, reason: "Resignation", lastDay: "2026-12-10", notice: { ...written, leftEarlyForNewJob: true } })!;
    expect(s.notice?.indemnity).toEqual({ owedBy: "employee", amount: 108_000 });
    expect(s.notice?.leftEarlyForNewJob).toBe(false);
    expect(s.severance).toBeNull();
    expect(s.damagesCaps).toBeNull();
    expect(noticeSummary({ ...base, reason: "Resignation", lastDay: "2026-12-19", notice: { ...written, reasonStated: false } })!.resignationReasonMissing).toBe(true);
  });

  it("owes exactly 1 month of average pay for a 1-month notice from Feb 1 not observed at all", () => {
    const s = noticeSummary({ ...base, reason: "Dismissal", lastDay: "2027-01-31", notice: { ...written, notifiedOn: "2027-02-01" } })!;
    expect(s.notice).toMatchObject({ end: "2027-02-28", shortfallDays: 28, indemnity: { owedBy: "employer", amount: s.pay.monthly } });
  });

  it("flags an assumed category", () => {
    const s = noticeSummary({ ...base, employee: { ...e, category: undefined }, reason: "Resignation", lastDay: "2026-12-19", notice: written })!;
    expect(s.notice?.length).toEqual({ months: 1, assumed: true });
  });

  it("keeps the category recorded with the notice when the employee's category changes later", () => {
    const recorded = { ...written, category: "staff" as const };
    const at = (category: TrialCategory | undefined) =>
      noticeSummary({ ...base, employee: { ...e, category }, leave: [leave("2026-11-25", "2026-12-05")], reason: "Dismissal", lastDay: "2026-12-10", notice: recorded })!;
    const before = at("staff");
    expect(before.notice).toMatchObject({ length: { months: 1, assumed: false }, end: "2026-12-19", shortfallDays: 9 });
    expect(at("supervisor")).toEqual(before);
    expect(at("hourly")).toEqual(before);
    expect(at(undefined)).toEqual(before);
    // The art. 90 surcharge basis follows the recorded category too
    const hourly = noticeSummary({ ...base, employee: { ...e, category: "staff" }, leave: [leave("2026-11-25", "2026-12-05")], reason: "Dismissal", lastDay: "2026-12-10", notice: { ...written, category: "hourly" } })!;
    expect(hourly.notice?.length).toEqual({ days: 8, assumed: false });
    expect(hourly.surcharge).toMatchObject({ basis: "8 days' pay", assumed: false });
    // An older record without it follows the employee's current category
    expect(noticeCategory({ category: "supervisor" }, written)).toBe("supervisor");
    expect(noticeCategory({ category: "supervisor" }, recorded)).toBe("staff");
    expect(noticeCategory({}, written)).toBeUndefined();
  });

  it("gives no notice for serious misconduct but still checks the letter", () => {
    const s = noticeSummary({ ...base, reason: "Serious misconduct", lastDay: "2026-11-20", notice: { ...written, inWriting: false } })!;
    expect(s.notice).toBeNull();
    expect(s.surcharge).toBeNull();
    expect(s.irregularity).toMatchObject({ owedBy: "employer", amount: 1_080_000 });
    expect(s.severance).toContain("No severance");
  });

  it("adds the art. 90 surcharge, owed by whoever ends the contract", () => {
    const s = noticeSummary({ ...base, leave: [leave("2026-11-25", "2026-12-05")], reason: "Dismissal", lastDay: "2026-12-19", notice: written })!;
    expect(s.surcharge).toMatchObject({ owedBy: "employer", amount: 360_000, when: "before" });
  });
});

describe("the seeded dismissal", () => {
  it("shows Boukary's 3 months' notice running past today, with the art. 90 surcharge", () => {
    const seed = createSeed();
    const boukary = seed.team.find((x) => x.id === "emp-boukary")!;
    const dep = boukary.departure!;
    expect(dep.notice?.notifiedOn).toBe("2026-11-30");
    expect(dep.notice?.category).toBe("supervisor");
    const s = noticeSummary({
      employee: boukary,
      reason: dep.reason,
      lastDay: dep.date,
      notice: dep.notice!,
      runs: seed.payrollRuns,
      leave: seed.teamRequests.filter((r) => r.employeeId === "emp-boukary"),
    })!;
    expect(s.notice).toMatchObject({ end: "2027-02-28", shortfallDays: 0, indemnity: null });
    expect(s.notice!.end > "2026-12-03").toBe(true);
    expect(s.surcharge).toMatchObject({ owedBy: "employer", when: "before", leave: { id: "tr-15" } });
    // September and October are closed: base + housing, transport left out
    expect(s.pay).toMatchObject({ fallback: false, months: 2 });
    expect(s.irregularity).toBeNull();
    expect(limitationDate(dep.date)).toBe("2032-02-28");
  });
});
