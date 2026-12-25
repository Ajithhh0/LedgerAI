"use client";

import type { Person } from "@budget/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Camera, ChevronRight, PenLine } from "lucide-react";
import { useState, type FormEvent } from "react";
import { AddPerson } from "@/components/add-person";
import { EntryRow } from "@/components/entry-row";
import { useEntrySheet } from "@/components/entry-sheet";
import { TextField } from "@/components/form";
import { Sheet } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { useSheet } from "@/hooks/use-sheet";
import { api, unwrap } from "@/lib/api";
import { shrinkPhoto, toBase64 } from "@/lib/files";
import { peopleQuery, personHistoryQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

function StartSplit() {
  const showEntry = useEntrySheet();
  const scan = useMutation({
    gcTime: 0,
    mutationFn: async (file: File) => {
      const photo = await toBase64(await shrinkPhoto(file));
      return unwrap(api.POST("/api/v1/bills/scan", { body: { photo } }));
    },
    onSuccess: (bill) => showEntry({ split: { bill } }),
  });
  return (
    <section>
      <div className="grid grid-cols-2 gap-3">
        <label
          className={cn(
            "flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl bg-primary p-5 text-center font-medium text-primary-foreground transition-opacity hover:opacity-90 has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
            scan.isPending && "pointer-events-none opacity-70",
          )}
        >
          <Camera className="size-7" strokeWidth={1.5} aria-hidden />
          {scan.isPending ? "Reading the bill…" : "Scan a bill"}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={scan.isPending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = ""; // so the same photo can be chosen again
              if (file) scan.mutate(file);
            }}
          />
        </label>
        <button
          type="button"
          onClick={() => showEntry({ split: {} })}
          className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-2xl border bg-card p-5 font-medium transition-colors outline-none hover:bg-accent/60 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <PenLine className="size-7 text-primary" strokeWidth={1.5} aria-hidden />
          Enter by hand
        </button>
      </div>
      {scan.error && (
        <p role="alert" className="mt-3 text-destructive">
          {scan.error.message}
        </p>
      )}
      <p className="mt-3 max-w-prose text-sm text-muted-foreground">
        Bills are read on your own computer, and the photo isn&apos;t kept.
      </p>
    </section>
  );
}

