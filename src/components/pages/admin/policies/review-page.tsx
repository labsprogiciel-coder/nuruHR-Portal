"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeftIcon, CircleAlertIcon, FileCheck2Icon, SendIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatLong } from "@/lib/dates";
import { policyKind } from "@/lib/policy-view";
import { Card, CardHeader, EmptyState, PageHeader, PageRoot } from "@/components/pages/shared/page-chrome";
import { PolicyReview, PolicyTabs, SendForApprovalDialog, usePolicyContext } from "./policy-ui";

/** The open draft before it's sent: what changes, who it affects, what won't change; then Send for approval. */
export function PolicyReviewPage() {
  const { draft, base, problems } = usePolicyContext();
  const [sending, setSending] = useState(false);

  if (!draft)
    return (
      <PageRoot>
        <PageHeader title="Review and publish" description="No draft open" />
        <PolicyTabs />
        <div className="p-4 md:p-5">
          <Card>
            <EmptyState
              icon={<FileCheck2Icon />}
              title="Nothing to review"
              hint="Change a figure in the leave or payroll policy to start a draft."
              action={
                <Button asChild>
                  <Link href="/admin/policies/leave">Open the leave policy</Link>
                </Button>
              }
            />
          </Card>
        </div>
      </PageRoot>
    );

  const pending = draft.status === "pending";
  return (
    <PageRoot>
      <PageHeader
        title={`Review ${policyKind(base, draft.rules).toLowerCase()} v${draft.version}`}
        description={`From ${formatLong(draft.effectiveFrom)} · prepared by ${draft.preparedBy}`}
        actions={
          <>
            <Button asChild>
              <Link href={pending ? "/admin/policies" : "/admin/policies/leave"}>
                <ArrowLeftIcon /> {pending ? "Back" : "Edit"}
              </Link>
            </Button>
            {pending ? (
              <Button asChild variant="brand">
                <Link href="/admin/approvals">Open Approvals</Link>
              </Button>
            ) : (
              <Button variant="brand" disabled={problems.length > 0} onClick={() => setSending(true)}>
                <SendIcon /> Send for approval
              </Button>
            )}
          </>
        }
      />
      <PolicyTabs />
      <div className="grid gap-4 p-4 md:p-5">
        {pending ? (
          <p className="t-14 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-tint)] px-4 py-3 leading-[1.45] text-fg">
            Sent for approval{draft.submittedAt ? ` on ${formatLong(draft.submittedAt.slice(0, 10))}` : ""}. Someone other than {draft.preparedBy} approves it from
            Approvals.
          </p>
        ) : problems.length ? (
          <Card className="border-[var(--status-danger-border)]">
            <CardHeader title="Before it can be sent" />
            <ul className="t-14 grid gap-1.5 px-4 py-3 text-fg">
              {problems.map((p) => (
                <li key={p} className="flex gap-2">
                  <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-danger" />
                  {p}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}
        <PolicyReview version={draft} base={base} />
        {!pending ? (
          <div className="flex justify-end max-sm:[&>*]:h-10 max-sm:[&>*]:flex-1">
            <Button variant="brand" disabled={problems.length > 0} onClick={() => setSending(true)}>
              <SendIcon /> Send for approval
            </Button>
          </div>
        ) : null}
      </div>
      <SendForApprovalDialog open={sending} onClose={() => setSending(false)} />
    </PageRoot>
  );
}
