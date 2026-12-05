import type { Metadata } from "next";
import { HolidaysPolicyPage } from "@/components/pages/admin/policies/holidays-page";

export const metadata: Metadata = { title: "Public holidays" };

export default function Page() {
  return <HolidaysPolicyPage />;
}
