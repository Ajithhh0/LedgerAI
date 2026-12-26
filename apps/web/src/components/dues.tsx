"use client";

import type { CardBill, Due } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { useEntrySheet } from "@/components/entry-sheet";
import { useQueued } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { api, unwrap } from "@/lib/api";
import { dayLabel, shortDate, todayIn } from "@/lib/dates";
import { accountsQuery, budgetQuery, meQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** What is due up to a date, leaving out what was just marked paid on this device. */
export function useDues(until?: string): Due[] {
  const { data: budget } = useQuery(budgetQuery);
  const queued = useQueued();
  const paid = new Set(
    queued
      .filter((item) => !item.error && item.change?.type !== "delete")
      .map(({ entry }) => `${entry.commitment_id} ${entry.due_on}`),
  );
  return (budget?.dues ?? []).filter(
    (due) => (!until || due.due_on <= until) && !paid.has(`${due.commitment_id} ${due.due_on}`),
  );
}

/** Unpaid card bills, up to a date if given. */
export function useCardBills(until?: string): CardBill[] {
  const { data: budget } = useQuery(budgetQuery);
  return (budget?.card_bills ?? []).filter((bill) => !until || bill.due_on <= until);
}

export function CardBillList({
  bills,
  onEdit,
}: {
  bills: CardBill[];
  /** Offered on bills typed by hand. */
  onEdit?: (bill: CardBill) => void;
}) {
  const showEntry = useEntrySheet();
  const { data: accounts } = useQuery(accountsQuery);
  const { money } = useMoney();
  const bank = accounts?.find(({ kind, archived }) => kind === "bank" && !archived);
  return (
    <ul className="divide-y">
      {bills.map((bill) => (
        <li
          key={bill.account_id}
          className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1 py-3"
        >
          <div className="min-w-32 flex-1">
            <p className="font-medium">{bill.name} bill</p>
            <p
              className={cn(
                "text-sm text-muted-foreground",
                bill.overdue && "font-medium text-destructive",
              )}
            >
              {bill.overdue ? "Overdue since" : "Pay in full by"} {shortDate(bill.due_on)}
            </p>
          </div>
          <span className="font-medium tabular-nums">{money(bill.left)}</span>
          <div className="ml-auto flex gap-1">
            {onEdit && bill.typed && (
              <Button
                variant="ghost"
                size="lg"
                aria-label={`Change ${bill.name} bill`}
                onClick={() => onEdit(bill)}
              >
                Change
              </Button>
            )}
            <Button
              variant="outline"
              size="lg"
              aria-label={`Mark ${bill.name} bill as paid`}
              onClick={() =>
                showEntry({
                  preset: {
                    kind: "transfer",
                    amount: bill.left,
                    account_id: bank?.id,
                    to_account_id: bill.account_id,
                  },
                })
              }
            >
              Paid
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function DueList({ dues, canSkip }: { dues: Due[]; canSkip?: boolean }) {
  const showEntry = useEntrySheet();
  const { data: user } = useQuery(meQuery);
  const { money } = useMoney();
  const today = todayIn(user?.timezone ?? "Asia/Kolkata");
  const skip = useLedgerMutation(
    (due: Due) =>
      unwrap(
        api.POST("/api/v1/commitments/{commitment_id}/skip", {
          params: { path: { commitment_id: due.commitment_id } },
          body: { due_on: due.due_on },
        }),
      ),
    { done: "Skipped this time" },
  );

  return (
    <>
      <ul className="divide-y">
        {dues.map((due) => (
          <li
            key={`${due.commitment_id} ${due.due_on}`}
            className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1 py-3"
          >
            <div className="min-w-32 flex-1">
              <p className="font-medium">{due.name}</p>
              <p
                className={cn(
                  "text-sm text-muted-foreground",
                  due.overdue && due.kind !== "income" && "font-medium text-destructive",
                )}
              >
                {due.overdue && (due.kind === "income" ? "Expected " : "Overdue since ")}
                {due.overdue ? shortDate(due.due_on) : dayLabel(due.due_on, today)}
              </p>
            </div>
            <span className="font-medium tabular-nums">{money(due.amount)}</span>
            <div className="ml-auto flex gap-1">
              {canSkip && due.kind !== "emi" && (
                <Button
                  variant="ghost"
                  size="lg"
                  disabled={skip.isPending}
                  onClick={() => skip.mutate(due)}
                  aria-label={`Skip ${due.name} this time`}
                >
                  Skip
                </Button>
              )}
              <Button
                variant="outline"
                size="lg"
                aria-label={`Mark ${due.name} as ${due.kind === "income" ? "received" : "paid"}`}
                onClick={() =>
                  showEntry({
                    preset: {
                      kind: due.kind === "income" ? "income" : "expense",
                      amount: due.amount,
                      account_id: due.account_id,
                      category_id: due.category_id,
                      commitment_id: due.commitment_id,
                      due_on: due.due_on,
                    },
                  })
                }
              >
                {due.kind === "income" ? "Received" : "Paid"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {skip.error && (
        <p role="alert" className="text-destructive">
          {skip.error.message}
        </p>
      )}
    </>
  );
}
