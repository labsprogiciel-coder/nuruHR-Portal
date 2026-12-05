import { formatLong } from "./dates";
import { baseRules, changedAreas, diffRules, isVerified, latestPublished, openDraft, STATUTORY_RULES, versionAt, type RuleChange } from "./policies";
import type { PolicyRules, PolicyVersion, VerificationBlock } from "./types";

/**
 * What the Policies pages show about the versions (PRO-262): the status chip of each domain, the
 * header line, the history, and the policy rows of the Approvals page. Pure, so it is tested
 * without the components (policy-view.test.ts).
 */

export type ChipStatus = "in-force" | "draft" | "to-verify" | "later";

export const CHIP_LABELS: Record<ChipStatus, string> = {
  "in-force": "In force",
  draft: "Draft",
  "to-verify": "To verify",
  later: "Later",
};

/** The domains of the overview, each with the rule keys it covers and the payroll blocks it depends on. */
export type PolicyDomain = "leave" | "holidays" | "payroll" | "allowances" | "time" | "contracts" | "company";

const DOMAIN_KEYS: Record<PolicyDomain, (key: string) => boolean> = {
  leave: (k) => k.startsWith("leave."),
  holidays: () => false,
  payroll: (k) => k.startsWith("payroll.cnss.") || (k.startsWith("payroll.iuts.") && !k.startsWith("payroll.iuts.exempt.")),
  allowances: (k) => k.startsWith("payroll.iuts.exempt."),
  time: (k) => k.startsWith("payroll.time."),
  contracts: () => false,
  company: () => false,
};

const DOMAIN_BLOCKS: Record<PolicyDomain, VerificationBlock[]> = {
  leave: [],
  holidays: [],
  payroll: ["cnss", "iuts"],
  allowances: ["iuts"],
  time: ["time"],
  contracts: [],
  company: [],
};

/**
 * A domain's chip: "Draft" when the open draft changes one of its figures, otherwise "To verify"
 * while a payroll block it depends on isn't verified in the rules in force, otherwise "In force".
 * Company policies aren't available yet: "Later".
 */
export function domainStatus(domain: PolicyDomain, inForce: PolicyRules, draftChanges: readonly Pick<RuleChange, "key">[]): ChipStatus {
  if (domain === "company") return "later";
  if (draftChanges.some((c) => DOMAIN_KEYS[domain](c.key))) return "draft";
  if (DOMAIN_BLOCKS[domain].some((b) => !inForce.verification?.[b]?.verified)) return "to-verify";
  return "in-force";
}

/** The changes of the open draft against what it replaces; empty when there is no draft. */
export function draftChanges(versions: readonly PolicyVersion[]): RuleChange[] {
  const draft = openDraft(versions);
  if (!draft) return [];
  return diffRules(baseRules(versions.filter((v) => v.id !== draft.id)), draft.rules);
}

/** "Version 1 · in force since January 1, 2026 · 1 draft" ("Statutory rules" before any version). */
export function policyHeadline(versions: readonly PolicyVersion[], today: string): string {
  const v = versionAt(versions, today);
  const parts = [v ? `Version ${v.version} · in force since ${formatLong(v.effectiveFrom)}` : "Statutory rules · no version published yet"];
  const next = latestPublished(versions);
  if (next && next.effectiveFrom > today) parts.push(`v${next.version} from ${formatLong(next.effectiveFrom)}`);
  const draft = openDraft(versions);
  if (draft) parts.push(draft.status === "pending" ? "1 draft waiting for approval" : "1 draft");
  return parts.join(" · ");
}

/**
 * The rules a version replaced (or would replace): the published version with the highest number
 * below it, by effective date, or the statutory rules. Used to show what each version changed.
 */
export function replacedRules(versions: readonly PolicyVersion[], v: Pick<PolicyVersion, "id" | "version">): PolicyRules {
  return latestPublished(versions.filter((x) => x.id !== v.id && x.version < v.version))?.rules ?? STATUTORY_RULES;
}

