import type { Metadata } from "next";
import { Page } from "@/components/page";
import { ActivityList } from "./activity-list";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <Page title="Activity">
      <ActivityList />
    </Page>
  );
}
