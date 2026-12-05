import type { Metadata } from "next";
import { PolicyReviewPage } from "@/components/pages/admin/policies/review-page";

export const metadata: Metadata = { title: "Review policy" };

export default function Page() {
  return <PolicyReviewPage />;
}
