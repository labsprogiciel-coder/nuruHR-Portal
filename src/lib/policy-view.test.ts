import { describe, expect, it } from "vitest";
import { STATUTORY_PAYROLL } from "./payroll";
import { diffRules, statutoryRules, STATUTORY_RULES, validatePolicy } from "./policies";
import {
  addBracket,
  approverOptions,
  domainStatus,
  draftChanges,
  fromPercent,
  historyEvents,
  parseNumber,
  policyApprovalStatus,
  policyHeadline,
  policyKind,
  preparerNames,
  removeBracket,
  replacedRules,
  setRule,
  toPercent,
  verificationSentence,
  versionChanges,
} from "./policy-view";
import { seedPolicies } from "./seed";
import type { PolicyRules, PolicyVersion } from "./types";

function version(n: number, effectiveFrom: string, edit: (r: PolicyRules) => void = () => {}, extra: Partial<PolicyVersion> = {}): PolicyVersion {
  const rules = statutoryRules();
  edit(rules);
  return { id: `pol-${n}`, version: n, status: "published", effectiveFrom, rules, preparedBy: "Aminata Ouédraogo", preparedAt: `${effectiveFrom}T08:00:00.000Z`, ...extra };
}

describe("domainStatus", () => {
  const verified = statutoryRules();
  verified.verification = { cnss: { verified: true }, iuts: { verified: true }, time: { verified: true } };

  it("is Draft when the open draft changes one of the domain's figures", () => {
    const draft = setRule(verified, "leave.annualDays", 32);
    const changes = diffRules(verified, draft);
    expect(domainStatus("leave", verified, changes)).toBe("draft");
    expect(domainStatus("payroll", verified, changes)).toBe("in-force");
  });

  it("keeps the tax-free allowances apart from the rest of the IUTS", () => {
    const changes = diffRules(verified, setRule(verified, "payroll.iuts.exempt.housing.cap", 60_000));
    expect(domainStatus("allowances", verified, changes)).toBe("draft");
    expect(domainStatus("payroll", verified, changes)).toBe("in-force");
    expect(domainStatus("time", verified, diffRules(verified, setRule(verified, "payroll.time.monthlyHours", 170)))).toBe("draft");
  });

  it("is To verify while a payroll block the domain depends on isn't verified", () => {
    const rules = setRule(verified, "verification.iuts", { verified: false });
    expect(domainStatus("payroll", rules, [])).toBe("to-verify");
    expect(domainStatus("allowances", rules, [])).toBe("to-verify");
    expect(domainStatus("time", rules, [])).toBe("in-force");
    expect(domainStatus("leave", rules, [])).toBe("in-force");
  });

  it("shows company policies as Later and the read-only domains as In force", () => {
    expect(domainStatus("company", STATUTORY_RULES, [])).toBe("later");
    expect(domainStatus("contracts", STATUTORY_RULES, [])).toBe("in-force");
    expect(domainStatus("holidays", STATUTORY_RULES, [])).toBe("in-force");
  });
});

describe("policyHeadline", () => {
  it("names the version in force, the next one and the open draft", () => {
    const seed = seedPolicies();
    expect(policyHeadline(seed, "2026-12-03")).toBe("Version 1 · in force since January 1, 2026 · 1 draft waiting for approval");
    const published = seed.map((v) => (v.version === 2 ? { ...v, status: "published" as const } : v));
    expect(policyHeadline(published, "2026-12-03")).toBe("Version 1 · in force since January 1, 2026 · v2 from January 1, 2027");
    expect(policyHeadline([{ ...seed[1], status: "draft" }], "2026-12-03")).toBe("Statutory rules · no version published yet · 1 draft");
  });
});

