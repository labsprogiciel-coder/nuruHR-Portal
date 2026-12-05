"use client";

import { useMemo, useState } from "react";
import { InboxIcon, SearchIcon, SearchXIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { plural } from "@/lib/leave";
import { relationshipLabel } from "@/lib/family";
import { policyApprovalStatus } from "@/lib/policy-view";
import type { Dependent, LeaveStatus, PolicyVersion, TeamRequest } from "@/lib/types";
import { useAppStore } from "@/stores/app-store";
import { Card, EmptyState, PageHeader, PageRoot } from "@/components/pages/shared/page-chrome";
import { FamilyApprovalRow } from "./family";
import { PolicyApprovalRow } from "./policies/policy-approval";
import { ApprovalRow, useTeam } from "./shared";

type Filter = Extract<LeaveStatus, "pending" | "approved" | "declined"> | "all";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "pending", label: "Waiting" },
  { value: "approved", label: "Approved" },
  { value: "declined", label: "Declined" },
  { value: "all", label: "All" },
];

/** Family declarations use the leave filters: a declaration is "Waiting", a rejected one "Declined". */
const FAMILY_FILTER: Record<Dependent["status"], Exclude<Filter, "all">> = { declared: "pending", approved: "approved", rejected: "declined" };

/** One line in the list: a leave request, a family declaration or a policy version, with what it sorts by. */
type Row =
  | { kind: "policy"; id: string; status: Exclude<Filter, "all">; soonest: string; submitted: string; version: PolicyVersion }
  | { kind: "leave"; id: string; status: Exclude<Filter, "all">; soonest: string; submitted: string; request: TeamRequest }
  | { kind: "family"; id: string; status: Exclude<Filter, "all">; soonest: string; submitted: string; dependent: Dependent };

export function ApprovalsPage() {
  const { employees, byId, stats, requests } = useTeam();
  const dependents = useAppStore((s) => s.dependents);
  const policies = useAppStore((s) => s.policies);
  const [filter, setFilter] = useState<Filter>("pending");
  const [query, setQuery] = useState("");

  // Leave requests, and the family members employees declared themselves (HR's own additions
  // are approved as they're made, so there is nothing to review).
  const all = useMemo(() => {
    const list: Row[] = [];
    for (const r of requests) {
      if (r.status === "cancelled") continue;
      list.push({ kind: "leave", id: r.id, status: r.status, soonest: r.from, submitted: r.submittedAt, request: r });
    }
    for (const d of dependents) {
      if (d.declaredBy !== "employee" || !byId.has(d.employeeId)) continue;
      list.push({ kind: "family", id: d.id, status: FAMILY_FILTER[d.status], soonest: d.declaredAt.slice(0, 10), submitted: d.declaredAt, dependent: d });
    }
    // Policy versions sent for approval (PRO-262): waiting, published (Approved), declined back to draft
    for (const v of policies) {
      const status = policyApprovalStatus(v);
      if (!status) continue;
      const submitted = v.declined && status === "declined" ? v.declined.at : (v.publishedAt ?? v.submittedAt ?? v.preparedAt);
      list.push({ kind: "policy", id: v.id, status, soonest: v.effectiveFrom, submitted, version: v });
    }
    return list;
  }, [requests, dependents, byId, policies]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { pending: 0, approved: 0, declined: 0, all: 0 };
    for (const r of all) {
      c[r.status] += 1;
      c.all += 1;
    }
    return c;
  }, [all]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = all.filter((r) => {
      if (filter !== "all" && r.status !== filter) return false;
      if (!q) return true;
      if (r.kind === "policy") return ["policy", "leave policy", "payroll", `v${r.version.version}`, r.version.preparedBy, r.version.reason].some((v) => v?.toLowerCase().includes(q));
      const e = byId.get(r.kind === "leave" ? r.request.employeeId : r.dependent.employeeId);
      const fields =
        r.kind === "leave"
          ? [r.request.type, r.request.notes]
          : ["family", r.dependent.fullName, relationshipLabel(r.dependent.relationship), r.dependent.note];
      return [e?.name, e?.department, ...fields].some((v) => v?.toLowerCase().includes(q));
    });
    // Waiting: soonest leave first, so nothing starts before it's decided (family declarations by
    // the day they were sent). Otherwise: newest first.
    return filter === "pending"
      ? list.sort((a, b) => a.soonest.localeCompare(b.soonest))
      : list.sort((a, b) => b.submitted.localeCompare(a.submitted));
  }, [all, filter, query, byId]);

  return (
    <PageRoot>
      <PageHeader
        title="Approvals"
        description={
          counts.pending
            ? `${plural(counts.pending, "request", "requests")} waiting across ${plural(employees.length, "employee", "employees")}`
            : "Every leave request, family declaration and policy has been reviewed"
        }
      />

      <div className="z-10 flex flex-wrap items-center gap-2 border-b border-hairline bg-surface px-4 py-3 max-md:py-2.5">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)} className="scroll-thin min-w-0 max-md:w-full max-md:overflow-x-auto">
          <TabsList className="h-9">
            {FILTERS.map((f) => (
              <TabsTrigger key={f.value} value={f.value} className="t-14 salt h-8 gap-1.5 px-2.5 text-[14px] data-active:text-fg">
                {f.label}
                <span className="t-12 text-placeholder tabular-nums">{counts[f.value]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="relative ml-auto max-md:ml-0 max-md:w-full">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-icon" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, department, type, family, policy"
            aria-label="Search requests"
            className="h-9 w-64 pl-8 max-md:h-10 max-md:w-full max-md:text-[16px]"
          />
        </div>
      </div>

      <div className="p-4 md:p-5">
        <Card>
          {rows.length === 0 ? (
            query ? (
              <EmptyState icon={<SearchXIcon />} title="No requests match" hint="Try another name, leave type or family member." />
            ) : (
              <EmptyState
                icon={<InboxIcon />}
                title={filter === "pending" ? "You're all caught up" : "Nothing here yet"}
                hint={filter === "pending" ? "New leave requests, family declarations and policies will show up here." : undefined}
              />
            )
          ) : (
            <ul className="divide-y divide-subtle">
              {rows.map((r) =>
                r.kind === "leave" ? (
                  <ApprovalRow key={r.id} request={r.request} employee={byId.get(r.request.employeeId)} stats={stats.get(r.request.employeeId)} />
                ) : r.kind === "family" ? (
                  <FamilyApprovalRow key={r.id} dependent={r.dependent} employee={byId.get(r.dependent.employeeId)} />
                ) : (
                  <PolicyApprovalRow key={r.id} version={r.version} />
                ),
              )}
            </ul>
          )}
        </Card>
      </div>
    </PageRoot>
  );
}
