"use client";

import { useState } from "react";
import { Field } from "@/components/dialogs/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cnssDeclarationError, cnssDeclarations, type CnssDeclarationKind, type CnssDeclarationStatus } from "@/lib/cnss-declarations";
import { formatLong, formatShort } from "@/lib/dates";
import { plural } from "@/lib/leave";
import type { Employee } from "@/lib/types";
import { useAppStore } from "@/stores/app-store";
import { Card, CardHeader } from "@/components/pages/shared/page-chrome";
import { TonePill, type Tone } from "./pay-deadlines";

const KIND_LABEL: Record<CnssDeclarationKind, string> = { hire: "Hire", departure: "Departure" };

function statusPill(s: CnssDeclarationStatus): { tone: Tone; label: string } {
  switch (s.kind) {
    case "pending":
      return { tone: "neutral", label: "To declare" };
    case "due-soon":
      return { tone: "warning", label: s.daysLeft === 0 ? "Due today" : `Due in ${plural(s.daysLeft, "day", "days")}` };
    case "overdue":
      return { tone: "danger", label: `${plural(s.daysOverdue, "day", "days")} late` };
    case "declared":
      return s.late ? { tone: "warning", label: "Declared late" } : { tone: "success", label: "Declared" };
  }
}

/** Declaring the hire and the departure to the CNSS within 8 days (art. 432), with a way to record them. */
export function CnssDeclarationsCard({ employee: e, today }: { employee: Employee; today: string }) {
  const [marking, setMarking] = useState<CnssDeclarationKind | null>(null);
  const status = cnssDeclarations(e, today);
  const rows = [["hire", status.hire] as const, ...(status.departure ? ([["departure", status.departure]] as const) : [])];

  return (
    <Card>
      <CardHeader title="CNSS declarations" description="Each hire and departure is declared within 8 days (art. 432, to verify)" />
      <ul className="divide-y divide-subtle">
        {rows.map(([kind, s]) => {
          const pill = statusPill(s);
          return (
            <li key={kind} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
              <span className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
                <span className="t-14 text-fg">{KIND_LABEL[kind]}</span>
                <span className="t-12 text-fg-2">
                  {s.kind === "declared" ? `Declared on ${formatLong(s.declaredOn)} · due by ${formatShort(s.due)}` : `Due by ${formatLong(s.due)}`}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <TonePill tone={pill.tone}>{pill.label}</TonePill>
                {s.kind !== "declared" ? (
                  <Button size="sm" onClick={() => setMarking(kind)}>
                    Mark declared
                  </Button>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      <MarkDeclaredDialog employee={e} kind={marking} today={today} onClose={() => setMarking(null)} />
    </Card>
  );
}

function MarkDeclaredDialog({ employee: e, kind, today, onClose }: { employee: Employee; kind: CnssDeclarationKind | null; today: string; onClose: () => void }) {
  const mark = useAppStore((s) => s.markCnssDeclared);
  const [date, setDate] = useState(today);
  const [openFor, setOpenFor] = useState<CnssDeclarationKind | null>(null);
  if (kind !== openFor) {
    setOpenFor(kind);
    if (kind) setDate(today);
  }
  const error = kind ? cnssDeclarationError(e, kind, date, today) : null;

  return (
    <Dialog open={!!kind} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="gap-5 p-5 sm:max-w-[420px]">
        {kind ? (
          <form
            className="contents"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (!error && mark(e.id, kind, date)) onClose();
            }}
          >
            <DialogHeader className="gap-1.5">
              <DialogTitle className="t-16">
                {kind === "hire" ? "Hire" : "Departure"} declared · {e.name}
              </DialogTitle>
              <DialogDescription className="t-14 leading-[1.4]">The day you sent the declaration to the CNSS.</DialogDescription>
            </DialogHeader>
            <Field label="Declared on" htmlFor="cnss-date" error={date ? error : null}>
              <Input id="cnss-date" type="date" max={today} className="w-fit" value={date} onChange={(ev) => setDate(ev.target.value)} />
            </Field>
            <DialogFooter className="-mx-5 -mb-5 bg-app px-5 py-3">
              <Button type="button" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="brand" disabled={!!error}>
                Mark declared
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
