import { isWeekend, rangeKeys } from "./dates";
import { annualEntitlement, COUNTED_IN, DEDUCTED, FAMILY_EVENT_DAYS, YOUNG_MOTHER_DAYS_PER_CHILD, type YoungMotherFacts } from "./labour-code";
import { leaveYearRules, rulesAt } from "./policies";
import type { AppState, EventColor, Holiday, LeaveRequest, LeaveType, PolicyVersion, Profile, Settings } from "./types";

export const LEAVE_TYPES: LeaveType[] = [
  "Annual leave",
  "Sick",
  "Family event",
  "Maternity",
  "Half-day leave",
  "Personal",
  "Child care",
  "Spouse care",
  "Training or event",
  "Under-18 leave",
];

export const LEAVE_COLORS: Record<LeaveType, EventColor> = {
  "Annual leave": "green",
  Sick: "blue",
  "Family event": "pink",
  Maternity: "purple",
  "Half-day leave": "green",
  Personal: "orange",
  // Unpaid leave shares one colour, the only one no other type uses
  "Child care": "cyan",
  "Spouse care": "cyan",
  "Training or event": "cyan",
  "Under-18 leave": "cyan",
};

export const WORKDAY_MINUTES = 8 * 60;

/** Working days between two dates, skipping weekends and public holidays. */
export function workingDays(from: string, to: string, holidays: Holiday[]): string[] {
  const off = new Set(holidays.map((h) => h.date));
  return rangeKeys(from, to).filter((d) => !isWeekend(d) && !off.has(d));
}

/** Days a full-day request counts for: calendar or working days by type, never public holidays. */
export function countedDays(type: LeaveType, from: string, to: string, holidays: Holiday[]): string[] {
  if (COUNTED_IN[type] === "working") return workingDays(from, to, holidays);
  const off = new Set(holidays.map((h) => h.date));
  return rangeKeys(from, to).filter((d) => !off.has(d));
}

/**
 * Days each request takes from the annual allowance. Family events are free until the year's
 * FAMILY_EVENT_DAYS are used up (in date order); anything beyond comes off the allowance.
 */
export function deductedDays(requests: LeaveRequest[]): Map<string, number> {
  const out = new Map<string, number>();
  let family = 0;
  for (const r of [...requests].sort((a, b) => a.from.localeCompare(b.from))) {
    if (r.type === "Family event") {
      const free = Math.max(0, FAMILY_EVENT_DAYS - family);
      family += r.days;
      out.set(r.id, Math.max(0, r.days - free));
    } else {
      out.set(r.id, DEDUCTED[r.type] ? r.days : 0);
    }
  }
  return out;
}

/**
 * A pending or approved request that already covers part of the same time. Two part-day
 * requests on one day only clash when their hours overlap.
 */
export function overlappingRequest(
  requests: LeaveRequest[],
  input: Pick<LeaveRequest, "from" | "to" | "allDay" | "start" | "end">,
  excludeId?: string,
): LeaveRequest | undefined {
  const to = input.allDay ? input.to : input.from;
  return requests.find((r) => {
    if (r.id === excludeId || (r.status !== "pending" && r.status !== "approved")) return false;
    if (r.from > to || r.to < input.from) return false;
    if (r.allDay || input.allDay) return true;
    return (input.start ?? 0) < (r.end ?? 1440) && (r.start ?? 0) < (input.end ?? 1440);
  });
}

/**
 * The part of a request that falls in `year`. Leave over New Year counts in each year for the
 * days taken in it, instead of all landing in the year it starts.
 */
function withinYear(r: LeaveRequest, year: string, holidays: Holiday[]): LeaveRequest {
  if (!r.allDay || (r.from.slice(0, 4) === year && r.to.slice(0, 4) === year)) return r;
  const from = r.from.slice(0, 4) < year ? `${year}-01-01` : r.from;
  const to = r.to.slice(0, 4) > year ? `${year}-12-31` : r.to;
  return { ...r, from, to, days: countedDays(r.type, from, to, holidays).length };
}

export function durationLabel(days: number, hours: number): string {
  const parts: string[] = [];
  if (days) parts.push(`${days} ${days === 1 ? "day" : "days"}`);
  if (hours) parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  return parts.join(" ") || "0 hours";
}

