import type { Metadata } from "next";
import { PiggyBank } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Page } from "@/components/page";

export const metadata: Metadata = { title: "Savings" };

export default function SavingsPage() {
  return (
    <Page title="Savings">
      <EmptyState icon={PiggyBank} title="No piggy banks yet">
        Savings goals and your no-takeout streak will live here.
      </EmptyState>
    </Page>
  );
}