describe("draftChanges and versionChanges", () => {
  it("compares the draft with the latest published version", () => {
    const seed = seedPolicies();
    expect(draftChanges(seed).map((c) => c.key)).toEqual(["leave.annualDays", "leave.seniorityExtra"]);
    expect(draftChanges([seed[0]])).toEqual([]);
  });

  it("compares a version with the published one below it, or the statutory rules", () => {
    const v1 = version(1, "2026-01-01", (r) => (r.leave.annualDays = 31));
    const v2 = version(2, "2027-01-01", (r) => {
      r.leave.annualDays = 31;
      r.payroll.cnss.ceiling = 900_000;
    });
    const v3 = version(3, "2027-06-01", () => {}, { status: "discarded" });
    expect(replacedRules([v1, v2, v3], v1)).toBe(STATUTORY_RULES);
    expect(replacedRules([v1, v2, v3], v2)).toBe(v1.rules);
    expect(versionChanges([v1, v2, v3], v1).map((c) => c.key)).toEqual(["leave.annualDays"]);
    expect(versionChanges([v1, v2, v3], v2).map((c) => c.key)).toEqual(["payroll.cnss.ceiling"]);
    // A discarded version isn't what a later one replaces
    expect(replacedRules([v1, v2, v3], { id: "x", version: 4 })).toBe(v2.rules);
  });
});

describe("policyKind", () => {
  it("names the areas a version changes", () => {
    const base = statutoryRules();
    expect(policyKind(base, setRule(base, "leave.annualDays", 32))).toBe("Leave policy");
    expect(policyKind(base, setRule(base, "payroll.cnss.employee", 0.06))).toBe("Payroll policy");
    expect(policyKind(base, setRule(setRule(base, "payroll.cnss.employee", 0.06), "leave.annualDays", 32))).toBe("Leave and payroll policy");
  });
});

describe("historyEvents", () => {
  it("lists what happened, newest first", () => {
    const seed = seedPolicies();
    const events = historyEvents(seed);
    expect(events.map((e) => e.kind)).toEqual(["submitted", "prepared", "published", "submitted", "prepared"]);
    expect(events[0].text).toBe("v2 sent for approval by Aminata Ouédraogo");
    expect(events[2].text).toBe("v1 published, approved by Issouf Sawadogo · in force from January 1, 2026");
  });

  it("keeps a decline after the draft goes back to draft, and shows discarded drafts", () => {
    const declined = version(2, "2027-01-01", () => {}, {
      status: "draft",
      preparedAt: "2026-11-20T10:00:00.000Z",
      declined: { by: "Issouf Sawadogo", note: "Wait for the budget", at: "2026-11-25T10:00:00.000Z" },
    });
    const discarded = version(3, "2027-02-01", () => {}, { status: "discarded", preparedAt: "2026-11-26T10:00:00.000Z" });
    const events = historyEvents([declined, discarded]);
    expect(events[0]).toMatchObject({ kind: "discarded", version: 3 });
    expect(events.find((e) => e.kind === "declined")?.text).toBe("v2 declined by Issouf Sawadogo: Wait for the budget");
  });
});

describe("policyApprovalStatus", () => {
  it("maps versions onto the Approvals filters", () => {
    expect(policyApprovalStatus(version(2, "2027-01-01", () => {}, { status: "pending" }))).toBe("pending");
    expect(policyApprovalStatus(version(2, "2027-01-01", () => {}, { submittedAt: "2026-11-24T14:20:00.000Z" }))).toBe("approved");
    expect(policyApprovalStatus(version(2, "2027-01-01", () => {}, { status: "draft", declined: { by: "A", note: "B", at: "2026-11-25" } }))).toBe("declined");
    // Never sent: a fresh draft, a discarded one, and the migration's v1
    expect(policyApprovalStatus(version(2, "2027-01-01", () => {}, { status: "draft" }))).toBeNull();
    expect(policyApprovalStatus(version(2, "2027-01-01", () => {}, { status: "discarded" }))).toBeNull();
    expect(policyApprovalStatus(version(1, "2026-01-01"))).toBeNull();
  });
});

describe("approverOptions", () => {
  it("leaves out whoever prepared the version, whatever the case or spacing, and duplicates", () => {
    expect(approverOptions(["Aminata  ouédraogo", "Issouf Sawadogo", "Awa Kaboré", "Issouf Sawadogo", " "], "Aminata Ouédraogo")).toEqual([
      "Awa Kaboré",
      "Issouf Sawadogo",
    ]);
  });
});