/** What a version changed against the one it replaced. */
export const versionChanges = (versions: readonly PolicyVersion[], v: PolicyVersion) => diffRules(replacedRules(versions, v), v.rules);

/** "Leave policy", "Payroll policy", "Leave and payroll policy" from what a version changes. */
export function policyKind(from: PolicyRules, to: PolicyRules): string {
  const a = changedAreas(from, to);
  if (a.leave && a.payroll) return "Leave and payroll policy";
  if (a.payroll) return "Payroll policy";
  return "Leave policy";
}

export type HistoryEvent = {
  id: string;
  versionId: string;
  version: number;
  kind: "prepared" | "submitted" | "declined" | "published" | "discarded";
  /** ISO timestamp, for sorting */
  at: string;
  text: string;
};

/** Everything that happened to the versions, newest first: prepared, sent, declined, published, discarded. */
export function historyEvents(versions: readonly PolicyVersion[]): HistoryEvent[] {
  const out: HistoryEvent[] = [];
  for (const v of versions) {
    const push = (kind: HistoryEvent["kind"], at: string | undefined, text: string) => {
      if (at) out.push({ id: `${v.id}-${kind}`, versionId: v.id, version: v.version, kind, at, text });
    };
    push("prepared", v.preparedAt, `v${v.version} drafted by ${v.preparedBy}`);
    push("submitted", v.submittedAt, `v${v.version} sent for approval by ${v.preparedBy}`);
    if (v.declined) push("declined", v.declined.at, `v${v.version} declined by ${v.declined.by}: ${v.declined.note}`);
    if (v.status === "published")
      push("published", v.publishedAt, `v${v.version} published${v.approvedBy ? `, approved by ${v.approvedBy}` : ""} · in force from ${formatLong(v.effectiveFrom)}`);
    // A discarded draft keeps no date of its own: shown at the last thing that happened to it
    if (v.status === "discarded") push("discarded", v.submittedAt ?? v.preparedAt, `v${v.version} discarded`);
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || b.version - a.version || ORDER[b.kind] - ORDER[a.kind]);
}

const ORDER: Record<HistoryEvent["kind"], number> = { prepared: 0, submitted: 1, declined: 2, published: 3, discarded: 4 };

/** The Approvals filter a version belongs to: waiting, approved (published) or declined (back to draft with a note). */
export function policyApprovalStatus(v: PolicyVersion): "pending" | "approved" | "declined" | null {
  if (v.status === "pending") return "pending";
  // Only versions that went through approval: the migration's v1 was never sent
  if (v.status === "published") return v.submittedAt ? "approved" : null;
  if (v.status === "draft" && v.declined) return "declined";
  return null;
}

/** Who may approve a version: the team, minus whoever prepared it (any case or spacing), each name once. */
export function approverOptions(names: readonly string[], preparedBy: string | readonly string[]): string[] {
  const norm = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
  const seen = new Set<string>((typeof preparedBy === "string" ? [preparedBy] : preparedBy).map(norm));
  const out: string[] = [];
  for (const n of names) {
    const k = norm(n);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(n.trim());
  }
  return out.sort((a, b) => a.localeCompare(b));
}

/**
 * The names that count as whoever prepared a version: the name saved with it, and the current
 * name of their employee file (a rename doesn't let them approve their own draft).
 */
export function preparerNames(v: Pick<PolicyVersion, "preparedBy" | "preparedById">, people: readonly { id: string; name: string }[]): string[] {
  const names = [v.preparedBy];
  if (v.preparedById) for (const p of people) if (p.id === v.preparedById && p.name.trim()) names.push(p.name);
  return names;
}

/** Whether `name` is one of the preparer's names (case and spacing aside). */
export function isPreparer(name: string, preparers: readonly string[]): boolean {
  const norm = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();
  return preparers.some((p) => norm(p) === norm(name));
}

