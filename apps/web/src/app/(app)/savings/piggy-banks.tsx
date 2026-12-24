"use client";

import type { Budget, MoveSource, PiggyBank } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { PiggyBank as PiggyIcon, Plus } from "lucide-react";
import { motion } from "motion/react";
import { useState, type FormEvent } from "react";
import { useToday } from "@/components/allowance";
import { Choice } from "@/components/choice";
import { Field, FormActions, NumberField, TextField } from "@/components/form";
import { NativeSelect } from "@/components/native-select";
import { Sheet } from "@/components/sheet";
import { useQueued } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { useSheet } from "@/hooks/use-sheet";
import { api, unwrap } from "@/lib/api";
import { currencyDigits, moneyToInput, parseMoney } from "@/lib/money";
import { budgetQuery, piggyBanksQuery } from "@/lib/queries";

function DetailsForm({ piggy, onDone }: { piggy?: PiggyBank; onDone: () => void }) {
  const { currency } = useMoney();
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(piggy?.name ?? "");
  const [targetText, setTargetText] = useState(
    piggy?.target ? moneyToInput(piggy.target, currency) : "",
  );
  const [monthlyText, setMonthlyText] = useState(
    piggy?.monthly ? moneyToInput(piggy.monthly, currency) : "",
  );
  const [problem, setProblem] = useState<string>();
  const save = useLedgerMutation(
    (body: { name: string; target: number | null; monthly: number }) =>
      piggy
        ? unwrap(
            api.PUT("/api/v1/piggy-banks/{piggy_id}", {
              params: { path: { piggy_id: piggy.id } },
              body,
            }),
          )
        : unwrap(api.POST("/api/v1/piggy-banks", { body: { id, ...body } })),
    { done: piggy ? "Updated" : `Started ${name}`, onDone },
  );
  const close = useLedgerMutation(
    () =>
      unwrap(
        api.POST("/api/v1/piggy-banks/{piggy_id}/close", {
          params: { path: { piggy_id: piggy!.id } },
        }),
      ),
    { done: "Piggy bank closed", onDone },
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const target = targetText ? parseMoney(targetText, currency) : null;
    const monthly = parseMoney(monthlyText || "0", currency);
    const wrong = (targetText && (!target || target < 0)) || monthly === null || monthly < 0;
    setProblem(wrong ? "Enter the amounts as plain numbers." : undefined);
    if (!wrong && monthly !== null) save.mutate({ name, target, monthly });
  };
  const busy = save.isPending || close.isPending;

  return (
    <form onSubmit={submit} className="space-y-6">
      <TextField
        id="piggy-name"
        label="What are you saving for?"
        value={name}
        onValue={setName}
        placeholder="Goa trip"
        maxLength={60}
        required
      />
      <NumberField
        id="piggy-target"
        label="Goal (optional)"
        value={targetText}
        onValue={setTargetText}
      />
      <NumberField
        id="piggy-monthly"
        label="Put in every payday (optional)"
        value={monthlyText}
        onValue={setMonthlyText}
        hint="Held back from what's safe to spend until you put it in."
      />
      <FormActions error={problem ?? save.error?.message ?? close.error?.message}>
        <Button type="submit" size="lg" className="flex-1" disabled={busy}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
        {piggy && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={busy}
            onClick={() => close.mutate()}
          >
            Close it
          </Button>
        )}
      </FormActions>
    </form>
  );
}

interface Move {
  piggy?: PiggyBank;
  out?: boolean;
  source?: MoveSource;
  amount?: number;
}

function MoveForm({
  move,
  piggies,
  onDone,
}: {
  move: Move;
  piggies: PiggyBank[];
  onDone: () => void;
}) {
  const { currency, money } = useMoney();
  const [id] = useState(() => crypto.randomUUID());
  const [piggyId, setPiggyId] = useState(move.piggy?.id ?? piggies[0]?.id);
  const [amountText, setAmountText] = useState(
    move.amount ? moneyToInput(move.amount, currency) : "",
  );
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string>();
  const save = useLedgerMutation(
    (amount: number) =>
      unwrap(
        api.POST("/api/v1/piggy-banks/{piggy_id}/moves", {
          params: { path: { piggy_id: piggyId } },
          body: { id, amount: move.out ? -amount : amount, source: move.source ?? "manual", note },
        }),
      ),
    { done: move.out ? "Taken out" : "Saved", onDone },
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amount = parseMoney(amountText, currency);
    const wrong =
      !amount || amount < 0
        ? "Enter an amount."
        : move.out && !note.trim()
          ? "Write down what you're taking it out for."
          : undefined;
    setProblem(wrong);
    if (!wrong && amount) save.mutate(amount);
  };
  return (
    <form onSubmit={submit} className="space-y-6">
      {!move.piggy && piggies.length > 1 && (
        <Choice
          label="Piggy bank"
          options={piggies.map(({ id, name }) => ({ value: id, label: name }))}
          value={piggyId}
          onChange={setPiggyId}
        />
      )}
      <NumberField
        id="move-amount"
        label="Amount"
        value={amountText}
        onValue={setAmountText}
        hint={
          move.out && move.piggy
            ? `${money(move.piggy.saved)} is in it.`
            : "The money stays in your bank. The budget just stops offering it to you."
        }
      />
      {move.out && (
        <TextField
          id="move-note"
          label="What for?"
          value={note}
          onValue={setNote}
          maxLength={200}
        />
      )}
      <FormActions error={problem ?? save.error?.message}>
        <Button type="submit" size="lg" className="flex-1" disabled={save.isPending}>
          {save.isPending ? "Saving…" : move.out ? "Take out" : "Put in"}
        </Button>
      </FormActions>
    </form>
  );
}