describe("preparerNames", () => {
  it("adds the current name of the preparer's file, so a rename can't approve", () => {
    const people = [
      { id: "me", name: "Aminata Kaboré" },
      { id: "emp-issouf", name: "Issouf Sawadogo" },
    ];
    const names = preparerNames({ preparedBy: "Aminata Ouédraogo", preparedById: "me" }, people);
    expect(names).toEqual(["Aminata Ouédraogo", "Aminata Kaboré"]);
    expect(approverOptions(people.map((p) => p.name), names)).toEqual(["Issouf Sawadogo"]);
    // A version saved before the id was recorded keeps the name check only
    expect(preparerNames({ preparedBy: "Aminata Ouédraogo" }, people)).toEqual(["Aminata Ouédraogo"]);
  });
});

describe("verificationSentence", () => {
  it("says which payroll blocks are confirmed and which still need checking", () => {
    const r = statutoryRules();
    r.verification = { cnss: { verified: true }, iuts: { verified: false }, time: { verified: false } };
    expect(verificationSentence(r)).toBe(
      "CNSS rates are confirmed; the IUTS scale (with the allowance exemptions) and the overtime premiums still need checking with your accountant.",
    );
    r.verification.iuts = { verified: true };
    expect(verificationSentence(r)).toBe(
      "CNSS rates and the IUTS scale (with the allowance exemptions) are confirmed; the overtime premiums still need checking with your accountant.",
    );
    r.verification.time = { verified: true };
    expect(verificationSentence(r)).toBe("All the payroll rules are confirmed.");
    r.verification.cnss = { verified: false };
    expect(verificationSentence(r)).toMatch(/; CNSS rates still need checking with your accountant\.$/);
    r.verification = { cnss: { verified: false }, iuts: { verified: true }, time: { verified: false } };
    expect(verificationSentence(r)).toBe(
      "The IUTS scale (with the allowance exemptions) is confirmed; CNSS rates and the overtime premiums still need checking with your accountant.",
    );
  });
});

describe("typed figures", () => {
  it("turns rates into percentages and back without float noise", () => {
    expect(toPercent(0.055)).toBe(5.5);
    expect(toPercent(0.0035)).toBe(0.35);
    expect(fromPercent(5.5)).toBe(0.055);
    expect(fromPercent(16)).toBe(0.16);
    expect(fromPercent(toPercent(0.1234))).toBe(0.1234);
  });

  it("reads numbers, with a comma as decimal separator, and refuses the rest", () => {
    expect(parseNumber("32")).toBe(32);
    expect(parseNumber("12,5")).toBe(12.5);
    expect(parseNumber(" 600 000 ")).toBe(600000);
    expect(parseNumber("-1")).toBe(-1);
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("1e3")).toBeNull();
    expect(parseNumber("abc")).toBeNull();
  });
});

describe("setRule", () => {
  it("changes one figure on a copy", () => {
    const base = statutoryRules();
    const next = setRule(base, "payroll.iuts.brackets.1.1", 0.2);
    expect(next.payroll.iuts.brackets[1][1]).toBe(0.2);
    expect(base.payroll.iuts.brackets[1][1]).toBe(STATUTORY_PAYROLL.iuts.brackets[1][1]);
    expect(() => setRule(base, "leave.nothing.here", 1)).toThrow();
  });
});

describe("IUTS bands", () => {
  it("adds a band before the unbounded one, which stays valid", () => {
    const base = statutoryRules();
    const brackets = addBracket(base.payroll.iuts.brackets);
    expect(brackets).toHaveLength(base.payroll.iuts.brackets.length + 1);
    expect(brackets[brackets.length - 1][0]).toBeNull();
    const before = base.payroll.iuts.brackets[base.payroll.iuts.brackets.length - 2][0]!;
    expect(brackets[brackets.length - 2][0]).toBe(before + 50_000);
    expect(validatePolicy(setRule(base, "payroll.iuts.brackets", brackets))).toEqual({});
  });

  it("removes a band, keeps the last one unbounded and never empties the scale", () => {
    const base = statutoryRules();
    const last = base.payroll.iuts.brackets.length - 1;
    const brackets = removeBracket(base.payroll.iuts.brackets, last);
    expect(brackets).toHaveLength(last);
    expect(brackets[brackets.length - 1][0]).toBeNull();
    expect(validatePolicy(setRule(base, "payroll.iuts.brackets", brackets))).toEqual({});
    expect(removeBracket([[null, 0.1]], 0)).toEqual([[null, 0.1]]);
    expect(addBracket([[null, 0.1]])).toEqual([
      [50_000, 0.1],
      [null, 0.1],
    ]);
  });
});
