import { describe, expect, it } from "vitest";
import { NO_CATEGORY, trialLimit, trialProblems, withAutoTrialEnd, type TrialDraft } from "./employee-trial";

const TODAY = "2027-01-20";
const draft = (d: Partial<TrialDraft> = {}): TrialDraft => ({
  startDate: "2027-02-01",
  category: NO_CATEGORY,
  trialEnd: "",
  renewed: false,
  trialRenewedOn: "",
  trialExtensionDays: "",
  ...d,
});

describe("automatic trial end", () => {
  it("fills the legal maximum once a category is chosen", () => {
    const before = draft();
    expect(withAutoTrialEnd(before, { ...before, category: "staff" }, TODAY).trialEnd).toBe("2027-02-28");
  });

  it("follows the category, start date, renewal and extension while it is still the automatic value", () => {
    let d = withAutoTrialEnd(draft(), draft({ category: "staff" }), TODAY);
    const step = (patch: Partial<TrialDraft>) => (d = withAutoTrialEnd(d, { ...d, ...patch }, TODAY));
    expect(step({ category: "supervisor" }).trialEnd).toBe("2027-04-30");
    expect(step({ startDate: "2027-03-01" }).trialEnd).toBe("2027-05-31");
    expect(step({ renewed: true }).trialEnd).toBe("2027-08-31");
    expect(step({ trialExtensionDays: "5" }).trialEnd).toBe("2027-09-05");
  });

  it("keeps a date HR picked", () => {
    const picked = draft({ category: "staff", trialEnd: "2027-02-15" });
    expect(withAutoTrialEnd(picked, { ...picked, category: "supervisor" }, TODAY).trialEnd).toBe("2027-02-15");
    // Editing the end itself never refills it, even when cleared
    expect(withAutoTrialEnd(picked, { ...picked, trialEnd: "" }, TODAY).trialEnd).toBe("");
  });

  it("doesn't invent a trial that would already be over", () => {
    const old = draft({ startDate: "2015-01-05" });
    expect(withAutoTrialEnd(old, { ...old, category: "supervisor" }, TODAY).trialEnd).toBe("");
  });

  it("fills a back-dated hire whose trial could still run after a renewal", () => {
    // Started Dec 1 as staff: the first month ended Dec 31, before today, but a renewal reaches Jan 31
    const recent = draft({ startDate: "2026-12-01" });
    expect(withAutoTrialEnd(recent, { ...recent, category: "staff" }, TODAY).trialEnd).toBe("2026-12-31");
    // Past even the renewed limit: nothing filled
    const older = draft({ startDate: "2026-11-01" });
    expect(withAutoTrialEnd(older, { ...older, category: "staff" }, TODAY).trialEnd).toBe("");
  });
});

describe("trialProblems", () => {
  it("allows any end up to the legal maximum, never later", () => {
    expect(trialProblems(draft({ category: "staff", trialEnd: "2027-02-28" })).trialEnd).toBeNull();
    expect(trialProblems(draft({ category: "staff", trialEnd: "2027-02-10" })).trialEnd).toBeNull();
    expect(trialProblems(draft({ category: "staff", trialEnd: "2027-03-01" })).trialEnd).toBe("Latest allowed: February 28, 2027 (art. 49)");
    expect(trialProblems(draft({ category: "hourly", trialEnd: "2027-02-09" })).trialEnd).toBe("Latest allowed: February 8, 2027 (art. 49)");
    expect(trialProblems(draft({ category: "staff", trialEnd: "2027-01-31" })).trialEnd).toBe("The trial can't end before the start date.");
    expect(trialProblems({ ...draft({ category: "staff", trialEnd: "2027-02-20" }), contractEnd: "2027-02-15" }).trialEnd).toBe("The trial can't end after the contract.");
  });

  it("raises the maximum with a renewal and an extension", () => {
    const renewed = draft({ category: "staff", trialEnd: "2027-03-31", renewed: true, trialRenewedOn: "2027-02-20" });
    expect(trialLimit(renewed)).toBe("2027-03-31");
    expect(trialProblems(renewed)).toEqual({ category: null, trialEnd: null, trialRenewedOn: null, trialExtensionDays: null });
    const extended = { ...renewed, trialEnd: "2027-04-10", trialExtensionDays: "10" };
    expect(trialProblems(extended).trialEnd).toBeNull();
    expect(trialProblems({ ...extended, trialEnd: "2027-04-11" }).trialEnd).toBe("Latest allowed: April 10, 2027 (art. 49)");
  });

  it("asks for the renewal date, signed before the first trial ends", () => {
    const renewed = draft({ category: "staff", trialEnd: "2027-03-31", renewed: true });
    expect(trialProblems(renewed).trialRenewedOn).toBe("Enter the day the renewal was signed.");
    expect(trialProblems({ ...renewed, trialRenewedOn: "2027-01-31" }).trialRenewedOn).toBe("The renewal can't be before the start date.");
    expect(trialProblems({ ...renewed, trialRenewedOn: "2027-03-01" }).trialRenewedOn).toBe("Sign it by February 28, 2027, the end of the first trial (art. 51)");
  });

  it("caps the extension at the trial's length", () => {
    const d = draft({ category: "staff", trialEnd: "2027-02-28" });
    expect(trialProblems({ ...d, trialExtensionDays: "28" }).trialExtensionDays).toBeNull();
    expect(trialProblems({ ...d, trialExtensionDays: "29" }).trialExtensionDays).toBe("At most 28 days, the length of the trial (art. 50)");
    expect(trialProblems({ ...d, trialExtensionDays: "-1" }).trialExtensionDays).toBe("Whole days, 0 or more.");
    expect(trialProblems({ ...d, trialExtensionDays: "2.5" }).trialExtensionDays).toBe("Whole days, 0 or more.");
  });

  it("needs a category to check a trial end, except one already on file", () => {
    const legacy = draft({ trialEnd: "2027-03-15" });
    expect(trialProblems(legacy, "2027-03-15")).toEqual({ category: null, trialEnd: null, trialRenewedOn: null, trialExtensionDays: null });
    expect(trialProblems({ ...legacy, trialEnd: "2027-03-14" }, "2027-03-15").category).toBe("Choose a category to check the trial length");
    expect(trialProblems(legacy).category).toBe("Choose a category to check the trial length");
    expect(trialProblems(draft()).category).toBeNull();
  });
});
