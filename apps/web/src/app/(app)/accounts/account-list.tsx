"use client";

import type { Account, MoneyKind } from "@budget/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Choice } from "@/components/choice";
import { accountIcons } from "@/components/icons";
import { Sheet } from "@/components/sheet";
import { useQueued } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api, unwrap } from "@/lib/api";
import { formatMoney, moneyToInput, parseMoney } from "@/lib/money";
import { accountsQuery, meQuery, refreshLedger } from "@/lib/queries";

const KINDS: { value: MoneyKind; label: string }[] = [
  { value: "bank", label: "Bank account" },
  { value: "card", label: "Credit card" },
  { value: "cash", label: "Cash" },
];

/** People think of a card as an amount owed; the ledger stores that as a negative balance. */
const flip = (kind: MoneyKind, minor: number) => (kind === "card" ? 0 - minor : minor);

function AccountForm({ account, onDone }: { account?: Account; onDone: () => void }) {
  const client = useQueryClient();
  const { data: user } = useQuery(meQuery);
  const currency = user?.currency ?? "INR";
  // Correcting a balance while entries for it are still waiting would count them twice.
  const waiting = useQueued().some(({ entry, change }) =>
    [entry, change?.type === "replace" ? change.entry : undefined].some(
      (e) => account && (e?.account_id === account.id || e?.to_account_id === account.id),
    ),
  );

  const [id] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<MoneyKind>(account?.kind ?? "bank");
  const [name, setName] = useState(account?.name ?? "");
  const startingBalance = account
    ? moneyToInput(flip(account.kind, account.balance), currency)
    : "";
  const [balanceText, setBalanceText] = useState(startingBalance);
  const [problem, setProblem] = useState<string>();

  const onSuccess = async (message: string) => {
    await refreshLedger(client);
    toast.success(message);
    onDone();
  };
  const save = useMutation({
    mutationFn: async (balance: number) => {
      if (!account) {
        await unwrap(api.POST("/api/v1/accounts", { body: { id, kind, name, balance } }));
        return;
      }
      const params = { path: { account_id: account.id } };
      if (name !== account.name || kind !== account.kind) {
        await unwrap(api.PATCH("/api/v1/accounts/{account_id}", { params, body: { name, kind } }));
      }
      // Becoming a card turns the same figure from money held into money owed.
      if (balance !== account.balance) {
        const body = { id, balance };
        await unwrap(api.POST("/api/v1/accounts/{account_id}/correct-balance", { params, body }));
      }
    },
    onSuccess: () => onSuccess(account ? "Account updated" : "Account added"),
  });
  const archive = useMutation({
    mutationFn: (archived: boolean) =>
      unwrap(
        api.PATCH("/api/v1/accounts/{account_id}", {
          params: { path: { account_id: account!.id } },
          body: { archived },
        }),
      ),
    onSuccess: ({ archived }) => onSuccess(archived ? "Account closed" : "Account reopened"),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const balance = parseMoney(balanceText || "0", currency);
    setProblem(balance === null ? "Enter the balance as a number." : undefined);
    if (balance !== null) save.mutate(flip(kind, balance));
  };
  const busy = save.isPending || archive.isPending;
  const error = problem ?? save.error?.message ?? archive.error?.message;

  return (
    <form onSubmit={submit} className="space-y-6">
      {!waiting && <Choice label="Type" options={KINDS} value={kind} onChange={setKind} />}
      <div className="space-y-2">
        <Label htmlFor="account-name">Name</Label>
        <Input
          id="account-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={{ bank: "Federal Bank", card: "SBI Octane", cash: "Wallet" }[kind]}
          maxLength={60}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="account-balance">
          {kind === "card" ? "Amount you owe now" : "Balance now"}
        </Label>
        <Input
          id="account-balance"
          value={balanceText}
          onChange={(event) => setBalanceText(event.target.value)}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          disabled={waiting}
          aria-describedby="balance-hint"
        />
        <p id="balance-hint" className="text-sm text-muted-foreground">
          {waiting
            ? "Entries for this account are waiting to sync. You can correct the balance after that."
            : account
              ? "If this doesn't match your bank, type the real figure. The difference is recorded as a correction, not as spending."
              : kind === "card"
                ? "The total outstanding, including what isn't billed yet."
                : "What your bank app or wallet shows right now."}
        </p>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <Button type="submit" size="lg" className="flex-1" disabled={busy}>
          {save.isPending ? "Saving…" : account ? "Save" : "Add account"}
        </Button>
        {account && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => archive.mutate(!account.archived)}
            disabled={busy}
          >
            {account.archived ? "Reopen" : "Close account"}
          </Button>
        )}
      </div>
    </form>
  );
}

export function AccountList() {
  const { data: user } = useQuery(meQuery);
  const { data: accounts, error } = useQuery(accountsQuery);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Account>();
  const [opening, setOpening] = useState(0);
  const show = (account?: Account) => {
    setEditing(account);
    setOpening((count) => count + 1);
    setOpen(true);
  };
  const close = () => setOpen(false);

  if (!accounts) {
    return error ? (
      <p role="alert">{error.message}</p>
    ) : (
      <Skeleton className="h-40 w-full rounded-2xl" />
    );
  }
  const row = (account: Account) => {
    const Icon = accountIcons[account.kind];
    const owed = account.kind === "card" && account.balance < 0;
    return (
      <li key={account.id}>
        <button
          type="button"
          onClick={() => show(account)}
          className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent"
        >
          <Icon className="size-5 shrink-0 text-primary" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0 flex-1 truncate font-medium">{account.name}</span>
          <span className="text-right tabular-nums">
            {formatMoney(owed ? -account.balance : account.balance, user?.currency ?? "INR")}
            {owed && <span className="block text-sm text-muted-foreground">owed</span>}
          </span>
        </button>
      </li>
    );
  };
  const active = accounts.filter(({ archived }) => !archived);
  const closed = accounts.filter(({ archived }) => archived);
  const list = "divide-y overflow-hidden rounded-2xl border bg-card";

  return (
    <div className="space-y-8">
      {active.length > 0 && <ul className={list}>{active.map(row)}</ul>}
      <Button size="lg" variant={active.length ? "outline" : "default"} onClick={() => show()}>
        Add bank, card or cash
      </Button>
      {closed.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">Closed</h2>
          <ul className={`${list} opacity-70`}>{closed.map(row)}</ul>
        </section>
      )}
      <Sheet open={open} onClose={close} title={editing ? editing.name : "Add an account"}>
        <AccountForm key={opening} account={editing} onDone={close} />
      </Sheet>
    </div>
  );
}
