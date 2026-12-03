import { addDays, diffDays } from "./dates";
import type { Employee } from "./types";

/**
 * Declarations to the CNSS (art. 432): every worker hired is declared within 8 days, and every
 * worker leaving the same way, with the departure date. ASSUMPTION (to verify): the 8 days run
 * from the start date for a hire and from the last day worked for a departure.
 */
export const CNSS_DECLARATION_RULES = {
  verified: false,
  days: 8,
  /** "Due soon" from this many days before the due date */
  soonDays: 2,
  /** A declaration can't be dated more than this many days before the event */
  earliestDays: 30,
} as const;

export type CnssDeclarationKind = "hire" | "departure";

/** The day the hire must be declared by: start date + 8 days. */
export const hireDeclarationDue = (e: Pick<Employee, "startDate">) => addDays(e.startDate, CNSS_DECLARATION_RULES.days);

/** The day the departure must be declared by: last day + 8 days; null until a departure is recorded. */
export const departureDeclarationDue = (e: Pick<Employee, "departure">) =>
  e.departure ? addDays(e.departure.date, CNSS_DECLARATION_RULES.days) : null;

export type CnssDeclarationStatus =
  | { kind: "pending"; due: string; daysLeft: number }
  | { kind: "due-soon"; due: string; daysLeft: number }
  | { kind: "overdue"; due: string; daysOverdue: number }
  | { kind: "declared"; due: string; declaredOn: string; late: boolean };

export function cnssDeclarationStatus(due: string, declaredOn: string | undefined, today: string): CnssDeclarationStatus {
  if (declaredOn) return { kind: "declared", due, declaredOn, late: declaredOn > due };
  const left = diffDays(today, due);
  if (left < 0) return { kind: "overdue", due, daysOverdue: -left };
  return left <= CNSS_DECLARATION_RULES.soonDays ? { kind: "due-soon", due, daysLeft: left } : { kind: "pending", due, daysLeft: left };
}

/** Both declarations for one employee; the departure one only once a departure is recorded. */
export function cnssDeclarations(e: Pick<Employee, "startDate" | "departure" | "cnssDeclarations">, today: string) {
  const departureDue = departureDeclarationDue(e);
  return {
    hire: cnssDeclarationStatus(hireDeclarationDue(e), e.cnssDeclarations?.hire, today),
    departure: departureDue ? cnssDeclarationStatus(departureDue, e.cnssDeclarations?.departure, today) : null,
  };
}

export type CnssDeclarationAlert = { employeeId: string; kind: CnssDeclarationKind; status: Extract<CnssDeclarationStatus, { kind: "due-soon" | "overdue" }> };

/** Undeclared hires and departures due within 2 days or overdue, soonest due first. */
export function cnssDeclarationAlerts(list: Pick<Employee, "id" | "startDate" | "departure" | "cnssDeclarations">[], today: string): CnssDeclarationAlert[] {
  const out: CnssDeclarationAlert[] = [];
  for (const e of list) {
    const d = cnssDeclarations(e, today);
    for (const kind of ["hire", "departure"] as const) {
      const s = d[kind];
      if (s && (s.kind === "due-soon" || s.kind === "overdue")) out.push({ employeeId: e.id, kind, status: s });
    }
  }
  return out.sort((a, b) => a.status.due.localeCompare(b.status.due));
}

/**
 * Why a declaration date isn't accepted, or null: not in the future, and not more than 30 days
 * before the event (the start date, or the last day for a departure). No departure, no declaration.
 */
export function cnssDeclarationError(e: Pick<Employee, "startDate" | "departure">, kind: CnssDeclarationKind, date: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Enter the day it was declared.";
  if (date > today) return "It can't be in the future.";
  const event = kind === "hire" ? e.startDate : e.departure?.date;
  if (!event) return "No departure is recorded.";
  if (date < addDays(event, -CNSS_DECLARATION_RULES.earliestDays)) {
    return `It can't be more than ${CNSS_DECLARATION_RULES.earliestDays} days before the ${kind === "hire" ? "start date" : "last day"}.`;
  }
  return null;
}

/** v16: files saved before declarations were tracked are assumed declared on the day of the event. */
export function withAssumedDeclarations<E extends Employee>(team: E[]): E[] {
  return team.map((e) =>
    e.cnssDeclarations ? e : { ...e, cnssDeclarations: { hire: e.startDate, ...(e.departure ? { departure: e.departure.date } : {}) } },
  );
}
