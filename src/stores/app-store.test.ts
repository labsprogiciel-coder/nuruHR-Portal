import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dependentChildCount } from "@/lib/labour-code";
import { leaveAllowanceMinimum } from "@/lib/leave-allowance";
import { registerEntries } from "@/lib/pay-register";
import { computePayslip } from "@/lib/payroll";
import { createSeed, STATE_VERSION } from "@/lib/seed";
import { allRequests, employeeLeaveStats, employees, ME } from "@/lib/team";
import type { AppState } from "@/lib/types";
import { migrateSaved, redo, undo, useAppStore } from "./app-store";

const ev = () => useAppStore.getState().events.find((e) => e.id === "ev-2")!;

// "Today" is fixed so the date checks (nothing in the future) and the v16 migration, which reads the
// date, give the same results whenever the tests run. Only Date is faked; timers run as usual.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 3, 10, 0, 0));
});
afterAll(() => {
  vi.useRealTimers();
});

describe("undo / redo", () => {
  it("steps back and forward through data changes", () => {
    const before = ev().start;
    useAppStore.getState().moveEvent("ev-2", { date: "2026-11-09", start: 780, end: 840 });
    expect(ev().start).toBe(780);

    expect(undo()).toBe("Calendar");
    expect(ev().start).toBe(before);
    expect(ev().date).toBe("2026-11-08");

    expect(redo()).toBe("Calendar");
    expect(ev().start).toBe(780);
  });

  it("restores a deleted event and labels leave changes", () => {
    useAppStore.getState().deleteEvent("ev-5");
    expect(useAppStore.getState().events.some((e) => e.id === "ev-5")).toBe(false);
    undo();
    expect(useAppStore.getState().events.some((e) => e.id === "ev-5")).toBe(true);

    useAppStore.getState().setRequestStatus("rq-6", "approved");
    expect(undo()).toBe("Leave request");
    expect(useAppStore.getState().requests.find((r) => r.id === "rq-6")!.status).toBe("pending");
  });

  it("does not record notifications", () => {
    while (undo()) {
      /* drain history */
    }
    useAppStore.getState().notify({ title: "t", body: "b" });
    expect(undo()).toBeNull();
  });
});

