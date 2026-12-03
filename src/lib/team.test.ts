import { describe, expect, it } from "vitest";
import { fixedTermCount } from "./labour-code";
import { createSeed } from "./seed";
import { allRequests, departmentBreakdown, employedIn, fixedTermOverrun, freezeRuns, monthShare, employeeLeaveStats, employees, hrAlerts, initialsOf, isCurrent, isOff, ME, trialStatus } from "./team";
import type { Employee, TeamRequest } from "./types";

const TODAY = "2026-10-31";

describe("team helpers", () => {
  const seed = createSeed();
  const team = employees(seed);
  const byId = new Map(team.map((e) => [e.id, e]));

  it("takes the signed-in user's identity from their profile", () => {
    const me = byId.get(ME)!;
    expect(me.name).toBe(seed.profile.name);
    expect(me.contract).toBe("CDI");
    expect(allRequests(seed).filter((r) => r.employeeId === ME)).toHaveLength(seed.requests.length);
  });

  it("matches the employee's own balance for the signed-in user", () => {
    expect(employeeLeaveStats(byId.get(ME)!, seed, TODAY).available).toBe(16.5);
  });

  it("adds the seniority bonus and pro-rates the hiring year", () => {
    // Issouf: 22 years → 30 + 2, less 5 for his 61 days of spouse care (art. 109: 30 ÷ 12 × 61 ÷ 30,
    // to the half day); 10 days approved this year, 2 free family days, 6 carried over
    const issouf = employeeLeaveStats(byId.get("emp-issouf")!, seed, TODAY);
    expect(issouf).toMatchObject({ contract: 27, seniority: 2, unpaidLeave: 5 });
    expect(issouf.available).toBe(27 + 6 - 10);
    // Rasmata: hired Sep 1 → four full months → 10 days, plus 2 young-mother days (art. 182):
    // she was 21 on 1 January 2026 and has one approved child, so 12
    const rasmata = employeeLeaveStats(byId.get("emp-rasmata")!, seed, TODAY);
    expect(rasmata).toMatchObject({ contract: 12, youngMother: 2, youngMotherChildren: 1 });
    // She turns 22 in November 2026, so the bonus is gone in 2027
    expect(employeeLeaveStats(byId.get("emp-rasmata")!, seed, "2027-03-01").youngMother).toBe(0);
    // She is the only one in the seed it applies to (Yacouba is under 22 but a man)
    expect(team.filter((e) => employeeLeaveStats(e, seed, TODAY).youngMother > 0).map((e) => e.id)).toEqual(["emp-rasmata"]);
  });

  it("knows who is away", () => {
    const requests = allRequests(seed);
    expect(isOff(requests, "emp-issouf", TODAY)).toBe(true);
    expect(isOff(requests, "emp-salimata", TODAY)).toBe(false);
  });

  it("lists contract ends, trial ends and anniversaries in date order", () => {
    const alerts = hrAlerts(team, TODAY);
    // Rasmata's trial now ends Oct 31, the legal maximum for staff with one renewal (art. 49);
    // it was Nov 30 before the trial rules, so her alert moved to the front.
    expect(alerts.map((a) => `${a.employeeId}:${a.kind}`)).toEqual([
      "emp-rasmata:trial-end",
      "emp-ousmane:anniversary",
      "emp-yacouba:contract-end",
    ]);
    expect(alerts[0].label).toBe("Trial ends · without a written decision, they become permanent");
    // Once the trial is over, no alert
    expect(hrAlerts(team, "2026-11-01").some((a) => a.kind === "trial-end")).toBe(false);
    // Ousmane's CDD ends Dec 31: 61 days out, just past the default window
    expect(hrAlerts(team, TODAY, 61).at(-1)?.id).toBe("emp-ousmane-end");
  });
});

describe("seeded fixed-term employee", () => {
  it("has 2 of 3 contracts, 1 of 2 renewals, an exempt first contract and a visa", () => {
    const ousmane = createSeed().team.find((e) => e.id === "emp-ousmane")!;
    expect(fixedTermCount(ousmane.fixedTerms)).toEqual({ contracts: 2, renewals: 1, overLimit: false });
    expect(ousmane.fixedTerms!.filter((x) => x.exemption).map((x) => x.exemption)).toEqual(["activity-peak"]);
    expect(ousmane.fixedTerms!.every((x) => x.signedOn && x.documentName)).toBe(true);
    // The contract end payroll and alerts use is the renewal's last day
    expect(ousmane.contractEnd).toBe(ousmane.fixedTerms!.at(-1)!.to);
    expect(ousmane).toMatchObject({ nonNational: true, workVisaOn: "2025-11-10" });
    expect(ousmane.workVisaOn! <= ousmane.startDate).toBe(true);
  });
});

