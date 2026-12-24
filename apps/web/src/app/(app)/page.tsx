"use client";

import { useQuery } from "@tanstack/react-query";
import { Wallet } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Page } from "@/components/page";
import { meQuery } from "@/lib/api";

export default function TodayPage() {
  const { data: user } = useQuery(meQuery);
  return (
    <Page title={`Hello, ${user?.display_name ?? ""}`}>
      <EmptyState icon={Wallet} title="No accounts yet">
        Once you can add your bank account and cards, this page will show what is safe to spend
        today.
      </EmptyState>
    </Page>
  );
}