export function formatDays(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function plural(n: number, one: string, many: string) {
  return `${formatDays(n)} ${n === 1 ? one : many}`;
}

export type LeaveStats = {
  available: number;
  /** Family-event days still free of deduction this year */
  familyLeft: number;
  /** Seniority bonus included in `contract` */
  seniority: number;
  /** Young-mother bonus (art. 182) included in `contract` */
  youngMother: number;
  /** How many dependent children the young-mother bonus is for */
  youngMotherChildren: number;
  /** Taken off `contract` for approved Child care and Spouse care leave this year (art. 109) */
  unpaidLeave: number;
  pendingCount: number;
  pendingDays: number;
  upcoming: number;
  taken: number;
  /** This year's entitlement: yearly allowance (pro-rated in the hiring year) + seniority and young-mother bonuses */
  contract: number;
  carryover: number;
  holidays: number;
};

/** Who the balance is for: their start date and, for the young-mother bonus, sex, birth date and dependent children. */
export type LeaveProfile = Partial<Pick<Profile, "startDate">> & YoungMotherFacts;

/**
 * Someone's leave balance on `today`. The days a year are the leave policy's in force on 1 January
 * of the year, the seniority steps the policy's in force on `today` (see policies.ts); with no
 * `policies`, the statutory rules. `settings.carryoverDays` is their carry-over.
 */
export function computeLeaveStats(
  s: Pick<AppState, "requests" | "holidays"> & { settings: Pick<Settings, "carryoverDays">; profile?: LeaveProfile; policies?: readonly PolicyVersion[] },
  today: string,
): LeaveStats {
  const year = today.slice(0, 4);
  const thisYear = s.requests
    .filter((r) => r.from.slice(0, 4) <= year && r.to.slice(0, 4) >= year)
    .map((r) => withinYear(r, year, s.holidays));
  const counted = thisYear.filter((r) => r.status === "approved" || r.status === "pending");
  const deducted = deductedDays(counted);
  const sum = (list: LeaveRequest[]) => list.reduce((a, r) => a + (deducted.get(r.id) ?? 0), 0);
  const approved = counted.filter((r) => r.status === "approved");
  const pending = counted.filter((r) => r.status === "pending");
  const used = sum(approved);
  const pendingDays = sum(pending);
  const upcoming = sum(approved.filter((r) => r.from >= today));
  const familyUsed = counted.filter((r) => r.type === "Family event").reduce((a, r) => a + r.days, 0);
  // Approved Child care and Spouse care leave reduces the allowance and seniority (art. 109)
  const yearly = leaveYearRules(s.policies, today).annualDays;
  const seniorityExtra = rulesAt(s.policies, today).leave.seniorityExtra;
  const entitlement = annualEntitlement(yearly, s.profile?.startDate, today, s.profile, s.requests, seniorityExtra);
  const total = entitlement.total + s.settings.carryoverDays;
  return {
    available: Math.max(0, total - used - pendingDays),
    familyLeft: Math.max(0, FAMILY_EVENT_DAYS - familyUsed),
    seniority: entitlement.seniority,
    youngMother: entitlement.youngMother,
    youngMotherChildren: entitlement.youngMother / YOUNG_MOTHER_DAYS_PER_CHILD,
    unpaidLeave: entitlement.unpaidLeave,
    pendingCount: pending.length,
    pendingDays,
    upcoming,
    taken: used - upcoming,
    contract: entitlement.total,
    carryover: s.settings.carryoverDays,
    holidays: s.holidays.filter((h) => h.date.slice(0, 4) === year).length,
  };
}

/**
 * The bonuses and reductions inside this year's entitlement, e.g. ["2 for seniority", "4 for young
 * mother (2 children)", "−2.5 for unpaid leave (art. 109)"].
 */
export function entitlementBonuses(s: Pick<LeaveStats, "seniority" | "youngMother" | "youngMotherChildren"> & Partial<Pick<LeaveStats, "unpaidLeave">>): string[] {
  const parts: string[] = [];
  if (s.seniority) parts.push(`${formatDays(s.seniority)} for seniority`);
  if (s.youngMother) parts.push(`${formatDays(s.youngMother)} for young mother (${plural(s.youngMotherChildren, "child", "children")})`);
  if (s.unpaidLeave) parts.push(`−${formatDays(s.unpaidLeave)} for unpaid leave (art. 109)`);
  return parts;
}
