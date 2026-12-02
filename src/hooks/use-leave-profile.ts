"use client";

import { useMemo } from "react";
import { dependentChildCount } from "@/lib/labour-code";
import type { LeaveProfile } from "@/lib/leave";
import { ME } from "@/lib/team";
import { useAppStore } from "@/stores/app-store";

/**
 * The signed-in user's facts for their own leave balance: start date and birthday from their
 * profile (the same overlay as `employees()`), and sex and approved children from their HR file (for the young-mother bonus), so
 * their own screens show the same balance as the admin view.
 */
export function useLeaveProfile(): LeaveProfile {
  const startDate = useAppStore((s) => s.profile.startDate);
  const sex = useAppStore((s) => s.team.find((e) => e.id === ME)?.sex);
  const birthDate = useAppStore((s) => s.profile.birthday || undefined);
  const children = useAppStore((s) => dependentChildCount(s.dependents, ME));
  return useMemo(() => ({ startDate, sex, birthDate, children }), [startDate, sex, birthDate, children]);
}
