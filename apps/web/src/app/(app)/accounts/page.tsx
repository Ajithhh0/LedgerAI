import type { Metadata } from "next";
import { Page } from "@/components/page";
import { AccountList } from "./account-list";

export const metadata: Metadata = { title: "Accounts" };

export default function AccountsPage() {
  return (
    <Page title="Accounts">
      <AccountList />
    </Page>
  );
}
