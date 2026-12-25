"use client";

import type { Transaction, TransactionInput } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { createElement } from "react";
import { useEntrySheet, type EntryTarget } from "@/components/entry-sheet";
import { categoryIcon, kindIcon } from "@/components/icons";
import type { QueuedEntry } from "@/lib/local-db";
import { formatMoney } from "@/lib/money";
import {
  accountsQuery,
  categoriesQuery,
  meQuery,
  peopleQuery,
  placeNamesQuery,
} from "@/lib/queries";
import { ownPart } from "@/lib/split";
import { cn } from "@/lib/utils";

const isEditable = (entry: Transaction | TransactionInput): entry is EntryTarget["entry"] =>
  entry.kind === "expense" || entry.kind === "income" || entry.kind === "transfer";

export function EntryRow({
  entry,
  queued,
}: {
  entry: Transaction | TransactionInput;
  queued?: QueuedEntry;
}) {
  const showEntry = useEntrySheet();
  const { data: user } = useQuery(meQuery);
  const { data: accounts } = useQuery(accountsQuery);
  const { data: categories } = useQuery(categoriesQuery);
  const { data: people } = useQuery(peopleQuery);
  const { data: places } = useQuery(placeNamesQuery);
  const title = places?.find(({ note }) => note === entry.note)?.name ?? entry.note;

  const personName = (id?: string | null) => people?.find((person) => person.id === id)?.name;
  const accountName = (id?: string | null) =>
    accounts?.find((a) => a.id === id)?.name ?? personName(id) ?? "Account";
  const payer = personName(entry.account_id);
  const payee = personName(entry.to_account_id);
  const category = categories?.find((c) => c.id === entry.category_id);
  const account = accountName(entry.account_id);
  const what = {
    expense: category?.name ?? (entry.shares?.length ? "Paid for others" : "Spent"),
    income: category?.name ?? "Received",
    transfer: payer
      ? `${payer} paid you`
      : payee
        ? `You paid ${payee}`
        : `Moved to ${accountName(entry.to_account_id)}`,
    opening: payer ? "Owed from before" : "Opening balance",
    adjustment: "Balance correction",
    reversal: "Cancelled",
  }[entry.kind];
  const icon = category ? categoryIcon(category.key) : kindIcon(entry.kind);
  const currency = user?.currency ?? "INR";
  const money = formatMoney(entry.amount, currency);
  // For money between people, the account is where it came from or went.
  const place =
    payer && entry.kind === "transfer"
      ? accountName(entry.to_account_id)
      : payer && entry.kind === "expense"
        ? `Paid by ${payer}`
        : account;
  const details = [
    entry.note && what,
    entry.shares?.length && `Your part ${formatMoney(ownPart(entry), currency)}`,
    place,
  ].filter(Boolean);

  const content = (
    <>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
        {createElement(icon, { className: "size-5", strokeWidth: 1.75, "aria-hidden": true })}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title || what}</span>
        <span
          className={cn(
            "block truncate text-sm text-muted-foreground",
            queued?.error && "whitespace-normal text-destructive",
          )}
        >
          {queued?.error ?? details.join(" · ")}
        </span>
      </span>
      <span className={cn("font-medium tabular-nums", entry.kind === "income" && "text-primary")}>
        {entry.kind === "income" ? `+${money}` : money}
      </span>
    </>
  );
  const layout = "flex min-h-16 w-full items-center gap-3 py-2 text-left";
  if (!isEditable(entry)) return <div className={layout}>{content}</div>;
  return (
    <button
      type="button"
      onClick={() => showEntry({ target: { entry, queuedId: queued?.id } })}
      className={cn(
        layout,
        "-mx-2 w-[calc(100%+1rem)] rounded-xl px-2 transition-colors outline-none hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50",
      )}
    >
      {content}
    </button>
  );
}

/** Waiting entries as the user last left them; ones they deleted are hidden. */
export function QueuedRows({ items }: { items: QueuedEntry[] }) {
  return items.map((item) => {
    if (item.change?.type === "delete") return null;
    return <EntryRow key={item.id} entry={item.change?.entry ?? item.entry} queued={item} />;
  });
}
