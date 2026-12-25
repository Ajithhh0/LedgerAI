import type { Metadata } from "next";
import { Page } from "@/components/page";
import { SplitBills } from "./split-bills";

export const metadata: Metadata = { title: "Split" };

export default function SplitPage() {
  return (
    <Page title="Split bills">
      <SplitBills />
    </Page>
  );
}