describe("equipment", () => {
  const asset = (id: string) => useAppStore.getState().assets.find((a) => a.id === id)!;

  it("assigns stock to someone and returns it, with undo", () => {
    expect(asset("as-8").status).toBe("in-stock");
    useAppStore.getState().assignAsset("as-8", "emp-me");
    expect(asset("as-8")).toMatchObject({ employeeId: "emp-me", status: "in-use" });
    expect(asset("as-8").assignedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Assigning to the signed-in user tells them
    expect(useAppStore.getState().notifications[0].title).toBe("New equipment assigned");

    useAppStore.getState().assignAsset("as-8", null);
    expect(asset("as-8")).toMatchObject({ employeeId: null, status: "in-stock", assignedOn: undefined });
    expect(undo()).toBe("Equipment");
    expect(asset("as-8").employeeId).toBe("emp-me");
  });

  it("leaves equipment with someone leaving until their last day has come", () => {
    useAppStore.setState(createSeed());
    const held = () => useAppStore.getState().assets.filter((a) => a.employeeId === "emp-ousmane").map((a) => a.id);
    expect(held()).toEqual(["as-5", "as-6"]);
    // Today is Dec 3: a last day after it keeps the equipment with them, even if asked to return it
    useAppStore.getState().recordDeparture("emp-ousmane", { date: "2026-12-04", reason: "Resignation" }, true);
    expect(held()).toEqual(["as-5", "as-6"]);
    expect(asset("as-5")).toMatchObject({ status: "in-use", assignedOn: "2025-11-17" });
    // Recorded again with today as the last day: back in stock
    useAppStore.getState().recordDeparture("emp-ousmane", { date: "2026-12-03", reason: "Resignation" }, true);
    expect(held()).toEqual([]);
    expect(asset("as-5")).toMatchObject({ status: "in-stock", employeeId: null });
  });

  it("tracks a reported problem through repair and back to stock", () => {
    useAppStore.getState().reportAssetIssue("as-2", "Screen flickers");
    expect(asset("as-2").issue?.note).toBe("Screen flickers");

    useAppStore.getState().sendAssetToRepair("as-2");
    expect(asset("as-2")).toMatchObject({ status: "in-repair", employeeId: null });

    useAppStore.getState().resolveAssetIssue("as-2");
    expect(asset("as-2")).toMatchObject({ status: "in-stock", condition: "Good", issue: undefined });
  });
});

describe("guards", () => {
  const state = () => useAppStore.getState();

  it("refuses leave that overlaps an existing request", () => {
    const first = state().submitRequest({ type: "Annual leave", from: "2027-03-01", to: "2027-03-05", allDay: true, start: 0, end: 0, notes: "" });
    expect(first).not.toBeNull();
    const count = state().requests.length;
    expect(state().submitRequest({ type: "Annual leave", from: "2027-03-05", to: "2027-03-08", allDay: true, start: 0, end: 0, notes: "" })).toBeNull();
    expect(state().requests.length).toBe(count);
    // Editing the same request is fine
    expect(state().submitRequest({ type: "Annual leave", from: "2027-03-02", to: "2027-03-05", allDay: true, start: 0, end: 0, notes: "" }, first!.id)).not.toBeNull();
  });

  it("validates payroll months in order and keeps repaid advances", () => {
    // September and October are closed in the demo, so November is next
    state().validatePayroll("2026-12", {});
    expect(state().payrollRuns["2026-12"]).toBeUndefined();
    const adv = state().advances.find((a) => a.employeeId === "emp-rasmata")!;
    const slip = { ...state().payrollRuns["2026-10"].lines!["emp-rasmata"], advance: adv.installment };
    state().validatePayroll("2026-11", { "emp-rasmata": slip });
    expect(state().payrollRuns["2026-11"].status).toBe("validated");
    // A repayment was withheld, so the advance stays
    state().removeAdvance(adv.id);
    expect(state().advances.some((a) => a.id === adv.id)).toBe(true);
    // Only the latest month reopens
    state().reopenPayroll("2026-10");
    expect(state().payrollRuns["2026-10"]).toBeDefined();
    state().reopenPayroll("2026-11");
    expect(state().payrollRuns["2026-11"]).toBeUndefined();
    state().removeAdvance(adv.id);
    expect(state().advances.some((a) => a.id === adv.id)).toBe(false);
  });

  it("keeps the reason with a declined request and drops it when the decision changes", () => {
    const pending = state().teamRequests.find((r) => r.status === "pending")!;
    state().reviewRequest(pending.id, "declined", "  Two people are already away  ");
    const declined = state().teamRequests.find((r) => r.id === pending.id)!;
    expect(declined.status).toBe("declined");
    expect(declined.declineReason).toBe("Two people are already away");
    state().reviewRequest(pending.id, "approved");
    expect(state().teamRequests.find((r) => r.id === pending.id)!.declineReason).toBeUndefined();
    // The signed-in user's own request: the reason reaches their notification
    state().reviewRequest("rq-6", "declined", "Project deadline");
    expect(state().requests.find((r) => r.id === "rq-6")!.declineReason).toBe("Project deadline");
    expect(state().notifications[0].body).toContain("Reason: Project deadline");
  });

  it("lets HR record approved leave for someone, without double-booking them", () => {
    const before = state().teamRequests.length;
    expect(state().recordLeave("emp-boukary", { type: "Annual leave", from: "2027-05-03", to: "2027-05-07", notes: "" })).toBe(true);
    const added = state().teamRequests[0];
    expect(state().teamRequests.length).toBe(before + 1);
    expect(added).toMatchObject({ employeeId: "emp-boukary", status: "approved", allDay: true, from: "2027-05-03", to: "2027-05-07" });
    expect(added.days).toBeGreaterThan(0);
    // Overlapping dates, a weekend only, and an unknown person are refused
    expect(state().recordLeave("emp-boukary", { type: "Sick", from: "2027-05-07", to: "2027-05-10", notes: "" })).toBe(false);
    expect(state().recordLeave("emp-boukary", { type: "Sick", from: "2027-05-08", to: "2027-05-09", notes: "" })).toBe(false);
    expect(state().recordLeave("nobody", { type: "Sick", from: "2027-06-01", to: "2027-06-01", notes: "" })).toBe(false);
    expect(state().teamRequests.length).toBe(before + 1);
    // The signed-in person's own leave goes to their requests and their calendar
    const events = state().events.length;
    expect(state().recordLeave("emp-me", { type: "Sick", from: "2027-06-01", to: "2027-06-02", notes: "Flu" })).toBe(true);
    expect(state().requests[0]).toMatchObject({ status: "approved", notes: "Flu" });
    expect(state().events.length).toBe(events + 2);
  });
});

describe("signed-in user's birth date", () => {
  it("is one date shared by the HR file and Personal details, and drives the young-mother days", () => {
    useAppStore.setState(createSeed());
    const state = () => useAppStore.getState();
    const me = () => employees(state()).find((e) => e.id === ME)!;
    const today = "2026-06-15";
    state().updateEmployee(ME, { sex: "female" });
    state().addDependent({ employeeId: ME, fullName: "Awa Ouédraogo", relationship: "child", birthDate: "2024-02-01", countsForIuts: true, healthCover: false });
    expect(employeeLeaveStats(me(), state(), today).youngMother).toBe(0);
    // Personal details edits the profile birthday: the HR file and the balance follow
    state().updateProfile({ birthday: "2005-06-01" });
    expect(me().birthDate).toBe("2005-06-01");
    expect(employeeLeaveStats(me(), state(), today).youngMother).toBe(2 * dependentChildCount(state().dependents, ME));
    expect(employeeLeaveStats(me(), state(), today).youngMother).toBeGreaterThan(0);
    // The admin edits the HR file: Personal details follows
    state().updateEmployee(ME, { birthDate: "1994-03-12" });
    expect(state().profile.birthday).toBe("1994-03-12");
    expect(employeeLeaveStats(me(), state(), today).youngMother).toBe(0);
  });
});

describe("family register", () => {
  const state = () => useAppStore.getState();
  const boukary = () => state().team.find((e) => e.id === "emp-boukary")!;
  const rate = () => {
    const slip = computePayslip(boukary());
    return Math.round((slip.familyReduction / slip.iutsBeforeReduction) * 100);
  };

  it("brings a saved bare count in as placeholders without changing payroll", () => {
    const seed = createSeed();
    // A v10 save: numeric counts, no register
    const saved = { ...seed, dependents: undefined, team: seed.team.map((e) => (e.id === "emp-boukary" ? { ...e, dependents: 3 } : e)) };
    const migrated = migrateSaved(saved, 10);
    expect(migrated.team.map((e) => e.dependents)).toEqual(saved.team.map((e) => e.dependents));
    expect(migrated.dependents.filter((d) => d.employeeId === "emp-boukary")).toHaveLength(3);
    expect(migrated.dependents.every((d) => d.status === "approved" && d.countsForIuts && d.fullName.startsWith("Dependant "))).toBe(true);
    // Same payslips, and the closed months keep theirs
    for (const e of migrated.team) expect(computePayslip(e)).toEqual(computePayslip(saved.team.find((x) => x.id === e.id)!));
    expect(migrated.payrollRuns).toEqual(seed.payrollRuns);
    // A save that already has a register keeps it
    expect(migrateSaved(seed, 11).dependents).toBe(seed.dependents);
  });

  it("loads a v11 save without sex or birth dates and keeps every balance", () => {
    const seed = createSeed();
    // A v11 save: the same team with neither field, as saved before the young-mother rule
    const saved = { ...seed, version: 11, team: seed.team.map((e) => {
        const copy = { ...e };
        delete copy.sex;
        delete copy.birthDate;
        return copy;
      }) };
    const migrate = useAppStore.persist.getOptions().migrate!;
    const migrated = migrate(structuredClone(saved), 11) as AppState;
    expect(migrated.version).toBe(STATE_VERSION);
    // v13 (trial rules), v14 (fixed-term histories), v15 (maternity rules) and v16 (pay deadlines,
    // leave allowances, CNSS declarations) came after this test; the v11 → current path must still
    // hold. The seed's CDD already has its history, so v14 adds nothing here, v15 adds nothing to
    // saved data, and the seed's files already carry v16's declarations.
    expect(STATE_VERSION).toBe(16);
    expect(migrated.team.every((e) => e.sex === undefined && e.birthDate === undefined)).toBe(true);
    expect(migrated.team).toEqual(saved.team);
    expect(migrated.dependents).toEqual(saved.dependents);
    // Balances are what they were before the rule: Rasmata's 2 young-mother days don't apply
    const today = "2026-10-31";
    const savedById = new Map(employees(saved).map((e) => [e.id, e]));
    for (const e of employees(migrated)) {
      const stats = employeeLeaveStats(e, migrated, today);
      expect(stats.youngMother).toBe(0);
      expect(stats.available).toBe(employeeLeaveStats(savedById.get(e.id)!, saved, today).available);
    }
    expect(employeeLeaveStats(employees(migrated).find((e) => e.id === "emp-rasmata")!, migrated, today).contract).toBe(10);
    for (const e of migrated.team) expect(computePayslip(e)).toEqual(computePayslip(saved.team.find((x) => x.id === e.id)!));
  });

  it("loads a v12 save without trial categories and changes nothing else", () => {
    const seed = createSeed();
    // A v12 save: the team as saved before categories, renewals and extensions existed
    const saved = { ...seed, version: 12, team: seed.team.map((e) => {
        const copy = { ...e };
        delete copy.category;
        delete copy.trialRenewedOn;
        delete copy.trialExtensionDays;
        return copy;
      }) };
    const migrate = useAppStore.persist.getOptions().migrate!;
    const migrated = migrate(structuredClone(saved), 12) as AppState;
    expect(migrated.version).toBe(STATE_VERSION);
    expect(migrated.team.every((e) => e.category === undefined && e.trialRenewedOn === undefined && e.trialExtensionDays === undefined)).toBe(true);
    expect(migrated.team).toEqual(saved.team);
    expect(migrated.dependents).toEqual(saved.dependents);
    expect(migrated.payrollRuns).toEqual(saved.payrollRuns);
    expect(migrated.teamRequests).toEqual(saved.teamRequests);
  });

  it("loads a v13 save without fixed-term histories: each CDD gets its contract, unsigned", () => {
    const seed = createSeed();
    // A v13 save: no histories, no visas
    const saved = { ...seed, version: 13, team: seed.team.map((e) => {
        const copy = { ...e };
        delete copy.fixedTerms;
        delete copy.nonNational;
        delete copy.workVisaOn;
        return copy;
      }) };
    const migrate = useAppStore.persist.getOptions().migrate!;
    const migrated = migrate(structuredClone(saved), 13) as AppState;
    expect(migrated.version).toBe(STATE_VERSION);
    const ousmane = migrated.team.find((e) => e.id === "emp-ousmane")!;
    expect(ousmane.fixedTerms).toEqual([{ id: "ft-emp-ousmane-1", kind: "contract", from: "2025-11-17", to: "2026-12-31" }]);
    expect(ousmane.contractEnd).toBe("2026-12-31");
    // Nobody else gets a history, and apart from it nothing changes
    expect(migrated.team.filter((e) => e.fixedTerms).map((e) => e.id)).toEqual(["emp-ousmane"]);
    expect(migrated.team.map((e) => ({ ...e, fixedTerms: undefined }))).toEqual(saved.team.map((e) => ({ ...e, fixedTerms: undefined })));
    expect(migrated.team.every((e) => e.nonNational === undefined && e.workVisaOn === undefined)).toBe(true);
    expect(migrated.dependents).toEqual(saved.dependents);
    expect(migrated.payrollRuns).toEqual(saved.payrollRuns);
    expect(migrated.teamRequests).toEqual(saved.teamRequests);
    for (const e of migrated.team) expect(computePayslip(e)).toEqual(computePayslip(saved.team.find((x) => x.id === e.id)!));
    // A save already on v14 is left alone
    expect(migrateSaved(structuredClone(saved), 14).team.some((e) => e.fixedTerms)).toBe(false);
  });

  it("updates the count and the payslip's family reduction on approve, reject and remove", () => {
    const closed = state().payrollRuns["2026-10"];
    expect(boukary().dependents).toBe(2);
    expect(rate()).toBe(10);

    // The newborn Boukary declared
    const newborn = state().dependents.find((d) => d.employeeId === "emp-boukary" && d.status === "declared")!;
    state().reviewDependent(newborn.id, "approved");
    expect(boukary().dependents).toBe(3);
    expect(rate()).toBe(12);
    expect(undo()).toBe("Family");
    expect(boukary().dependents).toBe(2);

    state().reviewDependent(newborn.id, "rejected", "  Birth certificate missing ");
    expect(state().dependents.find((d) => d.id === newborn.id)).toMatchObject({ status: "rejected", rejectReason: "Birth certificate missing" });
    expect(boukary().dependents).toBe(2);

    // HR decides the spouse no longer counts, then removes the child
    const spouse = state().dependents.find((d) => d.employeeId === "emp-boukary" && d.relationship === "spouse")!;
    state().updateDependent(spouse.id, { countsForIuts: false });
    expect(boukary().dependents).toBe(1);
    expect(rate()).toBe(8);
    const child = state().dependents.find((d) => d.employeeId === "emp-boukary" && d.status === "approved" && d.relationship === "child")!;
    state().removeDependent(child.id);
    expect(boukary().dependents).toBe(0);
    expect(rate()).toBe(0);

    // Validated months keep their frozen payslips
    expect(state().payrollRuns["2026-10"]).toBe(closed);
  });

  it("adds as approved for HR and as declared for the employee", () => {
    const before = state().team.find((e) => e.id === "emp-ousmane")!.dependents;
    const input = { employeeId: "emp-ousmane", fullName: "Awa Kaboré", relationship: "child" as const, birthDate: "2020-05-01", countsForIuts: true, healthCover: true };
    state().declareDependent(input);
    expect(state().dependents.at(-1)).toMatchObject({ status: "declared", declaredBy: "employee" });
    expect(state().team.find((e) => e.id === "emp-ousmane")!.dependents).toBe(before);
    state().addDependent({ ...input, fullName: "Issa Kaboré" });
    expect(state().dependents.at(-1)).toMatchObject({ status: "approved", declaredBy: "hr" });
    expect(state().team.find((e) => e.id === "emp-ousmane")!.dependents).toBe(before + 1);
    // Editing the employee file never changes the derived count
    state().updateEmployee("emp-ousmane", { jobTitle: "Senior Sales Representative" });
    expect(state().team.find((e) => e.id === "emp-ousmane")!.dependents).toBe(before + 1);
  });
});

describe("fixed-term contracts", () => {
  const state = () => useAppStore.getState();
  const ousmane = () => state().team.find((e) => e.id === "emp-ousmane")!;

  it("records a renewal and moves the contract end with it", () => {
    useAppStore.setState(createSeed());
    state().addFixedTerm("emp-ousmane", { kind: "renewal", from: "2027-01-01", to: "2027-06-30", signedOn: "2026-12-15" });
    expect(ousmane().fixedTerms).toHaveLength(4);
    expect(ousmane().fixedTerms!.at(-1)).toMatchObject({ kind: "renewal", from: "2027-01-01", to: "2027-06-30" });
    expect(ousmane().contractEnd).toBe("2027-06-30");
    // An end not fixed in advance leaves no contract end
    state().addFixedTerm("emp-ousmane", { kind: "contract", from: "2027-07-01", exemption: "replacement" });
    expect(ousmane().contractEnd).toBeUndefined();
    expect(undo()).toBe("Employees");
    expect(ousmane().contractEnd).toBe("2027-06-30");
    // Only a CDD has a history to add to
    state().addFixedTerm("emp-boukary", { kind: "contract", from: "2027-01-01", to: "2027-06-30" });
    expect(state().team.find((e) => e.id === "emp-boukary")!.fixedTerms).toBeUndefined();
  });

  it("gives a new or converted CDD its first contract, and keeps the end derived", () => {
    useAppStore.setState(createSeed());
    state().updateEmployee("emp-boukary", { contract: "CDD", contractEnd: "2027-06-30" });
    const boukary = () => state().team.find((e) => e.id === "emp-boukary")!;
    expect(boukary().fixedTerms).toEqual([{ id: expect.any(String), kind: "contract", from: "2021-06-14", to: "2027-06-30" }]);
    // The contract end can't drift from the history
    state().updateEmployee("emp-boukary", { contractEnd: "2028-01-01" });
    expect(boukary().contractEnd).toBe("2027-06-30");
    // Moving the start date moves a first contract that began on it
    state().updateEmployee("emp-boukary", { startDate: "2021-07-01" });
    expect(boukary().fixedTerms![0].from).toBe("2021-07-01");
    const id = state().addEmployee({ ...boukary(), name: "Awa Sanou", contract: "CDD", startDate: "2027-01-04", contractEnd: "2027-12-31", fixedTerms: undefined });
    expect(state().team.find((e) => e.id === id)!.fixedTerms).toMatchObject([{ kind: "contract", from: "2027-01-04", to: "2027-12-31" }]);
  });

  it("starts a new contract when someone goes back to a CDD, instead of reusing the old end", () => {
    useAppStore.setState(createSeed());
    const before = ousmane().fixedTerms!;
    state().updateEmployee("emp-ousmane", { contract: "CDI", contractEnd: undefined });
    expect(ousmane().fixedTerms).toEqual(before);
    state().updateEmployee("emp-ousmane", { contract: "CDD", contractEnd: "2099-06-30" });
    expect(ousmane().fixedTerms).toHaveLength(before.length + 1);
    expect(ousmane().fixedTerms!.at(-1)).toMatchObject({ kind: "contract", to: "2099-06-30" });
    expect(ousmane().contractEnd).toBe("2099-06-30");
  });

  it("doesn't add a counted contract past the art. 59 limits when someone goes back to a CDD", () => {
    useAppStore.setState(createSeed());
    const base = ousmane().fixedTerms!;
    const three = [0, 1, 2].map((i) => ({ ...base[0], id: `ft-limit-${i}`, kind: "contract" as const, exemption: undefined, from: `202${i}-01-01`, to: `202${i}-06-30` }));
    useAppStore.setState({ team: state().team.map((e) => (e.id === "emp-ousmane" ? { ...e, contract: "CDI", contractEnd: undefined, fixedTerms: three } : e)) });
    state().updateEmployee("emp-ousmane", { contract: "CDD", contractEnd: "2099-06-30" });
    expect(ousmane().fixedTerms).toEqual(three);
    expect(ousmane().contractEnd).toBe("2022-06-30");
  });

  it("records a signature or document on a saved entry, with undo", () => {
    useAppStore.setState(createSeed());
    const first = ousmane().fixedTerms![0];
    state().updateFixedTerm("emp-ousmane", first.id, { signedOn: "2025-11-10", documentName: "cdd.pdf", exemption: undefined, exemptionNote: undefined });
    expect(ousmane().fixedTerms![0]).toMatchObject({ id: first.id, from: first.from, to: first.to, signedOn: "2025-11-10", documentName: "cdd.pdf" });
    expect(undo()).toBe("Employees");
    expect(ousmane().fixedTerms![0]).toEqual(first);
  });
});

describe("maternity (art. 169–172)", () => {
  const state = () => useAppStore.getState();
  const salimata = () => state().teamRequests.find((r) => r.id === "tr-9")!;

  it("loads a v14 save without due dates and changes nothing", () => {
    const seed = createSeed();
    // A v14 save: maternity requests without any of the new fields
    const saved = {
      ...seed,
      version: 14,
      teamRequests: seed.teamRequests.map((r) => {
        const copy = { ...r };
        delete copy.dueDate;
        return copy;
      }),
    };
    const migrate = useAppStore.persist.getOptions().migrate!;
    const migrated = migrate(structuredClone(saved), 14) as AppState;
    expect(migrated.version).toBe(STATE_VERSION);
    expect(migrated.teamRequests).toEqual(saved.teamRequests);
    expect(migrated.teamRequests.find((r) => r.id === "tr-9")!.dueDate).toBeUndefined();
    expect(migrated.requests).toEqual(saved.requests);
    expect(migrated.team).toEqual(saved.team);
    expect(migrated.dependents).toEqual(saved.dependents);
    expect(migrated.payrollRuns).toEqual(saved.payrollRuns);
  });

  it("seeds Salimata's leave with its due date, inside the start window", () => {
    const tr9 = createSeed().teamRequests.find((r) => r.id === "tr-9")!;
    expect(tr9).toMatchObject({ type: "Maternity", from: "2027-01-11", to: "2027-04-18", dueDate: "2027-02-15" });
  });

  it("records the birth and adjusts the end, with undo", () => {
    useAppStore.setState(createSeed());
    state().reviewRequest("tr-9", "approved");
    // Born late: the leave ends inside the 6 weeks after the birth
    expect(state().updateMaternity("tr-9", { birthDate: "2027-03-20" })).toBe(true);
    expect(salimata()).toMatchObject({ birthDate: "2027-03-20", to: "2027-04-18" });
    expect(state().updateMaternity("tr-9", { to: "2027-04-30" })).toBe(true);
    // 110 calendar days, less the public holidays inside them
    expect(salimata()).toMatchObject({ to: "2027-04-30", days: 107, duration: "107 days", birthDate: "2027-03-20" });
    expect(undo()).toBe("Leave request");
    expect(salimata().to).toBe("2027-04-18");
    // Not for other leave types
    expect(state().updateMaternity("tr-3", { birthDate: "2026-11-20" })).toBe(false);
  });

  it("keeps the serious-illness flag on child care only (art. 184)", () => {
    useAppStore.setState(createSeed());
    const input = { from: "2027-03-01", to: "2027-08-31", notes: "", seriousIllness: true };
    expect(state().recordLeave("emp-mariam", { ...input, type: "Child care" })).toBe(true);
    expect(state().teamRequests[0]).toMatchObject({ type: "Child care", seriousIllness: true, status: "approved" });
    expect(state().recordLeave("emp-issouf", { ...input, type: "Spouse care", to: "2027-05-31" })).toBe(true);
    expect(state().teamRequests[0].seriousIllness).toBeUndefined();
    const own = state().submitRequest({ type: "Child care", from: "2027-06-01", to: "2027-06-30", allDay: true, start: 0, end: 0, notes: "", seriousIllness: false });
    expect(own).not.toBeNull();
    expect(own!.seriousIllness).toBeUndefined();
  });

  it("keeps the maternity fields on maternity leave only", () => {
    useAppStore.setState(createSeed());
    const input = { from: "2027-03-01", to: "2027-06-13", notes: "", dueDate: "2027-04-05", lateStartCertified: true, extensionWeeks: 1 };
    expect(state().recordLeave("emp-mariam", { ...input, type: "Maternity" })).toBe(true);
    expect(state().teamRequests[0]).toMatchObject({ type: "Maternity", dueDate: "2027-04-05", lateStartCertified: true, extensionWeeks: 1 });
    expect(state().recordLeave("emp-issouf", { ...input, type: "Annual leave" })).toBe(true);
    const annual = state().teamRequests[0];
    expect(annual.type).toBe("Annual leave");
    expect(annual.dueDate).toBeUndefined();
    expect(annual.extensionWeeks).toBeUndefined();
  });
});

describe("pay deadlines, leave allowances and CNSS declarations (art. 218, 194, 432)", () => {
  const state = () => useAppStore.getState();

  it("records the day salaries were paid, within the month and up to today, once", () => {
    useAppStore.setState(createSeed());
    expect(state().markPayrollPaid("2026-11", [])).toBe(false); // not validated yet
    state().validatePayroll("2026-11", {});
    expect(state().markPayrollPaid("2026-11", [], "2026-12-04")).toBe(false); // in the future
    expect(state().markPayrollPaid("2026-11", [], "2026-10-31")).toBe(false); // before the month
    expect(state().payrollRuns["2026-11"].status).toBe("validated");
    expect(state().markPayrollPaid("2026-11", [], "2026-12-02")).toBe(true);
    const run = state().payrollRuns["2026-11"];
    expect(run).toMatchObject({ status: "paid" });
    expect(run.paidAt!.slice(0, 10)).toBe("2026-12-02");
    expect(Number.isNaN(Date.parse(run.paidAt!))).toBe(false);
    // Paid is final: not paid again, not reopened
    expect(state().markPayrollPaid("2026-11", [], "2026-12-03")).toBe(false);
    expect(state().payrollRuns["2026-11"].paidAt).toBe(run.paidAt);
    state().reopenPayroll("2026-11");
    expect(state().payrollRuns["2026-11"]).toBe(run);
    // Today by default
    useAppStore.setState(createSeed());
    state().validatePayroll("2026-11", {});
    expect(state().markPayrollPaid("2026-11")).toBe(true);
    expect(state().payrollRuns["2026-11"].paidAt!.slice(0, 10)).toBe("2026-12-03");
  });

  it("records a leave allowance once, for approved annual leave, with undo", () => {
    useAppStore.setState(createSeed());
    const tr15 = () => state().teamRequests.find((r) => r.id === "tr-15")!;
    expect(state().recordLeaveAllowance("tr-15", "2026-12-03", -1)).toBe(false);
    expect(state().recordLeaveAllowance("tr-15", "2026-12-04", 10_000)).toBe(false);
    expect(tr15().allowancePaidOn).toBeUndefined();
    // Below the minimum is allowed (the page warns), zero included
    expect(state().recordLeaveAllowance("tr-15", "2026-12-02", 10_000.4)).toBe(true);
    expect(tr15()).toMatchObject({ allowancePaidOn: "2026-12-02", allowanceAmount: 10_000 });
    // Final once recorded
    expect(state().recordLeaveAllowance("tr-15", "2026-12-03", 99_000)).toBe(false);
    expect(tr15().allowanceAmount).toBe(10_000);
    expect(undo()).toBe("Leave request");
    expect(tr15().allowancePaidOn).toBeUndefined();
    // Not for other leave, pending leave or unknown ids
    expect(state().recordLeaveAllowance("tr-2", "2026-12-02", 0)).toBe(false);
    expect(state().recordLeaveAllowance("tr-3", "2026-12-02", 0)).toBe(false);
    expect(state().recordLeaveAllowance("nope", "2026-12-02", 0)).toBe(false);
    // The signed-in user's own leave
    expect(state().recordLeaveAllowance("rq-8", "2026-12-01", 0)).toBe(true);
    expect(state().requests.find((r) => r.id === "rq-8")).toMatchObject({ allowancePaidOn: "2026-12-01", allowanceAmount: 0 });
  });

  it("never cancels or deletes a leave whose allowance is in the pay register", () => {
    useAppStore.setState(createSeed());
    const inRegister = () =>
      registerEntries(state().payrollRuns, allRequests(state()), state().team).some((e) => e.id === "allowance:rq-8");
    expect(state().recordLeaveAllowance("rq-8", "2026-12-01", 50_000)).toBe(true);
    expect(inRegister()).toBe(true);
    state().setRequestStatus("rq-8", "cancelled");
    expect(state().requests.find((r) => r.id === "rq-8")!.status).toBe("approved");
    state().deleteRequest("rq-8");
    expect(state().requests.some((r) => r.id === "rq-8")).toBe(true);
    expect(inRegister()).toBe(true);
  });

  it("marks a hire and a departure declared to the CNSS, within the dates allowed", () => {
    useAppStore.setState(createSeed());
    const awa = () => state().team.find((e) => e.id === "emp-awa")!;
    expect(awa().cnssDeclarations?.hire).toBeUndefined();
    expect(state().markCnssDeclared("emp-awa", "hire", "2026-12-04")).toBe(false);
    expect(state().markCnssDeclared("emp-awa", "hire", "2026-10-26")).toBe(false);
    expect(state().markCnssDeclared("emp-awa", "departure", "2026-12-01")).toBe(false);
    expect(state().markCnssDeclared("nobody", "hire", "2026-12-01")).toBe(false);
    expect(state().markCnssDeclared("emp-awa", "hire", "2026-12-01")).toBe(true);
    expect(awa().cnssDeclarations).toEqual({ hire: "2026-12-01" });
    expect(undo()).toBe("Employees");
    expect(awa().cnssDeclarations).toEqual({});
    // A departure, declared; cancelling the departure drops its declaration
    state().recordDeparture("emp-yacouba", { date: "2026-11-30", reason: "End of contract" }, false);
    expect(state().markCnssDeclared("emp-yacouba", "departure", "2026-12-02")).toBe(true);
    const hire = state().team.find((e) => e.id === "emp-yacouba")!.cnssDeclarations!.hire;
    expect(state().team.find((e) => e.id === "emp-yacouba")!.cnssDeclarations).toEqual({ hire, departure: "2026-12-02" });
    state().cancelDeparture("emp-yacouba");
    expect(state().team.find((e) => e.id === "emp-yacouba")!.cnssDeclarations).toEqual({ hire });
  });

  it("stores how a CDI ending was notified with the departure, and drops it with the departure", () => {
    useAppStore.setState(createSeed());
    const salimata = () => state().team.find((e) => e.id === "emp-salimata")!;
    const notice = { notifiedOn: "2026-11-30", inWriting: true, reasonStated: false, motive: "x" };
    state().recordDeparture("emp-salimata", { date: "2027-02-28", reason: "Dismissal", notice }, false);
    expect(salimata().departure).toMatchObject({ date: "2027-02-28", reason: "Dismissal" });
    // The category that set the notice is kept with it (art. 76, 90)
    expect(salimata().departure!.notice).toEqual({ ...notice, category: "supervisor" });
    const withNewJob = { ...notice, reasonStated: true, leftEarlyForNewJob: true };
    // Recorded again: the new notice replaces the old one
    state().recordDeparture("emp-salimata", { date: "2026-11-30", reason: "Dismissal", notice: withNewJob }, false);
    expect(salimata().departure!.notice).toEqual({ ...withNewJob, category: "supervisor" });
    expect(state().markCnssDeclared("emp-salimata", "departure", "2026-12-01")).toBe(true);
    expect(salimata().cnssDeclarations?.departure).toBe("2026-12-01");
    state().cancelDeparture("emp-salimata");
    expect(salimata().departure).toBeUndefined();
    expect(salimata().cnssDeclarations?.departure).toBeUndefined();
  });

  it("loads a v15 save: declarations and past leave allowances assumed done, paid months unchanged", () => {
    const seed = createSeed();
    // A v15 save: no declarations, no allowances
    const strip = <R extends object>(r: R) => {
      const copy = { ...r } as R & { allowancePaidOn?: string; allowanceAmount?: number };
      delete copy.allowancePaidOn;
      delete copy.allowanceAmount;
      return copy;
    };
    const saved = {
      ...seed,
      version: 15,
      team: seed.team.map((e) => {
        const copy = { ...e };
        delete copy.cnssDeclarations;
        return e.id === "emp-yacouba" ? { ...copy, departure: { date: "2026-11-30", reason: "End of contract" as const, recordedAt: "" } } : copy;
      }),
      requests: seed.requests.map(strip),
      teamRequests: seed.teamRequests.map(strip),
    };
    const migrated = migrateSaved(structuredClone(saved), 15, "2026-12-03");
    // Everyone declared on their start date, and on their last day when they left
    for (const e of migrated.team) expect(e.cnssDeclarations?.hire).toBe(e.startDate);
    expect(migrated.team.find((e) => e.id === "emp-yacouba")!.cnssDeclarations).toEqual({ hire: "2026-07-01", departure: "2026-11-30" });
    expect(migrated.team.find((e) => e.id === "emp-me")!.cnssDeclarations).toEqual({ hire: "2023-09-01" });
    // Annual leave that started before the migration: paid the day before, at the minimum
    const issouf = migrated.teamRequests.find((r) => r.id === "tr-1")!;
    const issoufFile = migrated.team.find((e) => e.id === "emp-issouf")!;
    expect(issouf).toMatchObject({ allowancePaidOn: "2026-10-25", allowanceAmount: leaveAllowanceMinimum(issoufFile, migrated.payrollRuns, issouf).minimum });
    expect(migrated.requests.find((r) => r.id === "rq-5")).toMatchObject({ allowancePaidOn: "2026-11-08" });
    // Leave to come, and other types, are left alone
    for (const id of ["tr-15", "tr-6"]) expect(migrated.teamRequests.find((r) => r.id === id)!.allowancePaidOn).toBeUndefined();
    expect(migrated.requests.find((r) => r.id === "rq-8")!.allowancePaidOn).toBeUndefined();
    expect(migrated.teamRequests.find((r) => r.id === "tr-2")).toEqual(saved.teamRequests.find((r) => r.id === "tr-2"));
    // Paid months keep their paidAt and payslips
    expect(migrated.payrollRuns).toEqual(saved.payrollRuns);
    expect(migrated.payrollRuns["2026-10"].paidAt).toBe("2026-11-10T09:00:00.000Z");
    // A v16 save is left alone
    const current = migrateSaved(structuredClone({ ...saved, version: 16 }), 16, "2026-12-03");
    expect(current.team.every((e) => e.cnssDeclarations === undefined)).toBe(true);
    expect(current.teamRequests).toEqual(saved.teamRequests);
  });
});
