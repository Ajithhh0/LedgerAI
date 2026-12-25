"use client";

import type { Commitment, CommitmentDetails, CommitmentKind } from "@budget/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Choice } from "@/components/choice";
import { Field, FormActions, NumberField, TextField } from "@/components/form";
import { accountIcons, categoryIcon } from "@/components/icons";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { api, unwrap } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { moneyToInput, parseMoney } from "@/lib/money";
import { accountsQuery, categoriesQuery, meQuery } from "@/lib/queries";

const REPEATS: { value: CommitmentDetails["every_months"]; label: string }[] = [
  { value: 1, label: "Every month" },
  { value: 2, label: "Every 2 months" },
  { value: 3, label: "Every 3 months" },
  { value: 6, label: "Every 6 months" },
  { value: 12, label: "Every year" },
];
const EXAMPLES = { income: "Salary", bill: "Rent", emi: "Phone EMI" };
const AMOUNT_LABEL = { income: "Amount you receive", bill: "Amount", emi: "EMI each month" };
const DEFAULT_CATEGORY = { income: "salary", bill: "bills", emi: "emi" };

/** Rates are kept in hundredths of a percent, which reads and writes like rupees and paise. */
const parseRate = (text: string) => parseMoney(text, "INR");

export function CommitmentForm({
  kind,
  commitment,
  onDone,
}: {
  kind: CommitmentKind;
  commitment?: Commitment;
  onDone: () => void;
}) {
  const { currency } = useMoney();
  const { data: user } = useQuery(meQuery);
  const { data: accounts = [] } = useQuery(accountsQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const usable = accounts.filter(
    // Salary doesn't arrive on a credit card.
    (account) =>
      account.id === commitment?.account_id ||
      (!account.archived && !(kind === "income" && account.kind === "card")),
  );
  const choices = categories.filter((c) => c.kind === (kind === "income" ? "income" : "expense"));

  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(commitment?.name ?? "");
  const [amountText, setAmountText] = useState(
    commitment ? moneyToInput(commitment.amount, currency) : "",
  );
  const [firstDue, setFirstDue] = useState(
    // iPhones show today in an empty date field, so make that true.
    commitment?.first_due_on ?? todayIn(user?.timezone ?? "Asia/Kolkata"),
  );
  const [every, setEvery] = useState<CommitmentDetails["every_months"]>(
    commitment?.every_months ?? 1,
  );
  const [chosenAccount, setAccountId] = useState(commitment?.account_id);
  const [chosenCategory, setCategoryId] = useState(commitment?.category_id);
  const [installments, setInstallments] = useState(String(commitment?.installments ?? ""));
  const [principalText, setPrincipalText] = useState(
    commitment?.principal ? moneyToInput(commitment.principal, currency) : "",
  );
  const [rateText, setRateText] = useState(
    commitment?.annual_rate_bp != null ? moneyToInput(commitment.annual_rate_bp, "INR") : "",
  );
  const [problem, setProblem] = useState<string>();
  const accountId = chosenAccount ?? usable[0]?.id;
  const categoryId = chosenCategory ?? choices.find((c) => c.key === DEFAULT_CATEGORY[kind])?.id;

  const save = useLedgerMutation(
    (details: CommitmentDetails) =>
      commitment
        ? unwrap(
            api.PUT("/api/v1/commitments/{commitment_id}", {
              params: { path: { commitment_id: commitment.id } },
              body: details,
            }),
          )
        : unwrap(api.POST("/api/v1/commitments", { body: { id, kind, ...details } })),
    { done: commitment ? "Updated" : `Added ${name}`, onDone },
  );
  const stop = useLedgerMutation(
    () =>
      unwrap(
        api.PUT("/api/v1/commitments/{commitment_id}/archived", {
          params: { path: { commitment_id: commitment!.id } },
          body: { archived: !commitment!.archived },
        }),
      ),
    { done: commitment?.archived ? "Started again" : "Stopped", onDone },
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amount = parseMoney(amountText, currency);
    const count = kind === "emi" ? Number(installments) : null;
    const principal = principalText ? parseMoney(principalText, currency) : null;
    const rate = rateText ? parseRate(rateText) : null;
    const wrong =
      !amount || amount < 0
        ? "Enter an amount."
        : count !== null && !(Number.isInteger(count) && count > 0 && count <= 600)
          ? "Enter how many EMIs are left."
          : !!principalText !== !!rateText
            ? "Enter both the amount owed and the interest rate, or leave both empty."
            : (principalText && !principal) || (rateText && (rate === null || rate < 0))
              ? "Enter the loan details as plain numbers."
              : principal && count && count > 1 && amount >= principal
                ? "That's the whole loan. Enter only what you pay each month."
                : principal && rate && amount * 120_000 <= principal * rate
                  ? "This EMI wouldn't even cover the interest. Check the figures."
                  : !accountId || !categoryId
                    ? "Add an account first."
                    : undefined;
    setProblem(wrong);
    if (wrong || !amount || !accountId || !categoryId) return;
    save.mutate({
      name,
      amount,
      first_due_on: firstDue,
      every_months: kind === "emi" ? 1 : every,
      account_id: accountId,
      category_id: categoryId,
      installments: count,
      principal,
      annual_rate_bp: rate,
    });
  };
  const busy = save.isPending || stop.isPending;

  return (
    <form onSubmit={submit} className="space-y-6">
      <TextField
        id="plan-name"
        label="Name"
        value={name}
        onValue={setName}
        placeholder={EXAMPLES[kind]}
        maxLength={60}
        required
      />
      <div className="grid gap-6 sm:grid-cols-2">
        <NumberField
          id="plan-amount"
          label={AMOUNT_LABEL[kind]}
          value={amountText}
          onValue={setAmountText}
          hint={
            kind === "bill"
              ? "If it varies, use a usual month. You enter the real one when you pay."
              : kind === "emi"
                ? "What leaves your account every month, not the whole loan."
                : undefined
          }
        />
        <TextField
          id="plan-date"
          type="date"
          label={commitment ? "First date" : kind === "income" ? "Next payday" : "Next due date"}
          value={firstDue}
          onValue={setFirstDue}
          required
        />
      </div>
      {kind === "emi" ? (
        <>
          <NumberField
            id="plan-installments"
            label={commitment ? "EMIs from the first date" : "EMIs left to pay"}
            inputMode="numeric"
            value={installments}
            onValue={setInstallments}
            required
          />
          <div className="grid gap-6 sm:grid-cols-2">
            <NumberField
              id="plan-principal"
              label={commitment ? "Owed at the first date (optional)" : "Still owed (optional)"}
              value={principalText}
              onValue={setPrincipalText}
              hint="From your lender's app. Shows how much of each EMI is interest."
            />
            <NumberField
              id="plan-rate"
              label="Yearly interest % (optional)"
              value={rateText}
              onValue={setRateText}
            />
          </div>
        </>
      ) : (
        <Field id="plan-repeats" label="Repeats">
          <NativeSelect
            id="plan-repeats"
            value={every}
            onChange={(event) =>
              setEvery(Number(event.target.value) as CommitmentDetails["every_months"])
            }
          >
            {REPEATS.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      <Choice
        label={kind === "income" ? "Received in" : "Paid from"}
        options={usable.map((account) => ({
          value: account.id,
          label: account.name,
          icon: accountIcons[account.kind],
        }))}
        value={accountId}
        onChange={setAccountId}
      />
      {kind !== "emi" && (
        <Choice
          label="Category"
          options={choices.map((c) => ({ value: c.id, label: c.name, icon: categoryIcon(c.key) }))}
          value={categoryId}
          onChange={setCategoryId}
        />
      )}
      <FormActions error={problem ?? save.error?.message ?? stop.error?.message}>
        <Button type="submit" size="lg" className="flex-1" disabled={busy}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
        {commitment && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={busy}
            onClick={() => stop.mutate()}
          >
            {commitment.archived ? "Start again" : "Stop"}
          </Button>
        )}
      </FormActions>
    </form>
  );
}
