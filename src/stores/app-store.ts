"use client";

import { toast } from "sonner";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { formatLong, formatShort, monthName, rangeKeys, toKey } from "@/lib/dates";
import { countedDays, durationLabel, LEAVE_COLORS, overlappingRequest, WORKDAY_MINUTES } from "@/lib/leave";
import { placeholderDependents, withDerivedCounts } from "@/lib/family";
import { createSeed, STATE_VERSION, withSeedPayouts } from "@/lib/seed";
import { advanceSchedule, canReopenMonth, canValidateMonth, lastRepaymentMonth, repaidBefore, type Payslip } from "@/lib/payroll";
import { allRequests, freezeRuns, initialsOf, ME } from "@/lib/team";
import { fixedTermCount, maternityExtension, nextFixedTermFrom } from "@/lib/labour-code";
import { cnssDeclarationError, withAssumedDeclarations, type CnssDeclarationKind } from "@/lib/cnss-declarations";
import { hasLeaveAllowance, leaveAllowanceError, withAssumedAllowances } from "@/lib/leave-allowance";
import { payDateError } from "@/lib/pay-deadlines";
import { isPreparer, preparerNames } from "@/lib/policy-view";
import {
  applyVerification,
  baseRules,
  boundedCarryover,
  carryoverCap,
  carryVerification,
  cloneRules,
  defaultEffectiveFrom,
  effectiveDateProblem,
  firstVersion,
  monthEnd,
  nextVersionNumber,
  openDraft,
  submitProblems,
  validatePolicy,
  versionAt,
  versionNumberAt,
  type VerificationInput,
} from "@/lib/policies";

/**
 * A patch whose carry-over is kept between 0 and the leave policy's cap for the current leave
 * year (the value already on file is kept). Warns when it had to lower it.
 */
function withCarryoverCap<T extends { carryoverDays?: number }>(patch: T, onFile: number | undefined, policies: PolicyVersion[]): T {
  if (patch.carryoverDays === undefined) return patch;
  const cap = carryoverCap(policies, toKey(new Date()));
  const carryoverDays = boundedCarryover(patch.carryoverDays, onFile, cap);
  if (carryoverDays !== patch.carryoverDays) {
    toast.warning("Carry-over capped", { description: `The leave policy allows between 0 and ${cap} days: ${carryoverDays} kept.` });
  }
  return { ...patch, carryoverDays };
}

/** A recorded leave allowance is in the pay register (art. 221): its request is final. */
const ALLOWANCE_LOCKED = "Its leave allowance is recorded in the pay register.";
import type {
  Asset,
  AppNotification,
  AppState,
  Benefit,
  Advance,
  CalEvent,
  Departure,
  Dependent,
  DocumentFile,
  Employee,
  FixedTermContract,
  Invoice,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  PayrollInput,
  PayrollRun,
  PolicyRules,
  PolicyVersion,
  Profile,
  Settings,
  TimeEntry,
  VerificationBlock,
  WithdrawalMethod,
} from "@/lib/types";

export function uid(prefix = "id"): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export type RequestInput = {
  type: LeaveType;
  from: string;
  to: string;
  allDay: boolean;
  start: number;
  end: number;
  notes: string;
} & MaternityInput &
  ChildCareInput;

/** What a maternity request adds (art. 169); ignored for other types. */
export type MaternityInput = Pick<LeaveRequest, "dueDate" | "lateStartCertified" | "extensionWeeks">;

/** The maternity fields to store on a request of `type`: only for maternity, and only those set. */
export function maternityFields(type: LeaveType, input: MaternityInput): MaternityInput {
  if (type !== "Maternity") return {};
  const extensionWeeks = maternityExtension(input.extensionWeeks);
  return {
    ...(input.dueDate ? { dueDate: input.dueDate } : {}),
    ...(input.lateStartCertified ? { lateStartCertified: true } : {}),
    ...(extensionWeeks ? { extensionWeeks } : {}),
  };
}

/** What a Child care request adds (art. 184); ignored for other types. */
export type ChildCareInput = Pick<LeaveRequest, "seriousIllness">;

/** The Child care field to store on a request of `type`: only for Child care, and only when set. */
export function childCareFields(type: LeaveType, input: ChildCareInput): ChildCareInput {
  return type === "Child care" && input.seriousIllness ? { seriousIllness: true } : {};
}

/** A family register entry as entered: status, dates and who declared it are set by the store. */
export type DependentInput = Pick<Dependent, "employeeId" | "fullName" | "relationship" | "birthDate" | "countsForIuts" | "healthCover" | "proof" | "note">;

