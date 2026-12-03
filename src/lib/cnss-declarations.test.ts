import { describe, expect, it } from "vitest";
import {
  cnssDeclarationAlerts,
  cnssDeclarationError,
  cnssDeclarations,
  cnssDeclarationStatus,
  departureDeclarationDue,
  hireDeclarationDue,
  withAssumedDeclarations,
} from "./cnss-declarations";
import { createSeed } from "./seed";
import type { Departure } from "./types";

const departure = (date: string): Departure => ({ date, reason: "Resignation", recordedAt: "" });

describe("CNSS declarations (art. 432)", () => {
  it("is due 8 days after the start date, and after the last day once a departure is recorded", () => {
    expect(hireDeclarationDue({ startDate: "2026-11-26" })).toBe("2026-12-04");
    expect(hireDeclarationDue({ startDate: "2028-02-25" })).toBe("2028-03-04");
    expect(departureDeclarationDue({})).toBeNull();
    expect(departureDeclarationDue({ departure: departure("2026-12-31") })).toBe("2027-01-08");
  });

  it("reads pending, due soon, overdue and declared (late or not)", () => {
    expect(cnssDeclarationStatus("2026-12-09", undefined, "2026-12-03")).toEqual({ kind: "pending", due: "2026-12-09", daysLeft: 6 });
    expect(cnssDeclarationStatus("2026-12-05", undefined, "2026-12-03")).toEqual({ kind: "due-soon", due: "2026-12-05", daysLeft: 2 });
    expect(cnssDeclarationStatus("2026-12-01", undefined, "2026-12-03")).toEqual({ kind: "overdue", due: "2026-12-01", daysOverdue: 2 });
    expect(cnssDeclarationStatus("2026-12-04", "2026-12-04", "2026-12-10")).toEqual({ kind: "declared", due: "2026-12-04", declaredOn: "2026-12-04", late: false });
    expect(cnssDeclarationStatus("2026-12-04", "2026-12-05", "2026-12-10")).toMatchObject({ kind: "declared", late: true });
  });

  it("lists undeclared hires and departures due within 2 days or overdue", () => {
    const team = [
      { id: "new", startDate: "2026-11-26" },
      { id: "later", startDate: "2026-12-01" },
      { id: "done", startDate: "2026-11-20", cnssDeclarations: { hire: "2026-11-21" } },
      { id: "leaving", startDate: "2020-01-01", cnssDeclarations: { hire: "2020-01-02" }, departure: departure("2026-11-20") },
    ];
    expect(cnssDeclarationAlerts(team, "2026-12-03").map((a) => `${a.employeeId}:${a.kind}:${a.status.kind}`)).toEqual(["leaving:departure:overdue", "new:hire:due-soon"]);
    expect(cnssDeclarations(team[3], "2026-12-03").hire.kind).toBe("declared");
    expect(cnssDeclarations(team[0], "2026-12-03").departure).toBeNull();
  });

  it("takes a date up to today and no more than 30 days before the event", () => {
    const e = { startDate: "2026-11-26" };
    expect(cnssDeclarationError(e, "hire", "2026-12-03", "2026-12-03")).toBeNull();
    expect(cnssDeclarationError(e, "hire", "2026-10-27", "2026-12-03")).toBeNull();
    expect(cnssDeclarationError(e, "hire", "2026-10-26", "2026-12-03")).toMatch(/30 days/);
    expect(cnssDeclarationError(e, "hire", "2026-12-04", "2026-12-03")).toMatch(/future/);
    expect(cnssDeclarationError(e, "departure", "2026-12-03", "2026-12-03")).toMatch(/No departure/);
    expect(cnssDeclarationError({ ...e, departure: departure("2026-12-31") }, "departure", "2026-12-03", "2026-12-03")).toBeNull();
  });

  it("assumes files saved before v16 declared on the day, and seeds Awa undeclared", () => {
    const seed = createSeed();
    const out = withAssumedDeclarations([{ ...seed.team[1], cnssDeclarations: undefined, departure: departure("2026-06-30") }]);
    expect(out[0].cnssDeclarations).toEqual({ hire: seed.team[1].startDate, departure: "2026-06-30" });
    expect(seed.team.filter((e) => !e.cnssDeclarations?.hire).map((e) => e.id)).toEqual(["emp-awa"]);
    expect(cnssDeclarationAlerts(seed.team, "2026-12-03").map((a) => a.employeeId)).toEqual(["emp-awa"]);
  });
});
