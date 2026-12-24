import type { Metadata } from "next";
import { Page } from "@/components/page";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <Page title="Settings">
      <SettingsForm />
    </Page>
  );
}
