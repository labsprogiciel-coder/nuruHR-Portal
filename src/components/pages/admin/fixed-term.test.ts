import { describe, expect, it } from "vitest";
import type { FixedTermContract } from "@/lib/types";
import {
  contractEndMode,
  contractEndToSave,
  employeeContractProblems,
  fixedTermEditProblems,
  fixedTermPreview,
  fixedTermProblems,
  newFixedTermDraft,
  NO_EXEMPTION,
  PAST_LIMIT,
  SWITCH_PAST_LIMIT,
  toEditDraft,
  toFixedTerm,
  toFixedTermPatch,
  visaProblem,
  type FixedTermDraft,
} from "./fixed-term";

const entry = (kind: FixedTermContract["kind"], from: string, to?: string, extra: Partial<FixedTermContract> = {}): FixedTermContract => ({
  id: `ft-${from}`,
  kind,
  from,
  to,
  signedOn: from,
  ...extra,
});

// One contract and one renewal: 2 of 3 contracts, 1 of 2 renewals
const history = [entry("contract", "2026-01-01", "2026-06-30"), entry("renewal", "2026-07-01", "2026-12-31")];
const draft = (d: Partial<FixedTermDraft> = {}): FixedTermDraft => ({ ...newFixedTermDraft("renewal", history, "2026-01-01"), to: "2027-06-30", ...d });

describe("new fixed-term draft", () => {
  it("starts the day after the latest contract ends", () => {
    expect(newFixedTermDraft("renewal", history, "2026-01-01")).toEqual({
      kind: "renewal",
      from: "2027-01-01",
      to: "",
      openEnded: false,
      signedOn: "",
      documentName: "",
      exemption: NO_EXEMPTION,
      exemptionNote: "",
    });
    // No history: the start date; an open-ended latest: left for HR to pick
    expect(newFixedTermDraft("contract", [], "2026-03-02").from).toBe("2026-03-02");
    expect(newFixedTermDraft("contract", [entry("contract", "2026-01-01")], "2026-01-01").from).toBe("");
  });

  it("records only what was entered", () => {
    expect(toFixedTerm(draft({ signedOn: "2026-12-20", documentName: " avenant.pdf " }))).toEqual({
      kind: "renewal",
      from: "2027-01-01",
      to: "2027-06-30",
      signedOn: "2026-12-20",
      documentName: "avenant.pdf",
      exemption: undefined,
      exemptionNote: undefined,
    });
    // An open end drops the date; a note without an exemption is dropped
    expect(toFixedTerm(draft({ openEnded: true, exemptionNote: "x" }))).toMatchObject({ to: undefined, exemptionNote: undefined });
    expect(toFixedTerm(draft({ exemption: "seasonal", exemptionNote: " Harvest " }))).toMatchObject({ exemption: "seasonal", exemptionNote: "Harvest" });
  });
});

describe("fixedTermPreview", () => {
  it("says which renewal or contract it would be, and when it's the last", () => {
    expect(fixedTermPreview(draft(), history)).toEqual({ tone: "info", text: "Renewal 2 of 2 · the last one" });
    expect(fixedTermPreview(draft({ kind: "contract" }), history)).toEqual({ tone: "info", text: "Contract 3 of 3 · the last one" });
    expect(fixedTermPreview(draft({ kind: "contract" }), history.slice(0, 1))).toEqual({ tone: "info", text: "Contract 2 of 3" });
    expect(fixedTermPreview(draft(), history.slice(0, 1))).toEqual({ tone: "info", text: "Renewal 1 of 2" });
  });

  it("blocks an entry past the limit unless it's exempt", () => {
    const full = [...history, entry("renewal", "2027-01-01", "2027-06-30")];
    const next = draft({ from: "2027-07-01", to: "2027-12-31" });
    expect(fixedTermPreview(next, full)).toEqual({ tone: "error", text: PAST_LIMIT });
    expect(fixedTermProblems(next, full).limit).toBe(PAST_LIMIT);
    expect(fixedTermProblems({ ...next, kind: "contract" }, full).limit).toBe(PAST_LIMIT);
    const exempt = { ...next, exemption: "replacement" as const };
    expect(fixedTermPreview(exempt, full)).toEqual({ tone: "info", text: "Exempt (art. 60) · not counted toward the limits" });
    expect(fixedTermProblems(exempt, full).limit).toBeNull();
    // Exempt entries already on file leave room
    const withExempt = [entry("contract", "2025-06-01", "2025-12-31", { exemption: "seasonal" }), ...history];
    expect(fixedTermPreview(draft(), withExempt).text).toBe("Renewal 2 of 2 · the last one");
  });
});