type Actions = {
  // workspace
  switchWorkspace: (id: string) => void;
  addWorkspace: (name: string) => void;
  // events
  saveEvent: (event: Omit<CalEvent, "id"> & { id?: string }) => CalEvent;
  moveEvent: (id: string, patch: Pick<CalEvent, "date" | "start" | "end">) => void;
  deleteEvent: (id: string) => void;
  duplicateEvent: (id: string) => void;
  // leave
  measureRequest: (input: RequestInput) => { days: number; label: string };
  /** Returns null, changing nothing, when the dates clash with another pending or approved request. */
  submitRequest: (input: RequestInput, existingId?: string) => LeaveRequest | null;
  /** `reason` is kept with a declined request and shown to the employee. */
  setRequestStatus: (id: string, status: LeaveStatus, reason?: string) => void;
  deleteRequest: (id: string) => void;
  // payroll
  /** Lock a month's figures for payment. */
  validatePayroll: (month: string, lines: Record<string, Payslip>) => void;
  /** HR: a month's bonus, overtime and absence for one employee; null clears them. */
  setPayrollInput: (month: string, employeeId: string, input: PayrollInput | null) => void;
  /** HR: lend money against future salary, repaid in instalments from `firstMonth`. */
  addAdvance: (a: Omit<Advance, "id">) => void;
  removeAdvance: (id: string) => void;
  /** Back to draft, before it's paid. */
  reopenPayroll: (month: string) => void;
  /**
   * Record salaries as paid on `paidOn` (YYYY-MM-DD, today by default: not in the future, not
   * before the month's first day); the signed-in employee gets their payslip in Documents. A paid
   * month is final. Returns false, changing nothing, when refused.
   */
  markPayrollPaid: (month: string, payments?: PayrollRun["payments"], paidOn?: string) => boolean;
  /**
   * HR: record the leave allowance paid for an approved annual leave (art. 194). The amount is zero
   * or more and the day not in the future; once recorded it is final (pay register, art. 221).
   * Returns false, changing nothing, when refused.
   */
  recordLeaveAllowance: (requestId: string, paidOn: string, amount: number) => boolean;
  /** HR: the day a hire or a departure was declared to the CNSS (art. 432). Returns false when refused. */
  markCnssDeclared: (employeeId: string, kind: CnssDeclarationKind, date: string) => boolean;
  // equipment
  addAsset: (asset: Omit<Asset, "id" | "status" | "assignedOn" | "employeeId" | "issue">) => void;
  /** Hand an asset to someone, or return it to stock (null). */
  assignAsset: (id: string, employeeId: string | null) => void;
  sendAssetToRepair: (id: string) => void;
  /** Employee: flag a problem with something they hold. */
  reportAssetIssue: (id: string, note: string) => void;
  resolveAssetIssue: (id: string) => void;
  /** HR: hire someone; returns their id. */
  /** The dependent count starts at 0; it comes from the family register. */
  addEmployee: (e: Omit<Employee, "id" | "initials" | "departure" | "dependents">) => string;
  /** HR: correct or update a file. The signed-in user's identity fields live in their profile. */
  updateEmployee: (id: string, patch: Partial<Omit<Employee, "id" | "initials" | "departure" | "dependents">>) => void;
  /**
   * HR: record that someone is leaving; `returnAssets` takes back what they hold, only once their
   * last day has come (a last day after today leaves it with them). A notice without a category
   * gets the employee's current one (art. 76, 90).
   */
  recordDeparture: (id: string, departure: Omit<Departure, "recordedAt">, returnAssets: boolean) => void;
  /** HR: record a fixed-term contract or renewal (art. 59); the contract end follows the latest. */
  addFixedTerm: (employeeId: string, entry: Omit<FixedTermContract, "id">) => void;
  /** HR: record when an entry was signed, its document or its exemption, after the fact. */
  updateFixedTerm: (employeeId: string, entryId: string, patch: Pick<FixedTermContract, "signedOn" | "documentName" | "exemption" | "exemptionNote">) => void;
  cancelDeparture: (id: string) => void;

  // Family register. Every change recomputes `Employee.dependents` (the IUTS count) from it.
  /** HR adds someone directly: approved straight away */
  addDependent: (input: DependentInput) => void;
  /** The employee declares someone: waits for HR's approval */
  declareDependent: (input: DependentInput) => void;
  reviewDependent: (id: string, status: "approved" | "rejected", reason?: string) => void;
  updateDependent: (id: string, patch: Partial<Omit<DependentInput, "employeeId">>) => void;
  removeDependent: (id: string) => void;
  /** Admin: approve or decline anyone's request (the user's own go through setRequestStatus). */
  reviewRequest: (id: string, status: "approved" | "declined", reason?: string) => void;
  /**
   * HR: record full days of leave for someone, already approved (a paper form, a phone call,
   * staff without the app). Returns false, changing nothing, when the dates are empty or
   * clash with leave they already have.
   */
  recordLeave: (employeeId: string, input: { type: LeaveType; from: string; to: string; notes: string } & MaternityInput & ChildCareInput) => boolean;
  /** HR records the birth on a maternity leave, or moves its last day (art. 169, 171). Works on anyone's request, the user's own included. */
  updateMaternity: (id: string, patch: { birthDate?: string; to?: string }) => boolean;
  addHoliday: (date: string, name: string) => void;
  removeHoliday: (id: string) => void;
  // policies (PRO-262): one open draft at a time, see policies.ts
  /** The open draft (being prepared or waiting for approval), or a new one copied from the latest published rules. */
  startPolicyDraft: () => PolicyVersion;
  /**
   * Changes the open draft, starting one if there is none. A draft waiting for approval goes back
   * to draft (it has to be sent again). Payroll blocks that change lose their verification.
   */
  updatePolicyDraft: (patch: { rules?: PolicyRules; effectiveFrom?: string; reason?: string }) => PolicyVersion;
  /** Drops the open draft; it stays in the history as discarded. */
  discardPolicyDraft: () => void;
  /** Sends the draft for approval with `reason`. Returns false, changing nothing, when refused (see submitProblems). */
  submitPolicyDraft: (reason: string) => boolean;
  /**
   * Publishes a pending draft. The approver is picked, not signed in, and must differ from whoever
   * prepared it; the effective date is checked again. Returns false, changing nothing, when refused.
   */
  approvePolicyDraft: (id: string, approvedBy: string) => boolean;
  /** Sends a pending draft back to draft with a note. Returns false when refused. */
  declinePolicyDraft: (id: string, by: string, note: string) => boolean;
  /** Records who checked a payroll block of the version in force today, against what, and when. Metadata only. */
  setVerification: (block: VerificationBlock, input: VerificationInput) => boolean;
  // notifications
  notify: (n: Omit<AppNotification, "id" | "createdAt" | "read">) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearNotifications: () => void;
  // profile & settings
  updateProfile: (patch: Partial<Profile>) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  // documents
  addDocument: (doc: Omit<DocumentFile, "id" | "uploadedAt">) => void;
  updateDocument: (id: string, patch: Partial<DocumentFile>) => void;
  deleteDocument: (id: string) => void;
  // time tracking
  startTimer: (project: string, task: string) => void;
  stopTimer: () => void;
  updateTimer: (patch: { project?: string; task?: string }) => void;
  saveTimeEntry: (entry: Omit<TimeEntry, "id"> & { id?: string }) => void;
  deleteTimeEntry: (id: string) => void;
  // invoices
  saveInvoice: (invoice: Omit<Invoice, "id"> & { id?: string }) => Invoice;
  setInvoiceStatus: (id: string, status: Invoice["status"]) => void;
  deleteInvoice: (id: string) => void;
  // payouts
  addWithdrawalMethod: (m: Omit<WithdrawalMethod, "id" | "addedAt" | "isDefault">) => void;
  setDefaultWithdrawalMethod: (id: string) => void;
  removeWithdrawalMethod: (id: string) => void;
  // benefits
  toggleBenefit: (id: string) => void;
  claimBenefit: (id: string, amount: number) => void;
  updateBenefit: (id: string, patch: Partial<Benefit>) => void;
  // misc
  resetDemoData: () => void;
};

export type AppStore = AppState & Actions;

const bySubmitted = (a: LeaveRequest, b: LeaveRequest) => b.submittedAt.localeCompare(a.submittedAt);

function eventsForRequest(req: LeaveRequest): CalEvent[] {
  const color = LEAVE_COLORS[req.type];
  const note = req.status === "approved" ? "Approved" : "Pending";
  if (!req.allDay) {
    return [
      {
        id: uid("ev"),
        title: req.type,
        date: req.from,
        start: req.start ?? 540,
        end: req.end ?? 1020,
        allDay: false,
        color,
        note,
        requestId: req.id,
      },
    ];
  }
  return rangeKeys(req.from, req.to).map((date) => ({
    id: uid("ev"),
    title: req.type,
    date,
    start: 0,
    end: 1440,
    allDay: true,
    color,
    requestId: req.id,
  }));
}

/**
 * Keeps a fixed-term employee's history and contract end in step: a CDD with no history gets its
 * first contract (start date to contract end, not marked as signed), and its contract end is the
 * `to` of the latest entry. When the start date moves, a first contract that began on it moves
 * too. Other contracts keep their history as it is (someone moved to a CDI keeps their CDDs);
 * moving them back to a CDD with an end date adds a new contract from today.
 */
export function withFixedTerms(e: Employee, before?: Employee): Employee {
  if (e.contract !== "CDD") return e;
  let entries = e.fixedTerms ?? [];
  if (!entries.length) {
    entries = [{ id: uid("ft"), kind: "contract", from: e.startDate, to: e.contractEnd }];
  } else if (before && before.startDate !== e.startDate && entries[0].from === before.startDate) {
    entries = [{ ...entries[0], from: e.startDate }, ...entries.slice(1)];
  }
  // Back on a CDD from another contract type: the end given starts a new contract, rather than
  // reusing the end of the old history. Not past the art. 59 limits, though: that one is recorded
  // with its exemption from the Contract tab instead
  if (before && before.contract !== "CDD" && before.fixedTerms?.length && e.contractEnd && !fixedTermCount([...entries, { kind: "contract" }]).overLimit) {
    entries = [...entries, { id: uid("ft"), kind: "contract", from: nextFixedTermFrom(entries, toKey(new Date())), to: e.contractEnd }];
  }
  return { ...e, fixedTerms: entries, contractEnd: entries[entries.length - 1].to };
}

/** v14: every saved CDD gets its contract as the first entry of its history, not marked as signed. */
const withFirstFixedTerm = (team: Employee[]) =>
  team.map((e) =>
    e.contract !== "CDD" || e.fixedTerms ? e : { ...e, fixedTerms: [{ id: `ft-${e.id}-1`, kind: "contract" as const, from: e.startDate, to: e.contractEnd }] },
  );

/**
 * Fills in what v8 and later added to saved data (see `migrate` below). `today` is the migration
 * date, for v16. Exported for tests.
 */
