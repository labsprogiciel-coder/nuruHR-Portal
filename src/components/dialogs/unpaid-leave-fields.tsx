"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Child care only: a seriously ill child allows a year, renewable once, with no notice (art. 184). */
export function SeriousIllnessField({
  idPrefix,
  checked,
  onChange,
  className,
}: {
  idPrefix: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start gap-2.5", className)}>
      <Checkbox id={`${idPrefix}-ill`} checked={checked} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" />
      <Label htmlFor={`${idPrefix}-ill`} className="t-14 grid gap-0.5 font-normal text-fg">
        Child seriously ill
        <span className="t-12 text-fg-2">Up to 1 year, renewable once, without the month&rsquo;s notice (art. 184)</span>
      </Label>
    </div>
  );
}
