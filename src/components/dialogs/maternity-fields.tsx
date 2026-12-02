"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatLong } from "@/lib/dates";
import { MATERNITY_EXTENSION_WEEKS, maternityStartProblem } from "@/lib/labour-code";
import type { LeaveRequest } from "@/lib/types";
import { Field } from "./field";

export type MaternityDraft = Pick<LeaveRequest, "dueDate" | "lateStartCertified" | "extensionWeeks">;

const EXTENSIONS = Array.from({ length: MATERNITY_EXTENSION_WEEKS + 1 }, (_, n) => n);

/**
 * What's wrong with a maternity request's dates, or null: the due date is required unless
 * `dueDateOptional` (a request saved before it was asked for), and the start must fall in the
 * art. 169 window around it.
 */
export function maternityError(draft: MaternityDraft & { from: string }, dueDateOptional = false): string | null {
  if (!draft.dueDate) return dueDateOptional ? null : "Enter the expected due date.";
  return maternityStartProblem(draft, formatLong);
}

/**
 * The maternity part of a leave form: expected due date, the doctor's certificate that allows a
 * later start (art. 169 al. 2), and extension weeks for a certified illness.
 */
export function MaternityFields({
  idPrefix,
  value,
  onChange,
  dueDateError,
  dueDateRequired = true,
}: {
  idPrefix: string;
  value: MaternityDraft;
  onChange: (patch: MaternityDraft) => void;
  dueDateError?: string | null;
  /** False for a request saved before the due date was asked for, so the browser doesn't block it. */
  dueDateRequired?: boolean;
}) {
  return (
    <>
      <Field label="Expected due date" htmlFor={`${idPrefix}-due`} error={dueDateError}>
        <Input
          id={`${idPrefix}-due`}
          type="date"
          required={dueDateRequired}
          value={value.dueDate ?? ""}
          aria-invalid={!!dueDateError}
          onChange={(e) => onChange({ dueDate: e.target.value || undefined })}
        />
      </Field>
      <Field label="Extension for certified illness" htmlFor={`${idPrefix}-ext`}>
        <Select value={String(value.extensionWeeks ?? 0)} onValueChange={(v) => onChange({ extensionWeeks: Number(v) || undefined })}>
          <SelectTrigger id={`${idPrefix}-ext`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EXTENSIONS.map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n === 0 ? "None" : n === 1 ? "1 week" : `${n} weeks`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="flex items-start gap-2.5 sm:col-span-2">
        <Checkbox
          id={`${idPrefix}-cert`}
          checked={!!value.lateStartCertified}
          onCheckedChange={(v) => onChange({ lateStartCertified: v === true || undefined })}
          className="mt-0.5"
        />
        <Label htmlFor={`${idPrefix}-cert`} className="t-14 grid gap-0.5 font-normal text-fg">
          Doctor&rsquo;s certificate allows a later start
          <span className="t-12 text-fg-2">Up to 2 weeks before the due date instead of 4 (art. 169)</span>
        </Label>
      </div>
    </>
  );
}
