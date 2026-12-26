import type { Metadata } from "next";
import { Page } from "@/components/page";
import { StreakPanel } from "@/components/streak";
import { SavingsForecast } from "./forecast";
import { PiggyBanks } from "./piggy-banks";

export const metadata: Metadata = { title: "Savings" };

export default function SavingsPage() {
  return (
    <Page title="Savings">
      <div className="space-y-12">
        <StreakPanel />
        <SavingsForecast />
        <PiggyBanks />
      </div>
    </Page>
  );
}
