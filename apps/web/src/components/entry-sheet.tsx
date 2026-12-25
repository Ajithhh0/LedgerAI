"use client";

import type { Transaction, TransactionInput } from "@budget/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { CheckRow, Choice } from "@/components/choice";
import { accountIcons, categoryIcon } from "@/components/icons";
import { Sheet } from "@/components/sheet";
import { useQueued, useSync } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, unwrap } from "@/lib/api";
import { shortDate, todayIn } from "@/lib/dates";
import { currencySymbol, formatMoney, moneyToInput, parseMoney } from "@/lib/money";
import { accountsQuery, budgetQuery, categoriesQuery, meQuery, refreshLedger } from "@/lib/queries";
import { changeQueued, enqueue } from "@/lib/queue";
import { cn } from "@/lib/utils";

type EntryFields = Pick<
  Transaction | TransactionInput,
  | "amount"
  | "occurred_on"
  | "note"
  | "account_id"
  | "category_id"
  | "to_account_id"
  | "commitment_id"
  | "due_on"
> & { kind: TransactionInput["kind"] };

/** An existing entry to edit. */
export interface EntryTarget {
  entry: EntryFields & { id: string };
  /** The id in the local queue, if it hasn't reached the server. */
  queuedId?: string;
}

interface SheetRequest {
  target?: EntryTarget;
  /** Starting values for a new entry. */
  preset?: Partial<EntryFields>;
}

const EntrySheetContext = createContext<(request: SheetRequest) => void>(() => {});
export const useEntrySheet = () => useContext(EntrySheetContext);

/** Beside the heading on wide screens, within thumb's reach on phones. */
export function AddEntryButton() {
  const showEntry = useEntrySheet();
  return (
    <Button
      size="lg"
      onClick={() => showEntry({})}
      className="fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-10 size-14 rounded-full p-0 text-base shadow-lg shadow-primary/25 md:static md:h-11 md:w-auto md:px-5 md:shadow-none"
    >
      <Plus className="size-6 md:size-5" aria-hidden />
      <span className="sr-only md:not-sr-only">Add entry</span>
    </Button>
  );
}

export function EntrySheetProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [{ target, preset }, setRequest] = useState<SheetRequest>({});
  // A new key per opening gives each entry a fresh form.
  const [opening, setOpening] = useState(0);
  const show = useCallback((request: SheetRequest) => {
    setRequest(request);
    setOpening((count) => count + 1);
    setOpen(true);
  }, []);
  const close = () => setOpen(false);

  return (
    <EntrySheetContext value={show}>
      {children}
      <Sheet open={open} onClose={close} title={target ? "Edit entry" : "Add entry"}>
        <EntryForm key={opening} target={target} preset={preset} onDone={close} />
      </Sheet>
    </EntrySheetContext>
  );
}

const KINDS = [
  { value: "expense", label: "Spent" },
  { value: "income", label: "Received" },
  { value: "transfer", label: "Moved" },
] as const;

const LAST_ACCOUNT = "last-account";

/** Applies a change to an entry wherever it currently is: still on this device, or saved. */
async function applyChange(
  target: EntryTarget,
  change: { type: "replace"; entry: TransactionInput } | { type: "delete" },
) {
  if (target.queuedId && (await changeQueued(target.queuedId, change))) return;
  const params = { path: { transaction_id: target.entry.id } };
  if (change.type === "replace") {
    const body = change.entry;
    await unwrap(api.POST("/api/v1/transactions/{transaction_id}/replace", { params, body }));
  } else {
    const body = { id: crypto.randomUUID() };
    await unwrap(api.POST("/api/v1/transactions/{transaction_id}/reverse", { params, body }));
  }
}

