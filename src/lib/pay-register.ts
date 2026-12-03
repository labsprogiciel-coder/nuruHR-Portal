import { addMonths } from "./dates";
import { paidOn } from "./pay-deadlines";
import { normalizeSlip } from "./payroll";
import type { Employee, PayrollRun, TeamRequest } from "./types";

/**
 * The pay register (registre des paiements, art. 221): the mentions of every payslip, copied into
 * a register or a computer listing kept like accounting records and shown to the labour inspector
 * on request. Here it is read from what the app already keeps and never deletes: the payslips
 * frozen in validated and paid months, and the leave allowances recorded as paid.
 */
export const PAY_REGISTER_RULES = {
  verified: false,
  /** Kept 10 years after the last entry (art. 221, and art. 431 by analogy). To verify. */
  retentionYears: 10,
} as const;

export type RegisterEntry =
  | {
      kind: "payslip";
      id: string;
      /** The day it entered the register: paid on, or validated on while unpaid */
      date: string;
      month: string;
      employeeId: string;
      name: string;
      cnssNumber: string;
      base: number;
      gross: number;
      cnss: number;
      iuts: number;
      net: number;
      advance: number;
      toPay: number;
      paidOn: string | null;
    }
  | {
      kind: "leave-allowance";
      id: string;
      date: string;
      employeeId: string;
      name: string;
      cnssNumber: string;
      from: string;
      to: string;
      amount: number;
      paidOn: string;
    };

/**
 * Every register entry, newest first: one per frozen payslip line in validated and paid months,
 * and one per leave allowance paid. Former employees stay, by name from `people` (employees are
 * never deleted).
 */
export function registerEntries(runs: Record<string, PayrollRun>, requests: TeamRequest[], people: Pick<Employee, "id" | "name" | "cnssNumber">[]): RegisterEntry[] {
  const byId = new Map(people.map((e) => [e.id, e]));
  const who = (id: string) => ({ name: byId.get(id)?.name ?? id, cnssNumber: byId.get(id)?.cnssNumber ?? "" });
  const out: RegisterEntry[] = [];
  for (const [month, run] of Object.entries(runs)) {
    const on = paidOn(run);
    for (const [employeeId, line] of Object.entries(run.lines ?? {})) {
      const s = normalizeSlip(line);
      out.push({
        kind: "payslip",
        id: `${month}:${employeeId}`,
        date: on ?? run.validatedAt.slice(0, 10),
        month,
        employeeId,
        ...who(employeeId),
        base: s.base,
        gross: s.gross,
        cnss: s.cnssEmployee,
        iuts: s.iuts,
        net: s.net,
        advance: s.advance,
        toPay: s.toPay,
        paidOn: on,
      });
    }
  }
  for (const r of requests) {
    // A recorded payment stays in the register whatever later happens to its request (art. 221).
    if (r.type !== "Annual leave" || !r.allowancePaidOn) continue;
    out.push({
      kind: "leave-allowance",
      id: `allowance:${r.id}`,
      date: r.allowancePaidOn,
      employeeId: r.employeeId,
      ...who(r.employeeId),
      from: r.from,
      to: r.to,
      amount: r.allowanceAmount ?? 0,
      paidOn: r.allowancePaidOn,
    });
  }
  const monthOf = (e: RegisterEntry) => (e.kind === "payslip" ? e.month : e.date.slice(0, 7));
  return out.sort((a, b) => b.date.localeCompare(a.date) || monthOf(b).localeCompare(monthOf(a)) || a.name.localeCompare(b.name));
}

/** The last entry's date and the day the register can be destroyed: 10 years after it. Null when empty. */
export function registerRetention(entries: Pick<RegisterEntry, "date">[]): { lastEntry: string; keepUntil: string } | null {
  const last = entries.reduce<string | null>((m, e) => (!m || e.date > m ? e.date : m), null);
  return last ? { lastEntry: last, keepUntil: addMonths(last, PAY_REGISTER_RULES.retentionYears * 12) } : null;
}

/** The whole register as CSV rows, newest first. */
export function registerCsvRows(entries: RegisterEntry[]): (string | number)[][] {
  const rows: (string | number)[][] = [
    ["Date", "Entry", "Period", "Employee", "CNSS number", "Base", "Gross", "CNSS employee", "IUTS", "Net", "Advance", "To pay", "Paid on"],
  ];
  for (const e of entries) {
    if (e.kind === "payslip") {
      rows.push([e.date, "Payslip", e.month, e.name, e.cnssNumber, e.base, e.gross, e.cnss, e.iuts, e.net, e.advance, e.toPay, e.paidOn ?? ""]);
    } else {
      rows.push([e.date, "Leave allowance (art. 194)", `${e.from} to ${e.to}`, e.name, e.cnssNumber, "", "", "", "", "", "", e.amount, e.paidOn]);
    }
  }
  return rows;
}
