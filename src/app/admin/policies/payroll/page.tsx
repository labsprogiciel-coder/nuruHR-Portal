import type { Metadata } from "next";
import { PayrollPolicyPage } from "@/components/pages/admin/policies/payroll-policy-page";

export const metadata: Metadata = { title: "Payroll & tax policy" };

export default function Page() {
  return <PayrollPolicyPage />;
}