export function migrateSaved(next: Partial<AppState>, version: number, today = toKey(new Date())): AppState {
  const payouts = version < 10 ? withSeedPayouts(next.team ?? []) : (next.team ?? []);
  const fixedTerms = version < 14 ? withFirstFixedTerm(payouts) : payouts;
  // v16: hires and departures already on file are assumed declared to the CNSS on the day itself
  const saved = version < 16 ? withAssumedDeclarations(fixedTerms) : fixedTerms;
  const dependents = next.dependents ?? placeholderDependents(saved, new Date().toISOString());
  const team = withDerivedCounts(saved, dependents);
  // v17: the rules in use become policy v1, with the yearly allowance that was in Settings
  const { contractDays, ...settings } = (next.settings ?? {}) as Settings & { contractDays?: number };
  const policies =
    next.policies ?? [firstVersion({ contractDays, payrollRuns: next.payrollRuns, preparedBy: next.profile?.name || "HR", at: `${today}T00:00:00.000Z` })];
  // Months already closed keep their frozen payslips; only months saved without any get them
  const payrollRuns = freezeRuns(
    next.payrollRuns ?? {},
    team,
    allRequests({ requests: next.requests ?? [], teamRequests: next.teamRequests ?? [] }),
    next.holidays ?? [],
    policies,
  );
  // v16: annual leave that started before today is assumed to have had its allowance paid the day
  // before, at the minimum, so old data doesn't show as late. Paid months keep their paidAt.
  const byId = new Map(team.map((e) => [e.id, e]));
  const requests = next.requests ?? [];
  const teamRequests = next.teamRequests ?? [];
  return {
    ...next,
    ...(next.settings ? { settings } : {}),
    policies,
    team,
    dependents,
    payrollInputs: next.payrollInputs ?? {},
    advances: next.advances ?? [],
    payrollRuns,
    ...(version < 16 && next.requests ? { requests: withAssumedAllowances(requests, () => byId.get(ME), payrollRuns, today) } : {}),
    ...(version < 16 && next.teamRequests ? { teamRequests: withAssumedAllowances(teamRequests, (r) => byId.get(r.employeeId), payrollRuns, today) } : {}),
  } as AppState;
}

// localStorage throws when the ~5MB quota is full (e.g. large uploaded
// documents). Keep the app working in memory and say so once.
let warnedQuota = false;
/** Brings saved data from before v8 up to v7's shape; v8's additions are filled in by the caller. */
function migrateBefore8(s: AppState, version: number): AppState {
  // v4: rebrand to Nuru for Burkina Faso — new leave types, holidays, FCFA amounts and
  // Labour Code allowance. The old demo data doesn't map onto any of that, so start fresh.
  if (version < 4) return createSeed();
  // v5: the admin view's team and their requests; keep everything else.
  if (version < 5) {
    const seed = createSeed();
    // The seed team comes with its family register, so it isn't replaced by placeholders later.
    return { ...s, team: seed.team, teamRequests: seed.teamRequests, assets: seed.assets, dependents: seed.dependents, version: STATE_VERSION };
  }
  // v6: company equipment; keep everything else.
  // v6 and v7 also bring the executive flag (it changes the IUTS deduction) onto saved teams.
  if (version < 6) {
    const seed = createSeed();
    return { ...s, team: withExecutive(s.team, seed.team), assets: seed.assets, payrollRuns: seed.payrollRuns, version: STATE_VERSION };
  }
  // v7: payroll runs; keep everything else.
  if (version < 7) {
    const seed = createSeed();
    return { ...s, team: withExecutive(s.team, seed.team), payrollRuns: seed.payrollRuns, version: STATE_VERSION };
  }
  return { ...s, version: STATE_VERSION };
}

/** The register and the team with each employee's dependent count recomputed from it. */
const withRegister = (s: Pick<AppState, "team">, dependents: Dependent[]) => ({ dependents, team: withDerivedCounts(s.team, dependents) });

/** Trims the text fields and drops empty ones. */
function cleanDependent(input: DependentInput): DependentInput {
  return {
    employeeId: input.employeeId,
    fullName: input.fullName.trim().replace(/\s+/g, " "),
    relationship: input.relationship,
    birthDate: input.birthDate || undefined,
    countsForIuts: input.countsForIuts,
    healthCover: input.healthCover,
    proof: input.proof?.fileName.trim() ? input.proof : undefined,
    note: input.note?.trim() || undefined,
  };
}

/** Copies the seed's executive flag onto saved employees that predate it. */
const withExecutive = (team: AppState["team"], seedTeam: AppState["team"]) =>
  team.map((e) => (e.executive === undefined && seedTeam.find((x) => x.id === e.id)?.executive ? { ...e, executive: true } : e));

const safeLocalStorage = {
  getItem: (name: string) => localStorage.getItem(name),
  removeItem: (name: string) => localStorage.removeItem(name),
  setItem: (name: string, value: string) => {
    try {
      localStorage.setItem(name, value);
      warnedQuota = false;
    } catch {
      if (warnedQuota) return;
      warnedQuota = true;
      toast.error("Browser storage is full", {
        description: "Your latest changes won't survive a reload. Remove some uploaded documents to free space.",
      });
    }
  },
};

const whenLabel = (from: string, to: string) =>
  from === to ? formatShort(from) : `${formatShort(from)} – ${formatShort(to)}`;

// ------------------------------------------------------------------
// Undo / redo history
// Every change to user data records a snapshot of the previous data, so
// ⌘Z / Ctrl+Z can step back through any edit. Notifications, the running
// timer and rehydration from storage are not recorded.
// ------------------------------------------------------------------
const TRACKED = [
  "workspaceId",
  "workspaces",
  "events",
  "requests",
  "holidays",
  "profile",
  "settings",
  "documents",
  "timeEntries",
  "invoices",
  "withdrawalMethods",
  "benefits",
  "team",
  "teamRequests",
  "assets",
  "payrollRuns",
  "payrollInputs",
  "advances",
  "dependents",
  "policies",
] as const satisfies readonly (keyof AppState)[];
type TrackedKey = (typeof TRACKED)[number];
type Snapshot = Pick<AppState, TrackedKey>;
type HistoryEntry = { snapshot: Snapshot; label: string };

const HISTORY_LIMIT = 100;
const past: HistoryEntry[] = [];
let future: HistoryEntry[] = [];

const KEY_LABELS: Record<TrackedKey, string> = {
  workspaceId: "Workspace",
  workspaces: "Workspace",
  events: "Calendar",
  requests: "Leave request",
  holidays: "Holidays",
  profile: "Profile",
  settings: "Settings",
  documents: "Documents",
  timeEntries: "Time tracking",
  invoices: "Invoices",
  withdrawalMethods: "Payout methods",
  benefits: "Benefits",
  team: "Employees",
  teamRequests: "Leave request",
  assets: "Equipment",
  payrollRuns: "Payroll",
  payrollInputs: "Payroll",
  advances: "Salary advances",
  dependents: "Family",
  policies: "Policies",
};

function snapshotOf(state: AppState): Snapshot {
  const snap = {} as Record<TrackedKey, unknown>;
  for (const key of TRACKED) snap[key] = state[key];
  return snap as Snapshot;
}

function labelFor(keys: TrackedKey[]): string {
  // Leave requests also touch events; name the more specific thing.
  if (keys.includes("requests") || keys.includes("teamRequests")) return KEY_LABELS.requests;
  // The register also updates each employee's dependent count
  if (keys.includes("dependents")) return KEY_LABELS.dependents;
  return [...new Set(keys.map((k) => KEY_LABELS[k]))].join(" & ");
}

/** Publication notices withdrawn by an undo, by policy id, so a redo can put them back. */
const withdrawnNotices = new Map<string, AppNotification>();

/**
 * Notifications aren't tracked by undo, but a "Policy vN published" notice must not outlive the
 * publication: undoing it withdraws the notice, redoing it brings the notice back.
 */
