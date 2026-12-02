"use client";

import { useState } from "react";
import { Field } from "@/components/dialogs/field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatLong } from "@/lib/dates";
import type { Employee } from "@/lib/types";
import { useAppStore } from "@/stores/app-store";
import { Card, CardHeader } from "@/components/pages/shared/page-chrome";

/**
 * Breastfeeding breaks after maternity leave (art. 172): 1 h 30 a day, paid and counted as working
 * time, for 15 months from her return. How they're taken is agreed between the parties, and noted
 * here. Shown only while the period runs (see breastfeedingPeriod).
 */
export function BreastfeedingCard({ employee: e, until, canEdit }: { employee: Employee; until: string; canEdit: boolean }) {
  const update = useAppStore((s) => s.updateEmployee);
  const saved = e.breastfeedingArrangement ?? "";
  const [note, setNote] = useState(saved);
  const changed = note.trim() !== saved;
  return (
    <Card>
      <CardHeader title="Breastfeeding breaks" description={`1 h 30 a day, paid, until ${formatLong(until)} (art. 172)`} />
      <form
        className="grid gap-3 px-4 py-3"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (changed) update(e.id, { breastfeedingArrangement: note.trim() || undefined });
        }}
      >
        <Field label="Arrangement agreed" htmlFor="bf-arrangement" hint="How and when the breaks are taken, as agreed with her">
          <Textarea
            id="bf-arrangement"
            rows={2}
            placeholder="e.g. Leaves at 15:30 instead of 17:00"
            value={note}
            disabled={!canEdit}
            onChange={(ev) => setNote(ev.target.value)}
          />
        </Field>
        {canEdit ? (
          <Button type="submit" size="sm" className="w-fit" disabled={!changed}>
            Save
          </Button>
        ) : null}
      </form>
    </Card>
  );
}