function EntryForm({ target, preset, onDone }: SheetRequest & { onDone: () => void }) {
  const client = useQueryClient();
  const sync = useSync();
  const { data: user } = useQuery(meQuery);
  const { data: accounts = [] } = useQuery(accountsQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: budget } = useQuery(budgetQuery);
  const queued = useQueued();
  const initial: Partial<EntryFields> | undefined = target?.entry ?? preset;
  const currency = user?.currency ?? "INR";
  const today = todayIn(user?.timezone ?? "Asia/Kolkata");

  // Closed accounts stay available on the entries that already use them.
  const usable = accounts.filter(
    ({ id, archived }) => !archived || id === initial?.account_id || id === initial?.to_account_id,
  );

  // One id for this form, so pressing save again after a lost answer is still one entry.
  const [id] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<TransactionInput["kind"]>(initial?.kind ?? "expense");
  const [amountText, setAmountText] = useState(
    initial?.amount ? moneyToInput(initial.amount, currency) : "",
  );
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? undefined);
  const [chosenAccount, setAccountId] = useState(
    () => initial?.account_id ?? localStorage.getItem(LAST_ACCOUNT) ?? undefined,
  );
  const [toAccountId, setToAccountId] = useState(initial?.to_account_id ?? undefined);
  const [date, setDate] = useState(initial?.occurred_on ?? today);
  const [note, setNote] = useState(initial?.note ?? "");
  const [settles, setSettles] = useState(
    initial?.commitment_id && initial.due_on
      ? { commitment_id: initial.commitment_id, due_on: initial.due_on }
      : undefined,
  );
  const [problem, setProblem] = useState<string>();

  const accountId = (usable.find(({ id }) => id === chosenAccount) ?? usable[0])?.id;
  const amount = parseMoney(amountText, currency);

  // Planned payments this entry could be, so a bill is never held back after it's paid.
  const seen = new Set<string>();
  const plans = (budget?.dues ?? []).filter((due) => {
    const fits = due.category_id === categoryId && (due.kind === "income") === (kind === "income");
    // Dues come in date order, so this keeps the earliest of each.
    if (!fits || seen.has(due.commitment_id)) return false;
    seen.add(due.commitment_id);
    return true;
  });
  const alreadySettles =
    target && initial?.commitment_id && categoryId === initial.category_id
      ? initial.commitment_id
      : undefined;
  const settlement =
    settles && (settles.commitment_id === alreadySettles || seen.has(settles.commitment_id))
      ? settles
      : undefined;

  const save = useMutation({
    networkMode: "always", // saving works offline
    mutationFn: async (entry: TransactionInput) => {
      if (target) await applyChange(target, { type: "replace", entry });
      else if (user) await enqueue(user.id, entry);
    },
    onSuccess: (_, entry) => {
      localStorage.setItem(LAST_ACCOUNT, entry.account_id);
      toast.success(`${target ? "Updated" : "Added"} ${formatMoney(entry.amount, currency)}`);
      onDone();
      void sync().then(() => target && refreshLedger(client));
    },
  });
  const remove = useMutation({
    networkMode: "always",
    mutationFn: () => applyChange(target!, { type: "delete" }),
    onSuccess: () => {
      toast.success("Entry deleted");
      onDone();
      void sync().then(() => refreshLedger(client));
    },
  });

  if (!accountId) {
    return (
      <div className="space-y-4">
        <p className="text-muted-foreground">
          Add your bank account, card or cash first, so there is something to spend from.
        </p>
        <Button size="lg" asChild>
          <Link href="/accounts" onClick={onDone}>
            Add an account
          </Link>
        </Button>
      </div>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const missing =
      !amount || amount < 0
        ? "Enter an amount."
        : kind === "transfer"
          ? !toAccountId || toAccountId === accountId
            ? "Choose which account it went to."
            : undefined
          : !categoryId
            ? "Choose a category."
            : undefined;
    setProblem(missing);
    if (missing || !amount) return;
    save.mutate({
      id,
      kind,
      amount,
      occurred_on: date,
      note: note.trim(),
      account_id: accountId,
      category_id: kind === "transfer" ? null : categoryId,
      to_account_id: kind === "transfer" ? toAccountId : null,
      commitment_id: settlement?.commitment_id ?? null,
      due_on: settlement?.due_on ?? null,
    });
  };

  const limit = budget?.limits.find((item) => item.category_id === categoryId);
  let limitLeft: number | undefined;
  if (kind === "expense" && limit && date.slice(0, 7) === budget?.today.slice(0, 7)) {
    const inThisLimit = (entry: EntryFields) =>
      entry.kind === "expense" &&
      entry.category_id === categoryId &&
      entry.occurred_on.slice(0, 7) === date.slice(0, 7);
    const waiting = queued
      .filter((item) => !item.error && item.id !== target?.queuedId)
      .map((item) => (item.change?.type === "replace" ? item.change.entry : item.entry))
      .filter(inThisLimit)
      .reduce((sum, entry) => sum + entry.amount, 0);
    // The version being edited is already counted in what was spent.
    const own = target && !target.queuedId && inThisLimit(target.entry) ? target.entry.amount : 0;
    limitLeft = limit.amount - limit.spent - waiting + own;
  }
  const overBy = limitLeft === undefined ? 0 : (amount ?? 0) - limitLeft;

  const accountOptions = usable.map(({ id, name, kind }) => ({
    value: id,
    label: name,
    icon: accountIcons[kind],
  }));
  const busy = save.isPending || remove.isPending;
  const error = problem ?? save.error?.message ?? remove.error?.message;

  return (
    <form onSubmit={submit} className="space-y-6">
      <Choice
        label="Type"
        options={[...KINDS]}
        value={kind}
        onChange={(next) => {
          setKind(next);
          setCategoryId(undefined);
          setSettles(undefined);
        }}
      />
      <div>
        <Label htmlFor="amount" className="mb-2">
          Amount
        </Label>
        <div className="flex items-baseline gap-2 border-b-2 border-input transition-colors focus-within:border-primary">
          <span className="text-3xl text-muted-foreground" aria-hidden>
            {currencySymbol(currency)}
          </span>
          <input
            id="amount"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            autoFocus={!target && !preset}
            className="w-full min-w-0 bg-transparent py-1 text-5xl font-semibold tracking-tight tabular-nums outline-none placeholder:text-muted-foreground/40"
          />
        </div>
      </div>
      {kind !== "transfer" && (
        <Choice
          label="Category"
          options={categories
            .filter(
              (category) =>
                category.kind === kind ||
                // Being paid back for something: money in, against a spending category.
                (kind === "income" && category.id === initial?.category_id),
            )
            .map(({ id, name, key }) => ({ value: id, label: name, icon: categoryIcon(key) }))}
          value={categoryId}
          onChange={setCategoryId}
        />
      )}
      {limit && limitLeft !== undefined && (
        <p
          role="status"
          className={cn(
            "rounded-xl bg-secondary px-4 py-3 text-secondary-foreground",
            overBy > 0 && "bg-destructive/10 font-medium text-destructive",
          )}
        >
          {overBy > 0
            ? `This puts you ${formatMoney(overBy, currency)} over your ${formatMoney(limit.amount, currency)} budget this month.`
            : `${formatMoney(limitLeft, currency)} left of ${formatMoney(limit.amount, currency)} this month.`}
        </p>
      )}
      {alreadySettles && !seen.has(alreadySettles) && (
        <CheckRow checked={!!settlement} onChange={(on) => setSettles(on ? settles : undefined)}>
          Counts as a planned payment
        </CheckRow>
      )}
      {plans.map((due) => (
        <CheckRow
          key={due.commitment_id}
          checked={settlement?.commitment_id === due.commitment_id}
          onChange={(on) =>
            setSettles(on ? { commitment_id: due.commitment_id, due_on: due.due_on } : undefined)
          }
        >
          This is {due.name}, due {shortDate(due.due_on)}
        </CheckRow>
      ))}
      <Choice
        label={{ expense: "Paid from", income: "Received in", transfer: "From" }[kind]}
        options={accountOptions}
        value={accountId}
        onChange={setAccountId}
      />
      {kind === "transfer" && (
        <Choice
          label="To"
          options={accountOptions.filter(({ value }) => value !== accountId)}
          value={toAccountId}
          onChange={setToAccountId}
        />
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="date">Date</Label>
          <Input
            id="date"
            type="date"
            value={date}
            max={today}
            onChange={(event) => setDate(event.target.value)}
            className="appearance-none"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="note">Note (optional)</Label>
          <Input
            id="note"
            value={note}
            maxLength={200}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>
      </div>
      <div className="sticky bottom-0 -mx-4 flex flex-wrap gap-3 border-t bg-background px-4 py-3 md:-mx-6 md:px-6">
        {/* Beside the button, so it's seen wherever the form is scrolled to. */}
        {error && (
          <p role="alert" className="w-full text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="flex-1" disabled={busy}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
        {target && (
          <Button
            type="button"
            variant="destructive"
            size="lg"
            onClick={() => remove.mutate()}
            disabled={busy}
          >
            {remove.isPending ? "Deleting…" : "Delete"}
          </Button>
        )}
      </div>
    </form>
  );
}
