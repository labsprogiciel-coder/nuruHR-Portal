import { formatLong } from "@/lib/dates";
import { latestTrialEnd, trialLengthDays } from "@/lib/labour-code";
import type { TrialCategory } from "@/lib/types";

/** The select's value for "not set": Radix Select can't use an empty string. */
export const NO_CATEGORY = "none";

export const CATEGORIES: { value: TrialCategory; label: string }[] = [
  { value: "hourly", label: "Paid by the hour or day" },
  { value: "staff", label: "Staff" },
  { value: "supervisor", label: "Manager, supervisor or technician" },
];

export const categoryLabel = (v: TrialCategory) => CATEGORIES.find((x) => x.value === v)?.label ?? v;

/** The trial fields of the employee dialog's draft, as typed. */
export type TrialDraft = {
  startDate: string;
  category: TrialCategory | typeof NO_CATEGORY;
  trialEnd: string;
  renewed: boolean;
  trialRenewedOn: string;
  trialExtensionDays: string;
};

const extensionOf = (d: TrialDraft) => Number(d.trialExtensionDays.trim() || 0);

/** The latest end the Labour Code allows for this draft, or null without a category or start date. */
export function trialLimit(d: TrialDraft): string | null {
  if (d.category === NO_CATEGORY || !d.startDate) return null;
  const extension = extensionOf(d);
  return latestTrialEnd(d.startDate, d.category, { renewed: d.renewed, extensionDays: Number.isFinite(extension) ? extension : 0 });
}

const DRIVERS = ["startDate", "category", "renewed", "trialExtensionDays"] as const;

/**
 * After HR changes the category, start date, renewal or extension: fills the trial end with the
 * legal maximum when it was empty or still the previous automatic value. A date HR picked stays.
 * An empty end is only filled while a trial could still be running (even after one renewal), so a
 * recent back-dated hire gets the date but setting the category of someone hired years ago
 * doesn't invent a trial for them.
 */
export function withAutoTrialEnd<T extends TrialDraft>(prev: T, next: T, today: string): T {
  if (!DRIVERS.some((k) => prev[k] !== next[k]) || prev.trialEnd !== next.trialEnd) return next;
  const limit = trialLimit(next);
  if (!limit) return next;
  const auto = trialLimit(prev);
  if ((auto && next.trialEnd === auto) || (!next.trialEnd && trialLimit({ ...next, renewed: true })! >= today)) return { ...next, trialEnd: limit };
  return next;
}

/**
 * What's wrong with the trial fields, if anything. `savedTrialEnd` is the end on file: an
 * employee saved before categories existed keeps saving without one until the end changes.
 */
export function trialProblems(d: TrialDraft & { contractEnd?: string }, savedTrialEnd = "") {
  const category = d.category === NO_CATEGORY ? null : d.category;
  const extension = extensionOf(d);
  const lengthDays = category && d.startDate ? trialLengthDays(d.startDate, category) : null;
  const limit = trialLimit(d);
  const firstEnd = category && d.startDate ? latestTrialEnd(d.startDate, category, { extensionDays: extension }) : null;
  return {
    category:
      !category && d.trialEnd && (d.trialEnd !== savedTrialEnd || d.renewed || extension > 0) ? "Choose a category to check the trial length" : null,
    trialEnd: !d.trialEnd
      ? null
      : d.trialEnd < d.startDate
        ? "The trial can't end before the start date."
        : d.contractEnd && d.trialEnd > d.contractEnd
          ? "The trial can't end after the contract."
          : limit && d.trialEnd > limit
            ? `Latest allowed: ${formatLong(limit)} (art. 49)`
            : null,
    trialRenewedOn: !d.trialEnd || !d.renewed
      ? null
      : !d.trialRenewedOn
        ? "Enter the day the renewal was signed."
        : d.trialRenewedOn < d.startDate
          ? "The renewal can't be before the start date."
          : firstEnd && d.trialRenewedOn > firstEnd
            ? `Sign it by ${formatLong(firstEnd)}, the end of the first trial (art. 51)`
            : null,
    trialExtensionDays: !d.trialEnd || !d.trialExtensionDays.trim()
      ? null
      : !Number.isInteger(extension) || extension < 0
        ? "Whole days, 0 or more."
        : lengthDays !== null && extension > lengthDays
          ? `At most ${lengthDays} days, the length of the trial (art. 50)`
          : null,
  };
}
