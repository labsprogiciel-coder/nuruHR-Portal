"use client";

import { useMemo, useState } from "react";
import { CalendarXIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { Field } from "@/components/dialogs/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatWeekday, MONTHS } from "@/lib/dates";
import { LABOUR_CODE } from "@/lib/labour-code";
import { plural } from "@/lib/leave";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/stores/app-store";
import { Card, CardHeader, EmptyState, PageHeader, PageRoot } from "@/components/pages/shared/page-chrome";
import { PolicyTabs, usePolicyContext } from "./policy-ui";

/**
 * Public holidays: dated, so they apply as soon as they're added and aren't part of a policy
 * version. Moved here from Settings (PRO-262); same store actions.
 */
export function HolidaysPolicyPage() {
  const { today } = usePolicyContext();
  const holidays = useAppStore((s) => s.holidays);
  const addHoliday = useAppStore((s) => s.addHoliday);
  const removeHoliday = useAppStore((s) => s.removeHoliday);
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [date, setDate] = useState("");
  const [name, setName] = useState("");

  const years = useMemo(() => {
    const set = new Set([thisYear, thisYear + 1, ...holidays.map((h) => Number(h.date.slice(0, 4)))]);
    return [...set].filter((y) => y >= thisYear - 1).sort((a, b) => a - b);
  }, [holidays, thisYear]);
  const list = holidays.filter((h) => h.date.startsWith(String(year))).sort((a, b) => a.date.localeCompare(b.date));
  const next = holidays.filter((h) => h.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const duplicate = !!date && holidays.some((h) => h.date === date);

  return (
    <PageRoot>
      <PageHeader title="Public holidays" description={`${LABOUR_CODE.country} · never counted in leave, whatever the policy version`} />
      <PolicyTabs />
      <div className="grid items-start gap-4 p-4 md:p-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader
            title={`Holidays ${year}`}
            description={plural(list.length, "public holiday", "public holidays")}
            actions={
              <div className="flex gap-1" role="group" aria-label="Year">
                {years.map((y) => (
                  <Button key={y} size="sm" variant={y === year ? "secondary" : "ghost"} aria-pressed={y === year} onClick={() => setYear(y)}>
                    {y}
                  </Button>
                ))}
              </div>
            }
          />
          {list.length ? (
            <ul className="divide-y divide-subtle">
              {list.map((h) => (
                <li key={h.id} className={cn("flex items-center gap-3 px-4 py-2.5", h.date < today && "opacity-60")}>
                  <span className="flex w-11 shrink-0 flex-col items-center gap-1 rounded-md bg-[var(--event-purple-bg)] py-1.5 text-[var(--event-purple-fg)]">
                    <span className="text-[10px] leading-none tracking-wide uppercase">{MONTHS[Number(h.date.slice(5, 7)) - 1].slice(0, 3)}</span>
                    <span className="t-16">{Number(h.date.slice(8))}</span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="t-14 truncate text-fg">{h.name}</span>
                    <span className="t-12 text-fg-2">
                      {formatWeekday(h.date)}
                      {h.lunar ? " · expected, set by moon sighting" : ""}
                    </span>
                  </span>
                  {next?.id === h.id ? <span className="t-12 shrink-0 rounded-md bg-brand-tint px-1.5 py-1 text-brand">Next up</span> : null}
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${h.name}`} onClick={() => removeHoliday(h.id)}>
                    <Trash2Icon />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<CalendarXIcon />} title={`No holidays in ${year} yet`} hint="Add them as they're announced." />
          )}
        </Card>
        <Card className="lg:sticky lg:top-4">
          <CardHeader title="Add a holiday" description="Applies at once: requests over that day stop counting it" />
          <form
            className="grid gap-4 px-4 py-3"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (!date || !name.trim() || duplicate) return;
              addHoliday(date, name.trim());
              setYear(Number(date.slice(0, 4)));
              setDate("");
              setName("");
            }}
          >
            <Field label="Date" htmlFor="holiday-date" error={duplicate ? "There is already a holiday that day." : null}>
              <Input id="holiday-date" type="date" required value={date} onChange={(ev) => setDate(ev.target.value)} />
            </Field>
            <Field label="Name" htmlFor="holiday-name">
              <Input id="holiday-name" required placeholder="e.g. Revolution Day" value={name} onChange={(ev) => setName(ev.target.value)} />
            </Field>
            <Button type="submit" variant="brand" disabled={!date || !name.trim() || duplicate} className="max-md:h-10">
              <PlusIcon /> Add holiday
            </Button>
          </form>
        </Card>
      </div>
    </PageRoot>
  );
}
