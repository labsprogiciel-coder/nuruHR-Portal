import type { Metadata } from "next";
import { PolicyHistoryPage } from "@/components/pages/admin/policies/history-page";

export const metadata: Metadata = { title: "Policy history" };

export default function Page() {
  return <PolicyHistoryPage />;
}