function PersonDetails({ person, onDone }: { person: Person; onDone: () => void }) {
  const showEntry = useEntrySheet();
  const { data: history, error } = useQuery(personHistoryQuery(person.id));
  const [name, setName] = useState(person.name);
  const update = useLedgerMutation(
    (body: { name?: string; archived?: boolean }) =>
      unwrap(
        api.PATCH("/api/v1/people/{person_id}", {
          params: { path: { person_id: person.id } },
          body,
        }),
      ),
    { done: "Saved", onDone },
  );
  const rename = (event: FormEvent) => {
    event.preventDefault();
    update.mutate({ name });
  };
  return (
    <div className="space-y-8">
      <div>
        <Balance person={person} className="text-2xl font-semibold tracking-tight" />
        <Button
          size="lg"
          className="mt-4 w-full"
          onClick={() => {
            onDone();
            showEntry({ settle: { personId: person.id } });
          }}
        >
          {person.balance ? "Settle up" : "Record a payment"}
        </Button>
      </div>
      <section>
        <h3 className="mb-1 font-medium">Between you</h3>
        {error && <p role="alert">{error.message}</p>}
        {!history && !error && <Skeleton className="h-16 w-full rounded-xl" />}
        {history?.items.length === 0 && (
          <p className="text-muted-foreground">Nothing shared yet.</p>
        )}
        {/* Opening an entry replaces this sheet with the entry's own. */}
        <div onClick={onDone}>
          {history?.items.map((entry) => (
            <EntryRow key={entry.id} entry={entry} />
          ))}
        </div>
        {history?.next_cursor && (
          <p className="text-sm text-muted-foreground">Older ones are in Activity.</p>
        )}
      </section>
      <form onSubmit={rename} className="space-y-4 border-t pt-6">
        <TextField
          id="person-name"
          label="Name"
          value={name}
          maxLength={60}
          onValue={setName}
          required
        />
        {update.error && (
          <p role="alert" className="text-destructive">
            {update.error.message}
          </p>
        )}
        <div className="flex gap-3">
          <Button
            type="submit"
            variant="outline"
            size="lg"
            disabled={update.isPending || !name.trim() || name === person.name}
          >
            Save name
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={update.isPending}
            onClick={() => update.mutate({ archived: !person.archived })}
          >
            {person.archived ? "Bring back" : "Remove from list"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Balance({ person, className }: { person: Person; className?: string }) {
  const { money } = useMoney();
  const { balance, name } = person;
  if (!balance) return <p className={cn("text-muted-foreground", className)}>Settled up</p>;
  return (
    <p className={cn("tabular-nums", className)}>
      {balance > 0 ? `${name} owes you ${money(balance)}` : `You owe ${name} ${money(-balance)}`}
    </p>
  );
}

export function SplitBills() {
  const { money } = useMoney();
  const { data: people, error } = useQuery(peopleQuery);
  const sheet = useSheet<Person>();
  // The sheet keeps up with changes made while it's open.
  const shown = people?.find(({ id }) => id === sheet.item?.id) ?? sheet.item;
  const active = (people ?? []).filter(({ archived }) => !archived);
  const removed = (people ?? []).filter(({ archived }) => archived);
  const sum = (sign: number) =>
    active.reduce((total, { balance }) => total + Math.max(0, balance * sign), 0);

  const row = (person: Person) => (
    <li key={person.id}>
      <button
        type="button"
        onClick={() => sheet.show(person)}
        className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors outline-none hover:bg-accent/60 focus-visible:bg-accent"
      >
        <span className="min-w-0 flex-1 truncate font-medium">{person.name}</span>
        <span className="text-right tabular-nums">
          {person.balance ? (
            <>
              <span className={cn("font-medium", person.balance > 0 && "text-primary")}>
                {money(Math.abs(person.balance))}
              </span>
              <span className="block text-sm text-muted-foreground">
                {person.balance > 0 ? "owes you" : "you owe"}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">Settled up</span>
          )}
        </span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </button>
    </li>
  );
  const list = "divide-y overflow-hidden rounded-2xl border bg-card";

  return (
    <div className="space-y-10">
      <StartSplit />
      <section>
        <h2 className="mb-3 text-xl font-semibold tracking-tight">Who owes whom</h2>
        {!people && !error && <Skeleton className="h-32 w-full rounded-2xl" />}
        {error && !people && <p role="alert">{error.message}</p>}
        {people && (
          <>
            {active.length > 0 ? (
              <>
                <dl className="mb-4 grid grid-cols-2 gap-3 tabular-nums">
                  <div className="rounded-2xl bg-secondary p-4">
                    <dt className="text-sm">You&apos;re owed</dt>
                    <dd className="text-2xl font-semibold">{money(sum(1))}</dd>
                  </div>
                  <div className="rounded-2xl bg-secondary p-4">
                    <dt className="text-sm">You owe</dt>
                    <dd className="text-2xl font-semibold">{money(sum(-1))}</dd>
                  </div>
                </dl>
                <ul className={list}>{active.map(row)}</ul>
              </>
            ) : (
              <p className="text-muted-foreground">
                Add the people you share bills with, then split your first one.
              </p>
            )}
            <div className="mt-4">
              <AddPerson />
            </div>
          </>
        )}
      </section>
      {removed.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">Removed</h2>
          <ul className={`${list} opacity-70`}>{removed.map(row)}</ul>
        </section>
      )}
      <Sheet open={sheet.open} onClose={sheet.close} title={shown?.name ?? ""}>
        {shown && <PersonDetails key={sheet.key} person={shown} onDone={sheet.close} />}
      </Sheet>
    </div>
  );
}
