import type { Metadata } from "next";
import { FileUp } from "lucide-react";
import Link from "next/link";
import { AddEntryButton } from "@/components/entry-sheet";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { ActivityList } from "./activity-list";

export const metadata: Metadata = { title: "Activity" };

export default function ActivityPage() {
  return (
    <Page
      title="Activity"
      action={
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="h-11" asChild>
            <Link href="/import">
              <FileUp aria-hidden />
              Import statement
            </Link>
          </Button>
          <AddEntryButton />
        </div>
      }
    >
      <ActivityList />
    </Page>
  );
}