const base: Employee = {
  id: "e1",
  name: "Aminata Ouédraogo",
  initials: "AO",
  email: "a@x.bf",
  phone: "",
  jobTitle: "Accountant",
  department: "Finance",
  manager: "",
  location: "Ouagadougou",
  startDate: "2025-03-10",
  contract: "CDI",
  monthlySalary: 300_000,
  cnssNumber: "",
  dependents: 0,
  carryoverDays: 0,
};

describe("initialsOf", () => {
  it("takes the first letters of the first two words", () => {
    expect(initialsOf("aminata ouédraogo kaboré")).toBe("AO");
    expect(initialsOf("  Issouf  ")).toBe("I");
    expect(initialsOf("")).toBe("?");
  });
});

describe("isCurrent", () => {
  it("keeps people until the end of their last day", () => {
    const leaving = { ...base, departure: { date: "2026-11-15", reason: "Resignation" as const, recordedAt: "" } };
    expect(isCurrent(base, "2026-11-01")).toBe(true);
    expect(isCurrent(leaving, "2026-11-15")).toBe(true);
    expect(isCurrent(leaving, "2026-11-16")).toBe(false);
  });
});

describe("employedIn", () => {
  it("covers the months from the start to the last day, inclusive", () => {
    const leaving = { ...base, departure: { date: "2026-11-15", reason: "Resignation" as const, recordedAt: "" } };
    expect(employedIn(leaving, "2025-02")).toBe(false);
    expect(employedIn(leaving, "2025-03")).toBe(true);
    expect(employedIn(leaving, "2026-11")).toBe(true);
    expect(employedIn(leaving, "2026-12")).toBe(false);
  });
  it("uses the contract end for fixed-term staff with no departure recorded", () => {
    const cdd = { ...base, contract: "CDD" as const, contractEnd: "2026-06-30" };
    expect(employedIn(cdd, "2026-06")).toBe(true);
    expect(employedIn(cdd, "2026-07")).toBe(false);
  });
  it("stops at the earlier of the departure and the contract end", () => {
    const late = { ...base, contract: "CDD" as const, contractEnd: "2026-06-30", departure: { date: "2026-07-15", reason: "Other" as const, recordedAt: "" } };
    expect(employedIn(late, "2026-07")).toBe(false);
    const early = { ...late, departure: { ...late.departure, date: "2026-04-10" } };
    expect(employedIn(early, "2026-04")).toBe(true);
    expect(employedIn(early, "2026-05")).toBe(false);
  });
});

