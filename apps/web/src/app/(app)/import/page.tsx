import type { Metadata } from "next";
import { Page } from "@/components/page";
import { StatementImport } from "./statement-import";

export const metadata: Metadata = { title: "Import a statement" };

export default function ImportPage() {
  return (
    <Page title="Import a statement">
      <StatementImport />
    </Page>
  );
}