function PiggyCard({
  piggy,
  onEdit,
  onMove,
}: {
  piggy: PiggyBank;
  onEdit: () => void;
  onMove: (out: boolean) => void;
}) {
  const { money } = useMoney();
  const share = piggy.target ? Math.min(1, piggy.saved / piggy.target) : piggy.saved ? 1 : 0;
  const reached = !!piggy.target && piggy.saved >= piggy.target;
  return (
    <li className="flex gap-4 rounded-2xl border bg-card p-4">
      <div
        className="relative flex w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted"
        aria-hidden
      >
        <motion.div
          className="absolute inset-0 origin-bottom bg-primary/30"
          initial={{ scaleY: 0 }}
          animate={{ scaleY: share }}
          transition={{ type: "spring", stiffness: 90, damping: 14 }}
        />
        <PiggyIcon className="relative size-8 text-primary" strokeWidth={1.5} />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">{piggy.name}</h3>
        <p className="tabular-nums">
          <span className="text-xl font-semibold">{money(piggy.saved)}</span>
          {piggy.target && <span className="text-muted-foreground"> of {money(piggy.target)}</span>}
        </p>
        {reached && <p className="font-medium text-primary">You made it</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="lg" onClick={() => onMove(false)} aria-label={`Put money in ${piggy.name}`}>
            Put in
          </Button>
          <Button
            size="lg"
            variant="outline"
            disabled={!piggy.saved}
            onClick={() => onMove(true)}
            aria-label={`Take money out of ${piggy.name}`}
          >
            Take out
          </Button>
          <Button size="lg" variant="ghost" onClick={onEdit} aria-label={`Edit ${piggy.name}`}>
            Edit
          </Button>
        </div>
      </div>
    </li>
  );
}

function RoundUpSetting({ budget }: { budget: Budget }) {
  const { currency, money } = useMoney();
  const save = useLedgerMutation(
    (roundUpTo: number) =>
      unwrap(
        api.PUT("/api/v1/budget/settings", {
          body: { buffer: budget.allowance.buffer, round_up_to: roundUpTo },
        }),
      ),
    { done: "Round-ups saved" },
  );
  const unit = 10 ** currencyDigits(currency);
  const step = budget.round_up_to || 10 * unit;
  return (
    <div className="max-w-xs">
      <Field
        id="round-up"
        label="Round up what I spend"
        hint={
          save.error?.message ??
          `A ${money(42 * unit)} snack then offers ${money(step - ((42 * unit) % step))} to save.`
        }
      >
        <NativeSelect
          id="round-up"
          value={budget.round_up_to}
          disabled={save.isPending}
          onChange={(event) => save.mutate(Number(event.target.value))}
        >
          <option value={0}>Off</option>
          {[10, 50, 100].map((amount) => (
            <option key={amount} value={amount * unit}>
              To the next {money(amount * unit)}
            </option>
          ))}
        </NativeSelect>
      </Field>
    </div>
  );
}

export function PiggyBanks() {
  const { money } = useMoney();
  const { data, error } = useQuery(piggyBanksQuery);
  const { data: budget } = useQuery(budgetQuery);
  const today = useToday(budget);
  // The server doesn't know about waiting entries yet, so their money isn't really left.
  const waiting = useQueued().length > 0;
  const details = useSheet<PiggyBank>();
  const moves = useSheet<Move>();

  if (!data) {
    return error ? (
      <p role="alert">{error.message}</p>
    ) : (
      <Skeleton className="h-40 w-full rounded-2xl" />
    );
  }
  const leftover = !waiting && today && !today.outdated && today.free > 0 ? today.left : 0;

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className="text-xl font-semibold tracking-tight">Piggy banks</h2>
        <Button size="lg" variant="outline" onClick={() => details.show()}>
          <Plus aria-hidden />
          New piggy bank
        </Button>
      </div>
      {!data.items.length && (
        <p className="max-w-prose text-muted-foreground">
          Set money aside for something you want. It stays in your bank, but the budget stops
          offering it to you.
        </p>
      )}
      <ul className="grid gap-3">
        {data.items.map((piggy) => (
          <PiggyCard
            key={piggy.id}
            piggy={piggy}
            onEdit={() => details.show(piggy)}
            onMove={(out) => moves.show({ piggy, out })}
          />
        ))}
      </ul>
      {data.items.length > 0 && (
        <div className="mt-8 space-y-6">
          {(leftover > 0 || data.round_ups > 0) && (
            <div className="flex flex-wrap gap-3">
              {leftover > 0 && (
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => moves.show({ source: "leftover", amount: leftover })}
                >
                  Save today&apos;s leftover {money(leftover)}
                </Button>
              )}
              {data.round_ups > 0 && (
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => moves.show({ source: "round_up", amount: data.round_ups })}
                >
                  Save round-ups {money(data.round_ups)}
                </Button>
              )}
            </div>
          )}
          {budget && <RoundUpSetting budget={budget} />}
        </div>
      )}
      <Sheet
        open={details.open}
        onClose={details.close}
        title={details.item ? "Edit piggy bank" : "New piggy bank"}
      >
        <DetailsForm key={details.key} piggy={details.item} onDone={details.close} />
      </Sheet>
      <Sheet
        open={moves.open}
        onClose={moves.close}
        title={
          moves.item?.out
            ? `Take out of ${moves.item.piggy?.name}`
            : `Put in ${moves.item?.piggy?.name ?? "a piggy bank"}`
        }
      >
        <MoveForm
          key={moves.key}
          move={moves.item ?? {}}
          piggies={data.items}
          onDone={moves.close}
        />
      </Sheet>
    </section>
  );
}