describe("fixedTermProblems", () => {
  it("accepts a valid renewal, signed or not", () => {
    expect(fixedTermProblems(draft(), history)).toEqual({ from: null, to: null, signedOn: null, limit: null });
    // Unsigned only warns (art. 62)
    expect(fixedTermProblems(draft({ signedOn: "" }), history).signedOn).toBeNull();
  });

  it("checks the dates and the 2-year limit (art. 61)", () => {
    expect(fixedTermProblems(draft({ from: "" }), history).from).toBe("Pick the first day.");
    expect(fixedTermProblems(draft({ from: "2026-12-31" }), history).from).toBe("Start after December 31, 2026, when the previous contract ends.");
    expect(fixedTermProblems(draft({ to: "" }), history).to).toBe("Pick the last day, or tick “End not fixed in advance”.");
    expect(fixedTermProblems(draft({ to: "2026-12-31" }), history).to).toBe("The end can't be before the start.");
    expect(fixedTermProblems(draft({ to: "2028-12-31" }), history).to).toBeNull();
    expect(fixedTermProblems(draft({ to: "2029-01-01" }), history).to).toBe("At most 2 years (art. 61)");
    // An end not fixed in advance needs no date and has no limit
    expect(fixedTermProblems(draft({ to: "", openEnded: true }), history).to).toBeNull();
    expect(fixedTermProblems(draft({ signedOn: "2027-07-01" }), history).signedOn).toBe("It must be signed by its last day.");
  });

  it("starts after an open-ended contract's start", () => {
    const open = [entry("contract", "2026-01-01")];
    expect(fixedTermProblems(draft({ kind: "contract", from: "2026-01-01" }), open).from).toBe("Start after January 1, 2026, when the previous contract starts.");
    expect(fixedTermProblems(draft({ kind: "contract", from: "2026-01-02" }), open).from).toBeNull();
  });
});

describe("visaProblem (art. 63-65)", () => {
  const d = { contract: "CDD", nonNational: true, workVisaOn: "2026-01-05", startDate: "2026-01-05" };
  it("needs a non-national's CDD visa by the start date", () => {
    expect(visaProblem(d)).toBeNull();
    expect(visaProblem({ ...d, workVisaOn: "2026-01-06" })).toBe("The visa must be obtained before work starts (art. 63-65)");
    expect(visaProblem({ ...d, workVisaOn: "2026-01-06", nonNational: false })).toBeNull();
    expect(visaProblem({ ...d, workVisaOn: "2026-01-06", contract: "CDI" })).toBeNull();
    expect(visaProblem({ ...d, workVisaOn: "" })).toBeNull();
  });
});

describe("editing a saved entry", () => {
  const unsigned = { ...history[0], signedOn: undefined };
  const list = [unsigned, history[1]];

  it("records the signature and document, and checks the date", () => {
    const d = { ...toEditDraft(unsigned), signedOn: "2025-12-20", documentName: " cdd.pdf " };
    expect(toFixedTermPatch(d)).toEqual({ signedOn: "2025-12-20", documentName: "cdd.pdf", exemption: undefined, exemptionNote: undefined });
    expect(fixedTermEditProblems(d, unsigned, list)).toEqual({ signedOn: null, limit: null });
    expect(fixedTermEditProblems({ ...d, signedOn: "2026-07-01" }, unsigned, list).signedOn).toBe("It must be signed by its last day.");
  });

  it("won't take off an exemption when that passes the limits", () => {
    const exempt = entry("renewal", "2027-01-01", "2027-06-30", { exemption: "replacement" });
    const three = [...history, entry("renewal", "2026-12-31", "2026-12-31"), exempt];
    // Taking off the exemption makes 3 renewals
    expect(fixedTermEditProblems({ ...toEditDraft(exempt), exemption: NO_EXEMPTION }, exempt, three).limit).toBe(PAST_LIMIT);
    expect(fixedTermEditProblems(toEditDraft(exempt), exempt, three).limit).toBeNull();
  });
});

