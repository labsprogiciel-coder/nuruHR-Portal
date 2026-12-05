"use client";

import { useMemo } from "react";
import { HistoryIcon } from "lucide-react";
import { formatLong } from "@/lib/dates";
import { plural } from "@/lib/leave";
import { versionAt } from "@/lib/policies";
import { historyEvents, versionChanges, type ChipStatus } from "@/lib/policy-view";
import type { PolicyVersion } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Card, CardHeader, EmptyState, PageHeader, PageRoot } from "@/components/pages/shared/page-chrome";
import { ChangeList, PolicyChip, PolicyTabs, usePolicyContext } from "./policy-ui";

/** A version's chip in the history: in force today, scheduled, superseded, a draft, waiting, discarded. */
function versionChip(v: PolicyVersion, current: PolicyVersion | null, today: string): { status: ChipStatus; label: string } {
  if (v.status === "published") {
    if (current?.id === v.id) return { status: "in-force", label: "In force" };
    if (v.effectiveFrom > today) return { status: "in-force", label: `From ${formatLong(v.effectiveFrom)}` };
    return { status: "later", label: "Replaced" };
  }
  if (v.status === "pending") return { status: "to-verify", label: "Waiting for approval" };
  if (v.status === "discarded") return { status: "later", label: "Discarded" };
  return { status: "draft", label: v.declined ? "Draft · declined" : "Draft" };
}

export function PolicyHistoryPage() {
  const { versions, today } = usePolicyContext();
  const current = versionAt(versions, today);
  const list = useMemo(() => [...versions].sort((a, b) => b.version - a.version), [versions]);
  const events = useMemo(() => historyEvents(versions), [versions]);

  return (
    <PageRoot>
      <PageHeader title="Policy history" description={`${plural(versions.length, "version", "versions")} · nothing here is ever deleted`} />
      <PolicyTabs />
      <div className="grid items-start gap-4 p-4 md:p-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 gap-4">
          {list.length ? (
            list.map((v) => {
              const chip = versionChip(v, current, today);
              const changes = versionChanges(versions, v);
              return (
                <Card key={v.id} id={`v${v.version}`}>
                  <CardHeader
                    title={`Version ${v.version} · from ${formatLong(v.effectiveFrom)}`}
                    description={[
                      `Prepared by ${v.preparedBy}`,
                      v.approvedBy && v.status === "published" ? `approved by ${v.approvedBy}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    actions={<PolicyChip status={chip.status} label={chip.label} />}
                  />
                  {v.reason ? <p className="t-14 border-b border-subtle px-4 py-3 leading-[1.45] text-fg">{v.reason}</p> : null}
                  {v.declined ? (
                    <p className={cn("t-14 border-b border-subtle px-4 py-3 leading-[1.45]", v.status === "draft" ? "text-danger" : "text-fg-2")}>
                      {v.status === "draft" ? "Declined" : "Declined once"} by {v.declined.by} on {formatLong(v.declined.at.slice(0, 10))}: {v.declined.note}
                    </p>
                  ) : null}
                  <details className={cn("group", !changes.length && "pointer-events-none")}>
                    <summary className="t-14 cursor-pointer list-none px-4 py-2.5 text-brand marker:hidden hover-fine:bg-hover">
                      {changes.length ? `${plural(changes.length, "change", "changes")} from the version before` : "No figure changed"}
                    </summary>
                    <div className="border-t border-subtle">
                      <ChangeList changes={changes} />
                    </div>
                  </details>
                </Card>
              );
            })
          ) : (
            <Card>
              <EmptyState icon={<HistoryIcon />} title="No version yet" hint="The statutory rules apply until a version is published." />
            </Card>
          )}
        </div>
        <Card className="lg:sticky lg:top-4">
          <CardHeader title="Timeline" />
          <ul className="divide-y divide-subtle">
            {events.map((e) => (
              <li key={e.id} className="grid gap-1 px-4 py-2.5">
                <span className="t-12 text-fg-2 tabular-nums">{formatLong(e.at.slice(0, 10))}</span>
                <span className={cn("t-14", e.kind === "declined" ? "text-danger" : "text-fg")}>{e.text}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </PageRoot>
  );
}
