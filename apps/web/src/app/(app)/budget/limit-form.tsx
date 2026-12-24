"use client";

import type { Limit } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Choice } from "@/components/choice";
import { FormActions, NumberField, TextField } from "@/components/form";
import { categoryIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { api, unwrap } from "@/lib/api";
import { moneyToInput, parseMoney } from "@/lib/money";
import { budgetQuery, categoriesQuery } from "@/lib/queries";

const MIN_REASON = 10;

export function LimitForm({ limit, onDone }: { limit?: Limit; onDone: () => void }) {
  const { currency } = useMoney();
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: budget } = useQuery(budgetQuery);
  const taken = new Set(budget?.limits.map((item) => item.category_id));
  const free = categories.filter((c) => c.kind === "expense" && !taken.has(c.id));

  const [categoryId, setCategoryId] = useState(limit?.category_id);
  const [amountText, setAmountText] = useState(limit ? moneyToInput(limit.amount, currency) : "");
  const [reason, setReason] = useState("");
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState<string>();
  const amount = parseMoney(amountText, currency);
  const loosens = !!limit && (removing || (amount !== null && amount > limit.amount));

  const save = useLedgerMutation(
    (input: { categoryId: string; amount: number | null }) =>
      unwrap(
        api.PUT("/api/v1/limits/{category_id}", {
          params: { path: { category_id: input.categoryId } },
          body: { id: crypto.randomUUID(), amount: input.amount, reason },
        }),
      ),
    { done: loosens ? "Requested. It applies in 24 hours" : "Budget saved", onDone },
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wrong = !categoryId
      ? "Choose a category."
      : !removing && (!amount || amount < 0)
        ? "Enter an amount."
        : loosens && reason.trim().length < MIN_REASON
          ? "Write down why you need this, in a few words."
          : undefined;
    setProblem(wrong);
    if (wrong || !categoryId) return;
    save.mutate({ categoryId, amount: removing ? null : amount });
  };

  return (
    <form onSubmit={submit} className="space-y-6">
      {!limit && (
        <Choice
          label="Category"
          options={free.map((c) => ({ value: c.id, label: c.name, icon: categoryIcon(c.key) }))}
          value={categoryId}
          onChange={setCategoryId}
        />
      )}
      {!removing && (
        <NumberField
          id="limit-amount"
          label="Most you'll spend in a month"
          value={amountText}
          onValue={setAmountText}
        />
      )}
      {loosens && (
        <TextField
          id="limit-reason"
          label={removing ? "Why remove this budget?" : "Why raise this budget?"}
          value={reason}
          onValue={setReason}
          maxLength={300}
          hint="It takes effect in 24 hours, so a craving can't talk you into it. Until then the current budget stands."
        />
      )}
      <FormActions error={problem ?? save.error?.message}>
        <Button type="submit" size="lg" className="flex-1" disabled={save.isPending}>
          {save.isPending
            ? "Saving…"
            : removing
              ? "Request removal"
              : loosens
                ? "Request raise"
                : "Save"}
        </Button>
        {limit && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => setRemoving(!removing)}
            disabled={save.isPending}
          >
            {removing ? "Keep the budget" : "Remove budget"}
          </Button>
        )}
      </FormActions>
    </form>
  );
}