// ------------------------------------------------------------------ editing figures

/** 0.055 → 5.5: a rate as the percentage typed in a field, without float noise. */
export const toPercent = (rate: number) => Math.round(rate * 1e6) / 1e4;

/** 5.5 → 0.055: a typed percentage back to a rate. */
export const fromPercent = (percent: number) => Math.round(percent * 1e4) / 1e6;

/**
 * A typed number, or null when the text isn't one ("", "-", "1e", "12,5" is read as 12.5 since
 * French keyboards type a comma).
 */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * `rules` with the value at `path` ("leave.annualDays", "payroll.iuts.brackets.2.0") replaced, as a
 * new object (the input is never changed).
 */
export function setRule(rules: PolicyRules, path: string, value: unknown): PolicyRules {
  const next = JSON.parse(JSON.stringify(rules)) as PolicyRules;
  const keys = path.split(".");
  let node = next as unknown as Record<string, unknown>;
  for (const k of keys.slice(0, -1)) {
    if (node[k] === undefined || node[k] === null || typeof node[k] !== "object") throw new Error(`No rule at ${path}`);
    node = node[k] as Record<string, unknown>;
  }
  node[keys[keys.length - 1]] = value;
  return next;
}

/**
 * The IUTS scale with a band added before the last (unbounded) one: it ends `step` above the band
 * before it, at that band's rate.
 */
export function addBracket(brackets: PolicyRules["payroll"]["iuts"]["brackets"], step = 50_000): PolicyRules["payroll"]["iuts"]["brackets"] {
  const list = brackets.map((b) => [...b] as [number | null, number]);
  const last = list.length - 1;
  const lower = last > 0 ? (list[last - 1][0] ?? 0) : 0;
  const rate = last > 0 ? list[last - 1][1] : (list[0]?.[1] ?? 0);
  list.splice(Math.max(0, last), 0, [lower + step, rate]);
  if (!list.length || list[list.length - 1][0] !== null) list.push([null, rate]);
  return list;
}

/** The IUTS scale without band `i`; the last band stays unbounded and at least one band is kept. */
export function removeBracket(brackets: PolicyRules["payroll"]["iuts"]["brackets"], i: number): PolicyRules["payroll"]["iuts"]["brackets"] {
  if (brackets.length <= 1) return brackets.map((b) => [...b] as [number | null, number]);
  const list = brackets.filter((_, j) => j !== i).map((b) => [...b] as [number | null, number]);
  list[list.length - 1][0] = null;
  return list;
}

const BLOCK_WORDS: Record<VerificationBlock, { words: string; plural: boolean }> = {
  cnss: { words: "CNSS rates", plural: true },
  iuts: { words: "the IUTS scale (with the allowance exemptions)", plural: false },
  time: { words: "the overtime premiums", plural: true },
};

const joinWords = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const capitalize = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/**
 * The Payroll page's line on what is checked, from the verification flags of the rules a month
 * uses: "CNSS rates are confirmed; the IUTS scale … still need checking with your accountant".
 */
export function verificationSentence(rules: PolicyRules): string {
  const blocks = Object.keys(BLOCK_WORDS) as VerificationBlock[];
  const part = (xs: VerificationBlock[], one: string, many: string) =>
    `${joinWords(xs.map((b) => BLOCK_WORDS[b].words))} ${xs.length > 1 || BLOCK_WORDS[xs[0]].plural ? many : one}`;
  const done = blocks.filter((b) => isVerified(rules, b));
  const todo = blocks.filter((b) => !isVerified(rules, b));
  if (!todo.length) return "All the payroll rules are confirmed.";
  const need = part(todo, "still needs checking with your accountant", "still need checking with your accountant");
  return capitalize(done.length ? `${part(done, "is confirmed", "are confirmed")}; ${need}.` : `${need}.`);
}