describe("employee dialog contract checks", () => {
  const today = "2026-12-02";
  const cdd = { contract: "CDD" as const, startDate: "2026-01-01", fixedTerms: history };

  it("keeps a first CDD to two years (art. 61)", () => {
    const d = { contract: "CDD", startDate: "2026-01-01", contractEnd: "2029-06-30" };
    expect(employeeContractProblems(d, undefined, today).contractEnd).toBe("At most 2 years (art. 61)");
    expect(employeeContractProblems({ ...d, contractEnd: "2027-12-31" }, undefined, today).contractEnd).toBeNull();
    expect(employeeContractProblems({ ...d, contractEnd: "2028-01-01" }, undefined, today).contractEnd).toBe("At most 2 years (art. 61)");
    // Other fixed-term types only need an end after the start
    expect(employeeContractProblems({ ...d, contract: "Intern" }, undefined, today).contractEnd).toBeNull();
    expect(employeeContractProblems({ ...d, contractEnd: "2025-12-31" }, undefined, today).contractEnd).toBe("The end date must be after the start date.");
  });

  it("leaves a CDD's end to its history, but won't move the start past its first contract", () => {
    expect(contractEndMode("CDD", cdd, today)).toEqual({ mode: "managed" });
    const d = { contract: "CDD", startDate: "2026-01-01", contractEnd: "" };
    expect(employeeContractProblems(d, cdd, today)).toEqual({ startDate: null, contractEnd: null });
    expect(employeeContractProblems({ ...d, startDate: "2026-06-30" }, cdd, today).startDate).toBeNull();
    expect(employeeContractProblems({ ...d, startDate: "2026-08-01" }, cdd, today).startDate).toBe("The start date must be before the first contract ends.");
  });

  it("asks for a new end when someone goes back to a CDD", () => {
    const cdi = { ...cdd, contract: "CDI" as const };
    // The history runs to 31 December, so the new contract starts the day after
    expect(contractEndMode("CDD", cdi, today)).toEqual({ mode: "switch", from: "2027-01-01" });
    expect(contractEndMode("CDD", cdi, "2027-02-01")).toEqual({ mode: "switch", from: "2027-02-01" });
    const d = { contract: "CDD", startDate: "2026-01-01", contractEnd: "" };
    expect(employeeContractProblems(d, cdi, today).contractEnd).toBe("A fixed-term contract needs an end date.");
    expect(employeeContractProblems({ ...d, contractEnd: "2026-12-31" }, cdi, today).contractEnd).toMatch(/^The new contract starts/);
    expect(employeeContractProblems({ ...d, contractEnd: "2028-12-31" }, cdi, today).contractEnd).toBeNull();
    expect(employeeContractProblems({ ...d, contractEnd: "2029-01-01" }, cdi, today).contractEnd).toBe("At most 2 years (art. 61)");
  });

  it("won't add a counted contract past the limits when someone goes back to a CDD (art. 59-60)", () => {
    const three = { ...cdd, contract: "CDI" as const, fixedTerms: [...history, entry("contract", "2027-01-01", "2027-06-30")] };
    const d = { contract: "CDD", startDate: "2026-01-01", contractEnd: "2027-12-31" };
    expect(employeeContractProblems(d, three, today).contractEnd).toBe(SWITCH_PAST_LIMIT);
    // Left empty, it's recorded with its exemption from the Contract tab
    expect(employeeContractProblems({ ...d, contractEnd: "" }, three, today).contractEnd).toBeNull();
    // An exempt contract isn't counted
    const exempt = { ...three, fixedTerms: [...history, entry("contract", "2027-01-01", "2027-06-30", { exemption: "replacement" })] };
    expect(employeeContractProblems(d, exempt, today).contractEnd).toBeNull();
  });

  it("keeps the first contract to two years when the start date moves earlier (art. 61)", () => {
    const long = { ...cdd, fixedTerms: [entry("contract", "2026-01-01", "2027-12-31")] };
    const d = { contract: "CDD", startDate: "2026-01-01", contractEnd: "" };
    expect(employeeContractProblems({ ...d, startDate: "2025-12-31" }, long, today).startDate).toBe("At most 2 years (art. 61)");
    expect(employeeContractProblems({ ...d, startDate: "2026-01-01" }, long, today).startDate).toBeNull();
    expect(employeeContractProblems({ ...d, startDate: "2026-02-01" }, long, today).startDate).toBeNull();
  });

  it("saves the history's end for a CDD the Contract tab manages", () => {
    const saved = { ...cdd, contractEnd: "2026-12-31" };
    expect(contractEndToSave({ contract: "CDD", contractEnd: "2027-03-31" }, saved, today)).toBe("2026-12-31");
    expect(contractEndToSave({ contract: "CDD", contractEnd: "2027-03-31" }, undefined, today)).toBe("2027-03-31");
    expect(contractEndToSave({ contract: "Intern", contractEnd: "" }, undefined, today)).toBeUndefined();
    expect(contractEndToSave({ contract: "CDI", contractEnd: "2027-03-31" }, saved, today)).toBeUndefined();
  });
});
