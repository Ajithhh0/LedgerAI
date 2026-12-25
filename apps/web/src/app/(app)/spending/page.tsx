import type { Metadata } from "next";
import { Page } from "@/components/page";
import { SpendingCharts } from "./spending-charts";

export const metadata: Metadata = { title: "Spending" };

export default function SpendingPage() {
  return (
    <Page title="Spending">
      <SpendingCharts />
    </Page>
  );
}
