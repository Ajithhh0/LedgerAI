"use client";

import type { Account, StatementLine, StatementPreview } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { CheckRow } from "@/components/choice";
import { Field, FormActions, TextField } from "@/components/form";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { api, unwrap } from "@/lib/api";
import { shortDate } from "@/lib/dates";
import { accountsQuery, categoriesQuery, peopleQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { groupLines, placeFields, suggestedPlace, type Group, type Place } from "./groups";
import { useSuggestions } from "./suggestions";

export const NEW_ACCOUNT = "new";

const count = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;

function PlaceSelect({
  id,
  label,
  moneyIn,
  value,
  accounts,
  onChange,
}: {
  id: string;
  label: string;
  moneyIn: boolean;
  /** Undefined when the lines it stands for differ. */
  value: Place | undefined;
  accounts: Account[];
  onChange: (place: Place) => void;
}) {
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: everyone = [] } = useQuery(peopleQuery);
  const people = everyone.filter(({ archived }) => !archived);
  const options = (kind: "expense" | "income", prefix = "") =>
    categories
      .filter((category) => category.kind === kind)
      .map((category) => (
        <option key={category.id} value={`category:${category.id}`}>
          {prefix + category.name}
        </option>
      ));
  return (
    <NativeSelect
      id={id}
      aria-label={label}
      aria-invalid={value === ""}
      value={value ?? "mixed"}
      onChange={(event) => onChange(event.target.value as Place)}
    >
      <option value="" disabled>
        What was it for?
      </option>
      {value === undefined && (
        <option value="mixed" disabled>
          Different for each
        </option>
      )}
      {moneyIn ? (
        <>
          <optgroup label="Income">{options("income")}</optgroup>
          <optgroup label="Someone paid you back">{options("expense", "Paid back: ")}</optgroup>
        </>
      ) : (
        <optgroup label="Spending">{options("expense")}</optgroup>
      )}
      {people.length > 0 && (
        <optgroup label="Settling up">
          {people.map((person) => (
            <option key={person.id} value={`account:${person.id}`}>
              {moneyIn ? `${person.name} paid you` : `You paid ${person.name}`}
            </option>
          ))}
        </optgroup>
      )}
      {accounts.length > 0 && (
        <optgroup label="Between your own accounts">
          {accounts.map((account) => (
            <option key={account.id} value={`account:${account.id}`}>
              {moneyIn ? "From" : "To"} {account.name}
            </option>
          ))}
        </optgroup>
      )}
    </NativeSelect>
  );
}

