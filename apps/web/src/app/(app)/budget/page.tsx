import type { Metadata } from "next";
import { Page } from "@/components/page";
import { BudgetPlan } from "./budget-plan";

export const metadata: Metadata = { title: "Budget" };

export default function BudgetPage() {
  return (
    <Page title="Budget">
      <BudgetPlan />
    </Page>
  );
}
