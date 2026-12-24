import type { Metadata } from "next";
import { ChartPie } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Page } from "@/components/page";

export const metadata: Metadata = { title: "Budget" };

export default function BudgetPage() {
  return (
    <Page title="Budget">
      <EmptyState icon={ChartPie} title="No budget yet">
        Bills, EMIs and category limits will be planned here.
      </EmptyState>
    </Page>
  );
}
