import type { Metadata } from "next";
import { LeavePolicyPage } from "@/components/pages/admin/policies/leave-policy-page";

export const metadata: Metadata = { title: "Leave policy" };

export default function Page() {
  return <LeavePolicyPage />;
}