describe("hrAlerts", () => {
  it("lists an upcoming departure instead of the contract end", () => {
    const e = {
      ...base,
      contract: "CDD" as const,
      contractEnd: "2026-11-30",
      departure: { date: "2026-11-20", reason: "Resignation" as const, recordedAt: "" },
    };
    const alerts = hrAlerts([e], "2026-11-01");
    expect(alerts.map((a) => a.kind)).toEqual(["departure"]);
    expect(alerts[0].label).toBe("Last day · resignation");
  });

  it("works out the part of a month someone was employed", () => {
    const e = (startDate: string, end?: string) => ({ startDate, contractEnd: end });
    expect(monthShare(e("2020-01-01"), "2026-11")).toBe(1);
    expect(monthShare(e("2026-11-25"), "2026-11")).toBeCloseTo(6 / 30);
    expect(monthShare(e("2020-01-01", "2026-11-03"), "2026-11")).toBeCloseTo(3 / 30);
    expect(monthShare(e("2026-02-15", "2026-02-20"), "2026-02")).toBeCloseTo(6 / 28);
    expect(monthShare(e("2026-12-01"), "2026-11")).toBe(0);
    // A departure before the contract end wins
    expect(monthShare({ startDate: "2020-01-01", contractEnd: "2026-11-30", departure: { date: "2026-11-10", reason: "Resignation", recordedAt: "" } }, "2026-11")).toBeCloseTo(10 / 30);
  });

  it("freezes closed months that have no payslips, and leaves frozen ones alone", () => {
    const seed = createSeed();
    const frozen = freezeRuns({ "2026-10": { month: "2026-10", status: "paid", validatedAt: "" } }, seed.team);
    const before = frozen["2026-10"].lines![ME].gross;
    expect(before).toBeGreaterThan(0);
    const raised = seed.team.map((x) => (x.id === ME ? { ...x, monthlySalary: x.monthlySalary * 2 } : x));
    expect(freezeRuns(frozen, raised)["2026-10"].lines![ME].gross).toBe(before);
    // The demo's closed months come frozen
    expect(Object.values(seed.payrollRuns).every((r) => r.lines && Object.keys(r.lines).length > 0)).toBe(true);
  });

  it("breaks the team down by department, in a stable order", () => {
    const seed = createSeed();
    const slices = departmentBreakdown(seed.team);
    expect(slices.map((d) => d.name)).toEqual(["Design", "Engineering", "Finance", "Management", "Operations", "Product", "Sales"]);
    expect(slices.find((d) => d.name === "Engineering")).toMatchObject({ count: 2, slot: 2 });
    expect(slices.reduce((n, d) => n + d.count, 0)).toBe(seed.team.length);
    expect(slices.reduce((n, d) => n + d.share, 0)).toBeCloseTo(1);
    expect(slices.every((d) => d.payroll > 0)).toBe(true);
  });

  it("groups the smallest departments as Other when there are more than eight", () => {
    const base = createSeed().team[0];
    const team = Array.from({ length: 10 }, (_, i) => ({ ...base, department: `Dept ${String.fromCharCode(65 + i)}` }));
    team.push({ ...base, department: "Dept J" }, { ...base, department: "Dept J" });
    const slices = departmentBreakdown(team);
    expect(slices).toHaveLength(8);
    expect(slices.at(-1)).toMatchObject({ name: "Other (3 departments)", count: 3, slot: null });
    // The largest department is kept even though it sorts last
    expect(slices.some((d) => d.name === "Dept J" && d.count === 3)).toBe(true);
    expect(slices.slice(0, 7).map((d) => d.slot)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(departmentBreakdown([])).toEqual([]);
  });
});

describe("trialStatus", () => {
  const trial = { trialEnd: "2026-10-31" };
  const left = (date: string) => ({ ...trial, departure: { date, reason: "Resignation" as const, recordedAt: "" } });
  it("runs up to the last day, then reads as ended while they keep working", () => {
    expect(trialStatus({}, "2026-10-01")).toBeNull();
    expect(trialStatus(trial, "2026-10-31")).toBe("running");
    expect(trialStatus(trial, "2026-11-01")).toBe("ended");
    expect(trialStatus(left("2026-12-15"), "2026-11-01")).toBe("ended");
  });
  it("is gone when they left on or before its last day", () => {
    expect(trialStatus(left("2026-10-31"), "2026-11-01")).toBeNull();
    expect(trialStatus(left("2026-10-15"), "2026-11-01")).toBeNull();
    // Even while the trial would still be running
    expect(trialStatus(left("2026-10-15"), "2026-10-26")).toBeNull();
  });
});

describe("fixed-term and visa alerts", () => {
  const cdd = { ...base, contract: "CDD" as const, contractEnd: "2026-11-30" };

  it("asks to renew in writing or end a CDD inside the window", () => {
    const alerts = hrAlerts([cdd], "2026-11-01");
    expect(alerts).toMatchObject([{ id: "e1-end", kind: "contract-end", date: "2026-11-30", label: "Contract ends · renew in writing or end it (art. 59, 62)" }]);
    // Other contracts keep the plain label
    expect(hrAlerts([{ ...cdd, contract: "Intern" }], "2026-11-01")[0].label).toBe("Intern ends");
    expect(hrAlerts([cdd], "2026-09-01").some((a) => a.kind === "contract-end")).toBe(false);
  });

  it("flags a CDD that ended while they kept working, without changing it", () => {
    const alerts = hrAlerts([cdd], "2026-12-05");
    expect(alerts).toMatchObject([{ id: "e1-ended", kind: "contract-ended", date: "2026-11-30", label: "Contract ended Nov 30 · still working means permanent (art. 59)" }]);
    expect(fixedTermOverrun(cdd, "2026-12-05")).toBe(true);
    expect(fixedTermOverrun(cdd, "2026-11-30")).toBe(false);
    // Left on or before the end: nothing to flag
    const left = { ...cdd, departure: { date: "2026-11-30", reason: "End of contract" as const, recordedAt: "" } };
    expect(fixedTermOverrun(left, "2026-12-05")).toBe(false);
    expect(hrAlerts([left], "2026-12-05")).toEqual([]);
    // A departure recorded after the end doesn't cover the days in between
    expect(fixedTermOverrun({ ...left, departure: { ...left.departure, date: "2026-12-15" } }, "2026-12-05")).toBe(true);
    // Not a CDD, or no end: no alert
    expect(fixedTermOverrun({ ...cdd, contract: "Intern" }, "2026-12-05")).toBe(false);
    expect(fixedTermOverrun({ ...cdd, contractEnd: undefined }, "2026-12-05")).toBe(false);
  });

  it("reminds HR to renew a non-national CDI's visa every two years (art. 73)", () => {
    const visa = { ...base, nonNational: true, workVisaOn: "2025-01-15" };
    // Due Jan 15, 2027: inside the 60 days from Dec 1, and still listed once it's overdue
    expect(hrAlerts([visa], "2026-12-01")).toMatchObject([{ id: "e1-visa", kind: "visa-renewal", date: "2027-01-15", label: "Work visa renewal due (art. 73)" }]);
    expect(hrAlerts([visa], "2027-02-01").filter((a) => a.kind === "visa-renewal")).toHaveLength(1);
    expect(hrAlerts([visa], "2026-11-01")).toEqual([]);
    // Nationals, CDDs and a visa not on file: nothing
    expect(hrAlerts([{ ...visa, nonNational: false }], "2026-12-01")).toEqual([]);
    expect(hrAlerts([{ ...visa, contract: "CDD", contractEnd: "2027-12-31" }], "2026-12-01")).toEqual([]);
    expect(hrAlerts([{ ...visa, workVisaOn: undefined }], "2026-12-01")).toEqual([]);
  });

  it("keeps the contract-ended and visa alerts when a departure is coming up", () => {
    const leaving = { date: "2026-12-15", reason: "Resignation" as const, recordedAt: "" };
    // Leaving after the end: they still worked past it
    expect(hrAlerts([{ ...cdd, departure: leaving }], "2026-12-05").map((a) => a.kind)).toEqual(["contract-ended", "departure"]);
    const visa = { ...base, nonNational: true, workVisaOn: "2025-01-15", departure: { ...leaving, date: "2027-01-20" } };
    expect(hrAlerts([visa], "2026-12-01").map((a) => a.kind)).toEqual(["visa-renewal", "departure"]);
    // The departure still stands in for an upcoming contract end
    expect(hrAlerts([{ ...cdd, departure: { ...leaving, date: "2026-11-20" } }], "2026-11-01").map((a) => a.kind)).toEqual(["departure"]);
  });
});

describe("hrAlerts: breastfeeding breaks (art. 172)", () => {
  const mother = { ...base, sex: "female" as const };
  const leave = (to: string): TeamRequest => ({
    id: "m1",
    employeeId: mother.id,
    status: "approved",
    type: "Maternity",
    duration: "98 days",
    days: 98,
    from: "2025-05-26",
    to,
    allDay: true,
    notes: "",
    submittedAt: "2025-04-01T09:00:00.000Z",
  });

  it("warns when the 15 months end within the window", () => {
    // Back on Sep 1, 2025: the breaks end on Nov 30, 2026
    const alerts = hrAlerts([mother], "2026-11-01", 60, [leave("2025-08-31")]);
    expect(alerts).toEqual([{ id: "e1-breastfeeding", employeeId: "e1", date: "2026-11-30", kind: "breastfeeding-end", label: "Breastfeeding breaks end" }]);
    // Too far ahead, already over, or someone else's leave: nothing
    expect(hrAlerts([mother], "2026-09-01", 60, [leave("2025-08-31")])).toEqual([]);
    expect(hrAlerts([mother], "2026-12-01", 60, [leave("2025-08-31")])).toEqual([]);
    expect(hrAlerts([mother], "2026-11-01", 60, [{ ...leave("2025-08-31"), employeeId: "other" }])).toEqual([]);
    // Without requests, as before
    expect(hrAlerts([mother], "2026-11-01")).toEqual([]);
  });
});