function syncPolicyNotices() {
  const s = useAppStore.getState();
  const published = new Set(s.policies.filter((v) => v.status === "published").map((v) => v.id));
  const kept = s.notifications.filter((n) => {
    if (!n.policyId || published.has(n.policyId)) return true;
    withdrawnNotices.set(n.policyId, n);
    return false;
  });
  const back = [...withdrawnNotices.entries()].filter(([id]) => published.has(id) && !kept.some((n) => n.policyId === id));
  for (const [id] of back) withdrawnNotices.delete(id);
  if (kept.length !== s.notifications.length || back.length) {
    useAppStore.setState({ notifications: [...back.map(([, n]) => n), ...kept].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
  }
}

/** Reverts the last recorded change. Returns what was undone, or null. */
export function undo(): string | null {
  const entry = past.pop();
  if (!entry) return null;
  future.push({ snapshot: snapshotOf(useAppStore.getState()), label: entry.label });
  useAppStore.setState(entry.snapshot);
  syncPolicyNotices();
  return entry.label;
}

/** Re-applies the last undone change. Returns what was redone, or null. */
export function redo(): string | null {
  const entry = future.pop();
  if (!entry) return null;
  past.push({ snapshot: snapshotOf(useAppStore.getState()), label: entry.label });
  useAppStore.setState(entry.snapshot);
  syncPolicyNotices();
  return entry.label;
}

export const useAppStore = create<AppStore>()(
  persist(
    (rawSet, get) => {
      // Records history for any update that changes tracked data.
      const set = ((partial: unknown, replace?: boolean) => {
        const state = get();
        const next = (typeof partial === "function" ? partial(state) : partial) as Partial<AppState> | null;
        const changed = TRACKED.filter((k) => next && k in next && next[k] !== state[k]);
        if (changed.length) {
          past.push({ snapshot: snapshotOf(state), label: labelFor(changed) });
          if (past.length > HISTORY_LIMIT) past.shift();
          future = [];
        }
        (rawSet as (p: unknown, r?: boolean) => void)(next, replace);
      }) as typeof rawSet;

      return {
      ...createSeed(),

      // ------------------------------------------------------------ workspace
      switchWorkspace: (id) => set({ workspaceId: id }),
      addWorkspace: (name) => {
        const ws = { id: uid("ws"), name };
        set((s) => ({ workspaces: [...s.workspaces, ws], workspaceId: ws.id }));
        toast.success(`Switched to ${name}`);
      },

      // ------------------------------------------------------------ events
      saveEvent: (event) => {
        const saved: CalEvent = { ...event, id: event.id ?? uid("ev") };
        set((s) => ({
          events: s.events.some((e) => e.id === saved.id)
            ? s.events.map((e) => (e.id === saved.id ? saved : e))
            : [...s.events, saved],
        }));
        return saved;
      },
      moveEvent: (id, patch) => set((s) => ({ events: s.events.map((e) => (e.id === id ? { ...e, ...patch } : e)) })),
      deleteEvent: (id) => {
        const removed = get().events.find((e) => e.id === id);
        if (!removed) return;
        set((s) => ({ events: s.events.filter((e) => e.id !== id) }));
        toast("Event deleted", {
          description: removed.title,
          action: { label: "Undo", onClick: () => set((s) => ({ events: [...s.events, removed] })) },
        });
      },
      duplicateEvent: (id) => {
        const ev = get().events.find((e) => e.id === id);
        if (!ev) return;
        const copy = { ...ev, id: uid("ev"), title: `${ev.title} (copy)`, requestId: undefined };
        set((s) => ({ events: [...s.events, copy] }));
        toast.success("Event duplicated", { description: copy.title });
      },

      // ------------------------------------------------------------ leave
      measureRequest: (input) => {
        if (!input.allDay) {
          const minutes = Math.max(0, input.end - input.start);
          const hours = Math.round((minutes / 60) * 10) / 10;
          return { days: minutes / WORKDAY_MINUTES, label: durationLabel(0, hours) };
        }
        const n = countedDays(input.type, input.from, input.to, get().holidays).length;
        return { days: n, label: durationLabel(n, 0) };
      },
      submitRequest: (input, existingId) => {
        if (overlappingRequest(get().requests, input, existingId)) {
          toast.error("You already have leave on these dates");
          return null;
        }
        const m = get().measureRequest(input);
        const req: LeaveRequest = {
          id: existingId ?? uid("rq"),
          status: "pending",
          type: input.type,
          duration: m.label,
          days: m.days,
          from: input.from,
          to: input.allDay ? input.to : input.from,
          allDay: input.allDay,
          start: input.allDay ? undefined : input.start,
          end: input.allDay ? undefined : input.end,
          notes: input.notes.trim() || input.type,
          submittedAt: new Date().toISOString(),
          ...maternityFields(input.type, input),
          ...childCareFields(input.type, input),
        };
        // A birth HR already recorded stays with the request
        const before = existingId ? get().requests.find((r) => r.id === existingId) : undefined;
        if (req.type === "Maternity" && before?.type === "Maternity" && before.birthDate) req.birthDate = before.birthDate;
        set((s) => ({
          requests: existingId ? s.requests.map((r) => (r.id === existingId ? req : r)) : [req, ...s.requests],
          events: [...s.events.filter((e) => e.requestId !== req.id), ...eventsForRequest(req)],
        }));
        const when = whenLabel(req.from, req.to);
        toast.success(existingId ? "Request updated" : "Request submitted", {
          description: `${req.type} · ${when} is awaiting approval`,
        });
        get().notify({
          title: `${req.type} request submitted`,
          body: `${when} · ${req.duration}. Your manager has been notified.`,
          href: "/time-off/requests",
        });
        return req;
      },
      setRequestStatus: (id, status, reason) => {
        const req = get().requests.find((r) => r.id === id);
        if (!req) return;
        if (req.allowancePaidOn && status !== req.status) {
          toast.error("This leave can't be changed", { description: ALLOWANCE_LOCKED });
          return;
        }
        const declineReason = status === "declined" ? reason?.trim() || undefined : undefined;
        set((s) => {
          const keep = status === "approved" || status === "pending";
          const note = status === "approved" ? "Approved" : "Pending";
          return {
            requests: s.requests.map((r) => (r.id === id ? { ...r, status, declineReason } : r)),
            events: keep
              ? s.events.map((e) => (e.requestId === id && !e.allDay ? { ...e, note } : e))
              : s.events.filter((e) => e.requestId !== id),
          };
        });
        const verb = { approved: "approved", declined: "declined", cancelled: "cancelled", pending: "reopened" }[status];
        const message = `Request ${verb}`;
        const description = `${req.type} · ${formatShort(req.from)}`;
        if (status === "approved") toast.success(message, { description });
        else if (status === "declined") toast.error(message, { description });
        else toast(message, { description });
        if (status === "approved" || status === "declined") {
          get().notify({
            title: `${req.type} ${verb}`,
            body: `Your request for ${whenLabel(req.from, req.to)} was ${verb}.${declineReason ? ` Reason: ${declineReason}` : ""}`,
            href: "/time-off/requests",
          });
        }
      },
      deleteRequest: (id) => {
        const s0 = get();
        const req = s0.requests.find((r) => r.id === id);
        if (!req) return;
        if (req.allowancePaidOn) {
          toast.error("This leave can't be deleted", { description: ALLOWANCE_LOCKED });
          return;
        }
        const events = s0.events.filter((e) => e.requestId === id);
        set((s) => ({
          requests: s.requests.filter((r) => r.id !== id),
          events: s.events.filter((e) => e.requestId !== id),
        }));
        toast("Request deleted", {
          description: req.notes,
          action: {
            label: "Undo",
            onClick: () =>
              set((s) => ({ requests: [...s.requests, req].sort(bySubmitted), events: [...s.events, ...events] })),
          },
        });
      },
      reviewRequest: (id, status, reason) => {
        if (get().requests.some((r) => r.id === id)) return get().setRequestStatus(id, status, reason);
        const req = get().teamRequests.find((r) => r.id === id);
        if (!req || (req.allowancePaidOn && status !== req.status)) return;
        const declineReason = status === "declined" ? reason?.trim() || undefined : undefined;
        set((s) => ({ teamRequests: s.teamRequests.map((r) => (r.id === id ? { ...r, status, declineReason } : r)) }));
        const name = get().team.find((e) => e.id === req.employeeId)?.name ?? "Request";
        const description = `${name} · ${req.type} · ${whenLabel(req.from, req.to)}`;
        const undoReview = {
          label: "Undo",
          onClick: () => set((s) => ({ teamRequests: s.teamRequests.map((r) => (r.id === id ? req : r)) })),
        };
        if (status === "approved") toast.success("Request approved", { description, action: undoReview });
        else toast.error("Request declined", { description, action: undoReview });
      },
      recordLeave: (employeeId, input) => {
        const s = get();
        const employee = s.team.find((e) => e.id === employeeId);
        if (!employee || !input.from || input.to < input.from) return false;
        const own = employeeId === ME;
        const existing = own ? s.requests : s.teamRequests.filter((r) => r.employeeId === employeeId);
        const days = countedDays(input.type, input.from, input.to, s.holidays).length;
        if (!days || overlappingRequest(existing, { ...input, allDay: true })) return false;
        const req: LeaveRequest = {
          id: uid("rq"),
          status: "approved",
          type: input.type,
          duration: durationLabel(days, 0),
          days,
          from: input.from,
          to: input.to,
          allDay: true,
          notes: input.notes.trim() || `${input.type} · recorded by HR`,
          submittedAt: new Date().toISOString(),
          ...maternityFields(input.type, input),
          ...childCareFields(input.type, input),
        };
        // The signed-in person's own leave also shows on their calendar
        if (own) set((st) => ({ requests: [req, ...st.requests], events: [...st.events, ...eventsForRequest(req)] }));
        else set((st) => ({ teamRequests: [{ ...req, employeeId }, ...st.teamRequests] }));
        const name = own ? s.profile.name : employee.name;
        toast.success("Leave recorded", { description: `${name} · ${req.type} · ${whenLabel(req.from, req.to)}` });
        return true;
      },
      updateMaternity: (id, patch) => {
        const s = get();
        const own = s.requests.find((r) => r.id === id);
        const req = own ?? s.teamRequests.find((r) => r.id === id);
        if (!req || req.type !== "Maternity") return false;
        const to = patch.to ?? req.to;
        if (to < req.from) return false;
        const siblings = own ? s.requests : s.teamRequests.filter((r) => r.employeeId === (req as { employeeId?: string }).employeeId);
        if (to !== req.to && overlappingRequest(siblings, { from: req.from, to, allDay: true }, id)) {
          toast.error("Another leave overlaps the new dates");
          return false;
        }
        const days = countedDays(req.type, req.from, to, s.holidays).length;
        const next = {
          ...req,
          to,
          days,
          duration: durationLabel(days, 0),
          ...(patch.birthDate !== undefined ? { birthDate: patch.birthDate || undefined } : {}),
        };
        if (own) {
          set((st) => ({
            requests: st.requests.map((r) => (r.id === id ? (next as LeaveRequest) : r)),
            events: to === req.to ? st.events : [...st.events.filter((e) => e.requestId !== id), ...eventsForRequest(next as LeaveRequest)],
          }));
        } else {
          set((st) => ({ teamRequests: st.teamRequests.map((r) => (r.id === id ? { ...r, ...next } : r)) }));
        }
        toast.success(patch.to && patch.to !== req.to ? "End date adjusted" : "Birth recorded", { description: `${req.type} · ${whenLabel(req.from, to)}` });
        return true;
      },
      validatePayroll: (month, lines) => {
        // Months close in order (see nextMonthToValidate)
        if (!canValidateMonth(get().payrollRuns, month)) return;
        // The month keeps the policy version its payslips were computed with (in force on its last day)
        const rulesVersion = versionNumberAt(get().policies, monthEnd(month));
        set((s) => ({
          payrollRuns: { ...s.payrollRuns, [month]: { month, status: "validated", validatedAt: new Date().toISOString(), lines, rulesVersion } },
        }));
        toast.success("Payroll validated", { description: `${monthName(month + "-01")} ${month.slice(0, 4)} is ready to pay` });
      },
      setPayrollInput: (month, employeeId, input) => {
        const empty = !input || (!input.bonus && !input.overtime15 && !input.overtime35 && !input.absenceDays && !input.note?.trim());
        set((s) => {
          const forMonth = { ...(s.payrollInputs[month] ?? {}) };
          if (empty) delete forMonth[employeeId];
          else forMonth[employeeId] = input;
          return { payrollInputs: { ...s.payrollInputs, [month]: forMonth } };
        });
      },
      addAdvance: (a) => {
        const s = get();
        const last = lastRepaymentMonth(s.payrollRuns, a.employeeId);
        if (s.payrollRuns[a.firstMonth] || (last && a.firstMonth <= last)) return;
        set((s) => ({ advances: [...s.advances, { ...a, id: uid("adv") }] }));
        const name = get().team.find((e) => e.id === a.employeeId)?.name ?? "";
        toast.success("Advance recorded", { description: `${name} · repaid from ${monthName(a.firstMonth + "-01")} ${a.firstMonth.slice(0, 4)}` });
      },
      removeAdvance: (id) => {
        const s = get();
        const target = s.advances.find((a) => a.id === id);
        if (!target) return;
        // Once a repayment has been withheld for it, the advance is part of closed payslips
        const mine = s.advances.filter((a) => a.employeeId === target.employeeId);
        const { rows } = advanceSchedule(mine, repaidBefore(s.payrollRuns, target.employeeId, "9999-12"), "9999-12");
        if (rows.find((r) => r.advance.id === id)?.paid) {
          toast.error("This advance is already being repaid", { description: "It can't be removed once payroll has withheld a repayment." });
          return;
        }
        set((s) => ({ advances: s.advances.filter((a) => a.id !== id) }));
        toast("Advance removed");
      },
      reopenPayroll: (month) => {
        if (!canReopenMonth(get().payrollRuns, month)) return;
        set((s) => {
          const runs = { ...s.payrollRuns };
          delete runs[month];
          return { payrollRuns: runs };
        });
      },
      markPayrollPaid: (month, payments, paidOn) => {
        const run = get().payrollRuns[month];
        // Only a validated month is paid, once: a paid month is part of the pay register (art. 221)
        if (!run || run.status !== "validated") return false;
        const now = new Date().toISOString();
        const on = paidOn ?? toKey(new Date());
        const error = payDateError(month, on, toKey(new Date()));
        if (error) {
          toast.error("Check the payment date", { description: error });
          return false;
        }
        const label = `${monthName(month + "-01")} ${month.slice(0, 4)}`;
        // The day chosen, at the time it was recorded, so paidAt.slice(0, 10) reads back that day
        const paidAt = `${on}${now.slice(10)}`;
        set((s) => ({
          payrollRuns: { ...s.payrollRuns, [month]: { ...run, status: "paid", paidAt, payments } },
          documents: [
            { id: uid("doc"), name: `Payslip – ${label}.pdf`, category: "Payslip", size: 120_000, uploadedAt: now },
            ...s.documents,
          ],
        }));
        toast.success("Salaries marked as paid", { description: `${label} payslips are ready; yours is in Documents` });
        get().notify({ title: `Your ${label} payslip is ready`, body: "Find it in Documents.", href: "/documents" });
        return true;
      },
      recordLeaveAllowance: (requestId, paidOn, amount) => {
        const s = get();
        const own = s.requests.find((r) => r.id === requestId);
        const req = own ?? s.teamRequests.find((r) => r.id === requestId);
        // Approved annual leave only, and a payment already recorded is final
        if (!req || !hasLeaveAllowance(req) || req.allowancePaidOn) return false;
        const error = leaveAllowanceError(paidOn, amount, toKey(new Date()));
        if (error) {
          toast.error("Check the payment", { description: error });
          return false;
        }
        const patch = { allowancePaidOn: paidOn, allowanceAmount: Math.round(amount) };
        if (own) set((st) => ({ requests: st.requests.map((r) => (r.id === requestId ? { ...r, ...patch } : r)) }));
        else set((st) => ({ teamRequests: st.teamRequests.map((r) => (r.id === requestId ? { ...r, ...patch } : r)) }));
        const name = own ? s.profile.name : (s.team.find((e) => e.id === (req as { employeeId?: string }).employeeId)?.name ?? "");
        toast.success("Leave allowance recorded", { description: `${name} · ${whenLabel(req.from, req.to)} · paid ${formatShort(paidOn)}` });
        return true;
      },
      markCnssDeclared: (employeeId, kind, date) => {
        const s = get();
        const e = s.team.find((x) => x.id === employeeId);
        if (!e) return false;
        // The signed-in user's start date lives in their profile
        const startDate = employeeId === ME ? s.profile.startDate : e.startDate;
        const error = cnssDeclarationError({ startDate, departure: e.departure }, kind, date, toKey(new Date()));
        if (error) {
          toast.error("Check the declaration date", { description: error });
          return false;
        }
        const cnssDeclarations = { ...e.cnssDeclarations, [kind]: date };
        set((st) => ({ team: st.team.map((x) => (x.id === employeeId ? { ...x, cnssDeclarations } : x)) }));
        const name = employeeId === ME ? s.profile.name : e.name;
        toast.success(kind === "hire" ? "Hire declared to the CNSS" : "Departure declared to the CNSS", { description: `${name} · ${formatShort(date)}` });
        return true;
      },
      addAsset: (a) => {
        set((s) => ({ assets: [...s.assets, { ...a, id: uid("as"), employeeId: null, status: "in-stock" }] }));
        toast.success("Asset added to stock", { description: a.name });
      },
      assignAsset: (id, employeeId) => {
        const a = get().assets.find((x) => x.id === id);
        if (!a) return;
        const today = toKey(new Date());
        set((s) => ({
          assets: s.assets.map((x) =>
            x.id === id
              ? { ...x, employeeId, assignedOn: employeeId ? today : undefined, status: employeeId ? "in-use" : "in-stock" }
              : x,
          ),
        }));
        const to = employeeId ? get().team.find((e) => e.id === employeeId)?.name : null;
        toast.success(to ? `Assigned to ${to}` : "Returned to stock", { description: a.name });
        if (employeeId === ME) {
          get().notify({ title: "New equipment assigned", body: `${a.name} is now registered to you.`, href: "/dashboard" });
        }
      },
      sendAssetToRepair: (id) => {
        const a = get().assets.find((x) => x.id === id);
        if (!a) return;
        set((s) => ({ assets: s.assets.map((x) => (x.id === id ? { ...x, employeeId: null, assignedOn: undefined, status: "in-repair" } : x)) }));
        toast("Sent to repair", { description: a.name });
      },
      reportAssetIssue: (id, note) => {
        const a = get().assets.find((x) => x.id === id);
        if (!a) return;
        set((s) => ({
          assets: s.assets.map((x) => (x.id === id ? { ...x, issue: { note, reportedAt: new Date().toISOString() } } : x)),
        }));
        toast.success("Problem reported", { description: `HR will follow up on your ${a.name}.` });
      },
      resolveAssetIssue: (id) =>
        set((s) => ({
          assets: s.assets.map((x) =>
            x.id !== id
              ? x
              : x.status === "in-repair"
                ? { ...x, issue: undefined, status: "in-stock", condition: "Good" }
                : { ...x, issue: undefined },
          ),
        })),
      addEmployee: (input) => {
        const id = uid("emp");
        const e = withCarryoverCap(input, undefined, get().policies);
        set((s) => ({ team: [...s.team, withFixedTerms({ ...e, id, initials: initialsOf(e.name), dependents: 0 })] }));
        toast.success(`${e.name} added`, { description: `${e.jobTitle} · starts ${formatShort(e.startDate)}` });
        return id;
      },
      updateEmployee: (id, input) => {
        const e = get().team.find((x) => x.id === id);
        if (!e) return;
        // The carry-over stays within the leave policy's cap (the signed-in user's own is in settings)
        const patch = withCarryoverCap(input, id === ME ? get().settings.carryoverDays : e.carryoverDays, get().policies);
        // The dependent count is derived from the family register, never edited here
        // A CDD's contract end follows its history (see withFixedTerms)
        const next = withFixedTerms({ ...e, ...patch, initials: patch.name ? initialsOf(patch.name) : e.initials, dependents: e.dependents }, e);
        set((s) => {
          const team = s.team.map((x) => (x.id === id ? next : x));
          if (id !== ME) return { team };
          // The signed-in user's identity is read from their profile, so keep the two in step.
          const { name, email, phone, jobTitle, department, manager, location, startDate, birthDate } = next;
          return {
            team,
            profile: { ...s.profile, name, initials: initialsOf(name), email, phone, jobTitle, department, manager, location, startDate, birthday: birthDate ?? "" },
            // Their own carry-over is the one their balance reads (settings), edited from their file
            ...(patch.carryoverDays !== undefined ? { settings: { ...s.settings, carryoverDays: patch.carryoverDays } } : {}),
          };
        });
        toast.success("Employee file updated", { description: next.name });
      },
      recordDeparture: (id, departure, returnAssets) => {
        const e = get().team.find((x) => x.id === id);
        if (!e || id === ME) return;
        const held = get().assets.filter((a) => a.employeeId === id);
        // Equipment comes back on or after the last day: before it, they still work and hold it
        const returning = returnAssets && departure.date <= toKey(new Date());
        // The notice keeps the category that set it (art. 76, 90), so a later edit doesn't rewrite it
        const notice = departure.notice && !departure.notice.category && e.category ? { ...departure.notice, category: e.category } : departure.notice;
        set((s) => ({
          team: s.team.map((x) =>
            x.id === id ? { ...x, departure: { ...departure, ...(notice ? { notice } : {}), recordedAt: new Date().toISOString() } } : x,
          ),
          assets: returning
            ? s.assets.map((a) => (a.employeeId === id ? { ...a, employeeId: null, assignedOn: undefined, status: a.status === "in-repair" ? a.status : "in-stock" } : a))
            : s.assets,
        }));
        const back = returning && held.length ? ` · ${held.length} ${held.length === 1 ? "item" : "items"} back in stock` : "";
        toast.success("Departure recorded", { description: `${e.name} · last day ${formatShort(departure.date)}${back}` });
      },
      addFixedTerm: (employeeId, entry) => {
        const e = get().team.find((x) => x.id === employeeId);
        // Only a fixed-term employee has a history to add to; the contract type is HR's call
        if (!e || e.contract !== "CDD" || !entry.from) return;
        const added: FixedTermContract = { ...entry, id: uid("ft") };
        const fixedTerms = [...(e.fixedTerms ?? []), added].sort((a, b) => a.from.localeCompare(b.from));
        const next = withFixedTerms({ ...e, fixedTerms });
        set((s) => ({ team: s.team.map((x) => (x.id === employeeId ? next : x)) }));
        const name = employeeId === ME ? get().profile.name : e.name;
        toast.success(entry.kind === "renewal" ? "Renewal recorded" : "Contract recorded", {
          description: `${name} · ${next.contractEnd ? `until ${formatShort(next.contractEnd)}` : "end not fixed"}`,
        });
      },
      updateFixedTerm: (employeeId, entryId, patch) => {
        const e = get().team.find((x) => x.id === employeeId);
        if (!e?.fixedTerms?.some((x) => x.id === entryId)) return;
        const fixedTerms = e.fixedTerms.map((x) => (x.id === entryId ? { ...x, ...patch } : x));
        set((s) => ({ team: s.team.map((x) => (x.id === employeeId ? { ...x, fixedTerms } : x)) }));
        toast.success("Contract updated", { description: employeeId === ME ? get().profile.name : e.name });
      },
      cancelDeparture: (id) => {
        const e = get().team.find((x) => x.id === id);
        if (!e?.departure) return;
        // A departure declaration goes with the departure it was for
        const cnssDeclarations = e.cnssDeclarations ? { hire: e.cnssDeclarations.hire } : undefined;
        set((s) => ({ team: s.team.map((x) => (x.id === id ? { ...x, departure: undefined, ...(cnssDeclarations ? { cnssDeclarations } : {}) } : x)) }));
        toast("Departure cancelled", { description: `${e.name} is back on the team` });
      },
      addDependent: (input) => {
        if (!get().team.some((e) => e.id === input.employeeId)) return;
        const now = new Date().toISOString();
        const d: Dependent = { ...cleanDependent(input), id: uid("dep"), status: "approved", declaredBy: "hr", declaredAt: now, decidedAt: now };
        set((s) => withRegister(s, [...s.dependents, d]));
        toast.success("Added to the family", { description: d.fullName });
      },
      declareDependent: (input) => {
        if (!get().team.some((e) => e.id === input.employeeId)) return;
        const d: Dependent = { ...cleanDependent(input), id: uid("dep"), status: "declared", declaredBy: "employee", declaredAt: new Date().toISOString() };
        set((s) => withRegister(s, [...s.dependents, d]));
        toast.success("Family member declared", { description: `${d.fullName} · waiting for HR's approval` });
      },
      reviewDependent: (id, status, reason) => {
        const d = get().dependents.find((x) => x.id === id);
        if (!d) return;
        const rejectReason = status === "rejected" ? reason?.trim() || undefined : undefined;
        const decided: Dependent = { ...d, status, rejectReason, decidedAt: new Date().toISOString() };
        set((s) => withRegister(s, s.dependents.map((x) => (x.id === id ? decided : x))));
        const name = get().team.find((e) => e.id === d.employeeId)?.name ?? "";
        const description = `${name} · ${d.fullName}`;
        if (status === "approved") toast.success("Family member approved", { description });
        else toast.error("Family member rejected", { description });
        if (d.employeeId === ME && d.declaredBy === "employee") {
          get().notify({
            title: `${d.fullName} ${status === "approved" ? "approved" : "not accepted"}`,
            body: `HR ${status === "approved" ? "approved" : "rejected"} your family declaration.${rejectReason ? ` Reason: ${rejectReason}` : ""}`,
            href: "/personal-details",
          });
        }
      },
      updateDependent: (id, patch) => {
        const d = get().dependents.find((x) => x.id === id);
        if (!d) return;
        const next: Dependent = { ...d, ...cleanDependent({ ...d, ...patch }) };
        set((s) => withRegister(s, s.dependents.map((x) => (x.id === id ? next : x))));
        toast.success("Family member updated", { description: next.fullName });
      },
      removeDependent: (id) => {
        const d = get().dependents.find((x) => x.id === id);
        if (!d) return;
        set((s) => withRegister(s, s.dependents.filter((x) => x.id !== id)));
        // Undo only while the register is exactly as this removal left it: after Ctrl+Z or any
        // later change, putting back this copy could duplicate it or undo newer edits.
        const after = get().dependents;
        toast("Removed from the family", {
          description: d.fullName,
          action: {
            label: "Undo",
            onClick: () => {
              if (get().dependents !== after) {
                toast("Can't undo this removal", { description: "The family register has changed since." });
                return;
              }
              set((s) => withRegister(s, [...s.dependents, d]));
            },
          },
        });
      },
      addHoliday: (date, name) => {
        set((s) => ({
          holidays: [...s.holidays, { id: uid("ho"), date, name }].sort((a, b) => a.date.localeCompare(b.date)),
        }));
        toast.success("Holiday added", { description: `${name} · ${formatShort(date)}` });
      },
      removeHoliday: (id) => set((s) => ({ holidays: s.holidays.filter((h) => h.id !== id) })),

      // ------------------------------------------------------------ policies
      startPolicyDraft: () => {
        const s = get();
        const open = openDraft(s.policies);
        if (open) return open;
        const draft: PolicyVersion = {
          id: uid("pol"),
          version: nextVersionNumber(s.policies),
          status: "draft",
          effectiveFrom: defaultEffectiveFrom(toKey(new Date())),
          rules: cloneRules(baseRules(s.policies)),
          preparedBy: s.profile.name,
          preparedById: ME,
          preparedAt: new Date().toISOString(),
        };
        set((st) => ({ policies: [...st.policies, draft] }));
        return draft;
      },
      updatePolicyDraft: (patch) => {
        const draft = get().startPolicyDraft();
        const others = get().policies.filter((v) => v.id !== draft.id);
        const next: PolicyVersion = {
          ...draft,
          ...(patch.rules ? { rules: carryVerification(cloneRules(patch.rules), baseRules(others)) } : {}),
          ...(patch.effectiveFrom !== undefined ? { effectiveFrom: patch.effectiveFrom } : {}),
          ...(patch.reason !== undefined ? { reason: patch.reason } : {}),
          // Changed while waiting for approval: it has to be sent again
          status: "draft",
          submittedAt: undefined,
        };
        set((st) => ({ policies: st.policies.map((v) => (v.id === draft.id ? next : v)) }));
        return next;
      },
      discardPolicyDraft: () => {
        const draft = openDraft(get().policies);
        if (!draft) return;
        set((st) => ({ policies: st.policies.map((v) => (v.id === draft.id ? { ...v, status: "discarded" } : v)) }));
        toast(`Draft v${draft.version} discarded`);
      },
      submitPolicyDraft: (reason) => {
        const s = get();
        const draft = openDraft(s.policies);
        if (!draft || draft.status !== "draft") return false;
        const problems = submitProblems(draft, { today: toKey(new Date()), versions: s.policies, payrollRuns: s.payrollRuns }, reason);
        if (problems.length) {
          toast.error("This draft can't be sent yet", { description: problems[0] });
          return false;
        }
        const sent: PolicyVersion = { ...draft, status: "pending", reason: reason.trim(), submittedAt: new Date().toISOString() };
        set((st) => ({ policies: st.policies.map((v) => (v.id === draft.id ? sent : v)) }));
        toast.success(`Policy v${draft.version} sent for approval`, { description: `From ${formatLong(draft.effectiveFrom)}` });
        return true;
      },
      approvePolicyDraft: (id, approvedBy) => {
        const s = get();
        const v = s.policies.find((x) => x.id === id);
        const approver = approvedBy.trim();
        if (!v || v.status !== "pending" || !approver) return false;
        // The preparer under any of their names (their file may have been renamed since)
        const people = [...s.team, { id: ME, name: s.profile.name }];
        if (isPreparer(approver, preparerNames(v, people))) {
          toast.error("Pick another approver", { description: "Whoever prepared a policy can't approve it too." });
          return false;
        }
        // Checked again: a payroll month may have been validated, or another version published, since it was sent
        const problem = Object.keys(validatePolicy(v.rules)).length
          ? "Some figures are below the legal minimum or out of range."
          : effectiveDateProblem(v, { today: toKey(new Date()), versions: s.policies, payrollRuns: s.payrollRuns });
        if (problem) {
          toast.error("This policy can't be published", { description: problem });
          return false;
        }
        const others = s.policies.filter((x) => x.id !== id);
        const published: PolicyVersion = {
          ...v,
          rules: carryVerification(v.rules, baseRules(others)),
          status: "published",
          approvedBy: approver,
          publishedAt: new Date().toISOString(),
        };
        set((st) => ({ policies: st.policies.map((x) => (x.id === id ? published : x)) }));
        const when = formatLong(v.effectiveFrom);
        toast.success(`Policy v${v.version} published`, { description: `In force from ${when}` });
        get().notify({ title: `Policy v${v.version} published, in force from ${when}`, body: v.reason ?? "The company's leave and payroll rules changed.", href: "/admin/policies", policyId: v.id });
        return true;
      },
      declinePolicyDraft: (id, by, note) => {
        const v = get().policies.find((x) => x.id === id);
        if (!v || v.status !== "pending" || !by.trim() || !note.trim()) return false;
        const declined: PolicyVersion = { ...v, status: "draft", submittedAt: undefined, declined: { by: by.trim(), note: note.trim(), at: new Date().toISOString() } };
        set((st) => ({ policies: st.policies.map((x) => (x.id === id ? declined : x)) }));
        toast.error(`Policy v${v.version} declined`, { description: "It's back to draft with the note." });
        return true;
      },
      setVerification: (block, input) => {
        const s = get();
        const today = toKey(new Date());
        const inForce = versionAt(s.policies, today);
        const by = input.by.trim();
        const against = input.against.trim();
        if (!inForce || !by || !against || !/^\d{4}-\d{2}-\d{2}$/.test(input.on) || input.on > today) return false;
        // Later versions with the same figures for this block were checked too; the open draft follows
        const policies = applyVerification(s.policies, today, block, { verified: true, by, against, on: input.on });
        if (!policies) return false;
        set({ policies });
        toast.success("Marked as verified", { description: `${by} · against ${against}` });
        return true;
      },

      // ------------------------------------------------------------ notifications
      notify: (n) =>
        set((s) => ({
          notifications: [{ ...n, id: uid("no"), createdAt: new Date().toISOString(), read: false }, ...s.notifications],
        })),
      markNotificationRead: (id) =>
        set((s) => ({ notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) })),
      markAllNotificationsRead: () => set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) })),
      clearNotifications: () => set({ notifications: [] }),

      // ------------------------------------------------------------ profile & settings
      updateProfile: (patch) => set((s) => ({ profile: { ...s.profile, ...patch } })),
      updateSettings: (input) =>
        set((s) => ({ settings: { ...s.settings, ...withCarryoverCap(input, s.settings.carryoverDays, s.policies) } })),

      // ------------------------------------------------------------ documents
      addDocument: (doc) =>
        set((s) => ({ documents: [{ ...doc, id: uid("doc"), uploadedAt: new Date().toISOString() }, ...s.documents] })),
      updateDocument: (id, patch) =>
        set((s) => ({ documents: s.documents.map((d) => (d.id === id ? { ...d, ...patch } : d)) })),
      deleteDocument: (id) => {
        const doc = get().documents.find((d) => d.id === id);
        if (!doc) return;
        set((s) => ({ documents: s.documents.filter((d) => d.id !== id) }));
        toast("Document deleted", {
          description: doc.name,
          action: { label: "Undo", onClick: () => set((s) => ({ documents: [doc, ...s.documents] })) },
        });
      },

      // ------------------------------------------------------------ time tracking
      startTimer: (project, task) => set({ timer: { running: true, startedAt: Date.now(), project, task } }),
      stopTimer: () => {
        const { timer } = get();
        if (!timer.running || !timer.startedAt) return;
        const minutes = Math.max(1, Math.round((Date.now() - timer.startedAt) / 60000));
        const d = new Date();
        const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        set((s) => ({
          timer: { ...s.timer, running: false, startedAt: null },
          timeEntries: [
            { id: uid("te"), date, project: timer.project, task: timer.task || "Untitled task", minutes, billable: true },
            ...s.timeEntries,
          ],
        }));
        toast.success("Time logged", { description: `${minutes} min · ${timer.project}` });
      },
      updateTimer: (patch) => set((s) => ({ timer: { ...s.timer, ...patch } })),
      saveTimeEntry: (entry) => {
        const saved = { ...entry, id: entry.id ?? uid("te") };
        set((s) => ({
          timeEntries: s.timeEntries.some((e) => e.id === saved.id)
            ? s.timeEntries.map((e) => (e.id === saved.id ? saved : e))
            : [saved, ...s.timeEntries],
        }));
      },
      deleteTimeEntry: (id) => {
        const entry = get().timeEntries.find((e) => e.id === id);
        if (!entry) return;
        set((s) => ({ timeEntries: s.timeEntries.filter((e) => e.id !== id) }));
        toast("Entry deleted", {
          description: entry.task,
          action: { label: "Undo", onClick: () => set((s) => ({ timeEntries: [entry, ...s.timeEntries] })) },
        });
      },

      // ------------------------------------------------------------ invoices
      saveInvoice: (invoice) => {
        const saved: Invoice = { ...invoice, id: invoice.id ?? uid("in") };
        set((s) => ({
          invoices: s.invoices.some((i) => i.id === saved.id)
            ? s.invoices.map((i) => (i.id === saved.id ? saved : i))
            : [saved, ...s.invoices],
        }));
        return saved;
      },
      setInvoiceStatus: (id, status) =>
        set((s) => ({ invoices: s.invoices.map((i) => (i.id === id ? { ...i, status } : i)) })),
      deleteInvoice: (id) => {
        const inv = get().invoices.find((i) => i.id === id);
        if (!inv) return;
        set((s) => ({ invoices: s.invoices.filter((i) => i.id !== id) }));
        toast("Invoice deleted", {
          description: inv.number,
          action: { label: "Undo", onClick: () => set((s) => ({ invoices: [inv, ...s.invoices] })) },
        });
      },

      // ------------------------------------------------------------ payouts
      addWithdrawalMethod: (m) =>
        set((s) => ({
          withdrawalMethods: [
            ...s.withdrawalMethods,
            { ...m, id: uid("wm"), addedAt: new Date().toISOString(), isDefault: s.withdrawalMethods.length === 0 },
          ],
        })),
      setDefaultWithdrawalMethod: (id) =>
        set((s) => ({ withdrawalMethods: s.withdrawalMethods.map((m) => ({ ...m, isDefault: m.id === id })) })),
      removeWithdrawalMethod: (id) =>
        set((s) => {
          const remaining = s.withdrawalMethods.filter((m) => m.id !== id);
          if (remaining.length && !remaining.some((m) => m.isDefault)) remaining[0] = { ...remaining[0], isDefault: true };
          return { withdrawalMethods: remaining };
        }),

      // ------------------------------------------------------------ benefits
      toggleBenefit: (id) => set((s) => ({ benefits: s.benefits.map((b) => (b.id === id ? { ...b, enrolled: !b.enrolled } : b)) })),
      claimBenefit: (id, amount) =>
        set((s) => ({
          benefits: s.benefits.map((b) => (b.id === id ? { ...b, used: Math.min(b.budget, b.used + amount) } : b)),
        })),
      updateBenefit: (id, patch) => set((s) => ({ benefits: s.benefits.map((b) => (b.id === id ? { ...b, ...patch } : b)) })),

      // ------------------------------------------------------------ misc
      resetDemoData: () => {
        set(createSeed());
        toast.success("Demo data restored");
      },
    };
    },
    {
      name: "calendar-app:state",
      version: STATE_VERSION,
      storage: createJSONStorage(() => safeLocalStorage),
      // Hydrate after mount so the server-rendered markup (the seed) matches.
      skipHydration: true,
      // Every older version gets the v8 payroll additions (no monthly inputs, no advances),
      // v9's frozen payslips for closed months that were saved without any, and v10's payout
      // details for the demo team. v11 brings the family register: a saved bare dependent
      // count becomes that many approved placeholder entries, so nobody's payroll changes.
      // v12 adds an optional sex and birth date to employees (young-mother leave bonus,
      // art. 182). Saved employees get neither, so the bonus doesn't apply and balances stay put.
      // v13 adds the trial rules (art. 48–52): an optional category, written renewal and extension
      // on employees. Saved employees get none of them, and nothing else changes.
      // v14 adds fixed-term contract histories (art. 56–62) and the non-national work visa
      // (art. 63–66, 73). Each saved CDD gets one entry, its contract from the start date to its
      // contract end, not marked as signed; everyone else gets none. Nothing else changes.
      // v15 adds the maternity rules (art. 169–172): an optional due date, late start under a
      // doctor's certificate, extension weeks and birth date on maternity requests, and a
      // breastfeeding arrangement on employees. Saved requests get none of them (the start window
      // is only checked once a due date is set), and nothing else changes.
      // v16 adds pay deadlines (art. 218), the pay register (art. 221), leave allowances (art. 194)
      // and CNSS declarations (art. 432). Saved employees are assumed declared on their start date
      // (and last day, when they left); approved annual leave that started before the migration
      // date is assumed to have had its allowance paid the day before, at the minimum. Paid months
      // keep their paidAt. Nothing else changes.
      // v17 versions the company rules (PRO-262): the yearly allowance in Settings (never below 30)
      // and the statutory rest become policy v1, published from 1 January 2026 (or the first
      // payroll month, if earlier). Settings lose contractDays. Closed months keep their payslips
      // and get no rulesVersion ("rules before versioning").
      migrate: (persisted, version) => {
        const next: Partial<AppState> = migrateBefore8(persisted as AppState, version);
        return migrateSaved(next, version);
      },
      partialize: (s) => {
        const data: Partial<AppStore> = {};
        for (const [k, v] of Object.entries(s)) if (typeof v !== "function") (data as Record<string, unknown>)[k] = v;
        return data as AppState;
      },
    },
  ),
);

/** Read-only selector for the active workspace name. */
export const selectWorkspaceName = (s: AppStore) =>
  s.workspaces.find((w) => w.id === s.workspaceId)?.name ?? "Nuru Workspace";
