import type { Metadata } from "next";
import { ReceiptText } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Page } from "@/components/page";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <Page title="Activity">
      <EmptyState icon={ReceiptText} title="Nothing recorded yet">
        Your expenses, income and transfers will be listed here.
      </EmptyState>
    </Page>
  );
}