export function Review({
  upload,
  preview,
  onCompare,
  onBack,
}: {
  upload: { file: string; password: string };
  preview: StatementPreview;
  onCompare: (accountId: string) => void;
  onBack: () => void;
}) {
  const router = useRouter();
  const { money } = useMoney();
  const { data: accounts = [] } = useQuery(accountsQuery);
  const isCard = preview.account_kind === "card";
  const sameKind = accounts.filter(({ kind }) => kind === preview.account_kind);
  const others = accounts.filter(({ id, archived }) => !archived && id !== preview.account_id);

  const [newId] = useState(() => crypto.randomUUID());
  const [newName, setNewName] = useState(`${preview.issuer} ${preview.digits}`);
  const [skipped, setSkipped] = useState(
    () => new Set(preview.lines.filter((l) => l.status === "entered").map((l) => l.index)),
  );
  const [unlinked, setUnlinked] = useState(() => new Set<number>());
  const [chosen, setChosen] = useState<Record<number, Place>>({});
  const [problem, setProblem] = useState<string>();

  const open = preview.lines.filter((line) => line.status !== "imported");
  const included = open.filter((line) => !skipped.has(line.index));
  const twice = included.filter(({ status }) => status === "entered").length;
  const placeOf = (line: StatementLine) => chosen[line.index] ?? suggestedPlace(line);

  // Sorted by what was suggested, not chosen, so nothing jumps away while it's being answered.
  const groups = groupLines(open);
  const entered = groups.filter(({ lines }) => lines[0].status === "entered");
  const fresh = groups.filter(({ lines }) => lines[0].status === "new");
  const asks = fresh.filter(({ lines }) => lines.some((line) => !suggestedPlace(line)));
  const sorted = fresh.filter((group) => !asks.includes(group));
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { suggested, isThinking } = useSuggestions(
    asks.filter(({ moneyIn }) => !moneyIn).map(({ name }) => name),
  );
  const unanswered = groups.filter(({ lines }) =>
    lines.some((line) => !skipped.has(line.index) && !placeOf(line)),
  );

  const save = useLedgerMutation(
    () =>
      unwrap(
        api.POST("/api/v1/statements/import", {
          body: {
            ...upload,
            account_id: preview.account_id ?? newId,
            new_account_name: preview.account_id ? null : newName,
            lines: included.map((line) => ({
              index: line.index,
              ...placeFields(placeOf(line)),
              ...(isLinked(line) && {
                commitment_id: line.settles?.commitment_id,
                due_on: line.settles?.due_on,
              }),
            })),
          },
        }),
      ),
    {
      done: included.length ? `Imported ${count(included.length)}` : "Statement saved",
      onDone: () => router.push(included.length ? "/activity" : "/budget"),
    },
  );
  const isLinked = (line: StatementLine) =>
    line.settles && !unlinked.has(line.index) && placeOf(line).startsWith("category:");

  const choose = (lines: StatementLine[], place: Place) => {
    setChosen((now) => ({ ...now, ...Object.fromEntries(lines.map((l) => [l.index, place])) }));
    setProblem(undefined);
  };
  const include = (lines: StatementLine[], isIn: boolean) =>
    setSkipped((now) => {
      const next = new Set(now);
      for (const { index } of lines) {
        if (isIn) next.delete(index);
        else next.add(index);
      }
      return next;
    });
  const link = (index: number, on: boolean) =>
    setUnlinked((now) => {
      const next = new Set(now);
      if (on) next.delete(index);
      else next.add(index);
      return next;
    });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const [first] = unanswered;
    setProblem(first && `Choose what ${first.name} was for, or leave it out.`);
    if (first) document.getElementById(`place-${first.lines[0].index}`)?.focus();
    else save.mutate();
  };

  const row = (group: Group) => {
    const { lines, name, moneyIn } = group;
    const [line] = lines;
    const inCount = lines.filter(({ index }) => !skipped.has(index)).length;
    const places = new Set(lines.map(placeOf));
    const isIn = inCount > 0;
    const idea =
      !moneyIn &&
      lines.every((each) => !placeOf(each)) &&
      categories.find(({ id }) => id === suggested.get(name));
    return (
      <li key={group.key} className="grid gap-x-6 gap-y-3 py-4 sm:grid-cols-[1fr_14rem]">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={isIn}
            ref={(box) => {
              if (box) box.indeterminate = isIn && inCount < lines.length;
            }}
            onChange={(event) => include(lines, event.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-primary"
          />
          <span className={cn("min-w-0 flex-1", !isIn && "text-muted-foreground")}>
            <span className="block font-medium break-words">{name}</span>
            <span className="block text-sm text-muted-foreground">
              {lines.length > 1 ? `${lines.length} times` : shortDate(line.occurred_on)}
            </span>
          </span>
          <span className={cn("font-medium tabular-nums", !isIn && "line-through")}>
            {moneyIn && "+"}
            {money(group.total)}
          </span>
        </label>
        {line.entered_as && (
          <p
            className={cn(
              "pl-8 text-sm text-muted-foreground sm:col-span-2",
              isIn && "font-medium text-destructive",
            )}
          >
            {isIn && "This adds it a second time. "}
            You have {line.entered_as.note || "an entry of this amount"} on{" "}
            {shortDate(line.entered_as.occurred_on)}.
          </p>
        )}
        {isIn && (
          <div className="space-y-2">
            <PlaceSelect
              id={`place-${line.index}`}
              label={`Category for ${name}`}
              moneyIn={moneyIn}
              value={places.size === 1 ? placeOf(line) : undefined}
              accounts={others}
              onChange={(place) => choose(lines, place)}
            />
            {idea && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                aria-label={`Use ${idea.name} for ${name}`}
                onClick={() => choose(lines, `category:${idea.id}`)}
              >
                <Sparkles aria-hidden />
                {idea.name}?
              </Button>
            )}
          </div>
        )}
        {isIn && line.settles && placeOf(line).startsWith("category:") && (
          <div className="pl-8 sm:col-span-2">
            <CheckRow checked={!unlinked.has(line.index)} onChange={(on) => link(line.index, on)}>
              This is {line.settles.name}, due {shortDate(line.settles.due_on)}
            </CheckRow>
          </div>
        )}
        {lines.length > 1 && (
          <details className="pl-8 sm:col-span-2">
            <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-lg text-sm text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
              Answer one by one
            </summary>
            <ul className="space-y-3 pt-1">
              {lines.map((each) => {
                const day = shortDate(each.occurred_on);
                return (
                  <li key={each.index} className="grid gap-2 sm:grid-cols-[1fr_14rem] sm:gap-6">
                    <CheckRow
                      checked={!skipped.has(each.index)}
                      onChange={(on) => include([each], on)}
                    >
                      {day}, {money(each.amount)}
                    </CheckRow>
                    {!skipped.has(each.index) && (
                      <PlaceSelect
                        id={`one-${each.index}`}
                        label={`Category for ${name} on ${day}, ${money(each.amount)}`}
                        moneyIn={moneyIn}
                        value={placeOf(each)}
                        accounts={others}
                        onChange={(place) => choose([each], place)}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </li>
    );
  };
  const section = (title: string, hint: ReactNode, items: Group[]) =>
    items.length > 0 && (
      <section>
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        <p className="mt-1 max-w-prose text-muted-foreground">{hint}</p>
        <ul className="mt-2 divide-y">{items.map(row)}</ul>
      </section>
    );

  return (
    <form onSubmit={submit} className="space-y-10">
      <section className="rounded-2xl border bg-card p-5">
        <h2 className="text-lg font-medium">
          {preview.issuer} ending {preview.digits}, {shortDate(preview.statement_on)}
        </h2>
        <p className="mt-1 tabular-nums">
          {preview.bill
            ? `${money(preview.bill.total_due)} to pay by ${shortDate(preview.bill.due_on)}.`
            : isCard
              ? `${money(-preview.closing)} owed so far. There's no bill yet, so add it under Budget when it comes.`
              : `Balance ${money(preview.closing)}.`}
          {!!preview.bill?.later &&
            ` Another ${money(preview.bill.later)} is EMIs for later bills.`}
        </p>
        {!!preview.bill?.later && !preview.bill.loans && (
          <p className="mt-1">The EMIs couldn&apos;t be listed one by one, only their total.</p>
        )}
        <p className="mt-1 text-muted-foreground">
          Every line was read, and they add up to the bank&apos;s totals.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field id="statement-account" label={isCard ? "Card" : "Account"}>
            <NativeSelect
              id="statement-account"
              value={preview.account_id ?? NEW_ACCOUNT}
              disabled={save.isPending}
              onChange={(event) => onCompare(event.target.value)}
            >
              <option value={NEW_ACCOUNT}>{isCard ? "Add as a new card" : "Add as new"}</option>
              {sameKind.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {!preview.account_id && (
            <TextField
              id="statement-name"
              label={isCard ? "Card name" : "Account name"}
              value={newName}
              onValue={setNewName}
              maxLength={60}
              required
            />
          )}
        </div>
      </section>

      {open.length === 0 && (
        <p>
          You&apos;ve already imported everything in this statement.
          {preview.bill && " You can still update the card's bill and EMIs from it."}
        </p>
      )}
      {section(
        "What were these for?",
        <>
          Your answers are remembered for the next statement.{" "}
          <span role="status">
            {isThinking
              ? "The AI is looking at the names…"
              : suggested.size > 0 &&
                "The AI suggested some. Tap a suggestion to use it, but only if it's right."}
          </span>
        </>,
        asks,
      )}
      {section(
        "Check these",
        "Sorted by name and type of shop. Change any that are wrong.",
        sorted,
      )}
      {section(
        "Already added",
        "You have these, so they're left out. Only tick one if it was a separate payment.",
        entered,
      )}

      {twice > 0 && (
        <p role="status" className="font-medium text-destructive">
          {count(twice)} you ticked {twice === 1 ? "looks" : "look"} like ones you already have.
          Untick {twice === 1 ? "it" : "them"} unless you really paid twice.
        </p>
      )}
      {/* Not sticky: on phones the tab bar would cover it. */}
      <FormActions error={problem ?? save.error?.message} className="static">
        {(open.length > 0 || preview.bill) && (
          <Button type="submit" size="lg" className="flex-1" disabled={save.isPending}>
            {save.isPending
              ? "Importing…"
              : included.length
                ? `Import ${count(included.length)}`
                : preview.bill
                  ? "Update bill and EMIs"
                  : "Save without entries"}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={onBack}
          disabled={save.isPending}
        >
          Choose another file
        </Button>
      </FormActions>
    </form>
  );
}
