import type { Metadata } from "next";
import { AddEntryButton } from "@/components/entry-sheet";
import { Page } from "@/components/page";
import { ActivityList } from "./activity-list";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <Page title="Activity" action={<AddEntryButton />}>
      <ActivityList />
    </Page>
  );
}
