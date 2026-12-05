import type { Metadata } from "next";
import { PoliciesOverviewPage } from "@/components/pages/admin/policies/overview-page";

export const metadata: Metadata = { title: "Policies" };

export default function Page() {
  return <PoliciesOverviewPage />;
}
