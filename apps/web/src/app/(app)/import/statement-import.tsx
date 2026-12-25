"use client";

import type { StatementLine, StatementPreview } from "@budget/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FileUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Field, FormActions, TextField } from "@/components/form";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { useMoney } from "@/hooks/use-money";
import { api, ApiError, unwrap } from "@/lib/api";
import { shortDate } from "@/lib/dates";
import { accountsQuery, categoriesQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";

const MAX_BYTES = 5 * 1024 * 1024;
const NEW_CARD = "new";

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("That file couldn't be read. Choose it again."));
    reader.readAsDataURL(file);
  });

export function StatementImport() {
  const [file, setFile] = useState<File>();
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string>();
  const read = useMutation({
    // The result is only kept while this page is open, and so is the password.
    gcTime: 0,
    mutationFn: async ({ accountId }: { accountId?: string }) => {
      const upload = { file: await toBase64(file!), password };
      const preview = await unwrap(
        api.POST("/api/v1/statements/preview", { body: { ...upload, account_id: accountId } }),
      );
      return { upload, preview };
    },
  });
  const code = read.error instanceof ApiError ? read.error.code : undefined;
  const locked = code === "password_needed" || code === "wrong_password";

  if (read.data) {
    const { upload, preview } = read.data;
    return (
      <Review
        // Another card can change which lines are already there, so its choices start again.
        key={preview.account_id ?? NEW_CARD}
        upload={upload}
        preview={preview}
        onCompare={(accountId) => read.mutate({ accountId })}
        onBack={() => read.reset()}
      />
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wrong = !file
      ? "Choose the statement first."
      : file.size > MAX_BYTES
        ? "That file is over 5 MB, which is too big for a statement."
        : undefined;
    setProblem(wrong);
    if (!wrong) read.mutate({});
  };

  return (
    <form onSubmit={submit} className="max-w-prose space-y-6">
      <p className="text-muted-foreground">
        Upload the PDF your bank emails you. SBI Card statements work today; Federal Bank and Amazon
        Pay ICICI are next. The file is read on your own computer and isn&apos;t kept.
      </p>
      <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-input bg-card p-6 text-center transition-colors hover:bg-accent/60 has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
        <FileUp className="size-7 text-primary" strokeWidth={1.5} aria-hidden />
        <span className="font-medium break-all">{file?.name ?? "Choose a PDF"}</span>
        <input
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          onChange={(event) => {
            setFile(event.target.files?.[0]);
            setPassword("");
            setProblem(undefined);
            read.reset();
          }}
        />
      </label>
      {(locked || password) && (
        <TextField
          id="statement-password"
          type="password"
          label="Statement password"
          value={password}
          onValue={setPassword}
          autoComplete="off"
          hint="Your bank's email says what it is. It's used once and never saved."
        />
      )}
      {(problem ?? read.error) && (
        <p role="alert" className="text-destructive">
          {problem ?? read.error?.message}
        </p>
      )}
      <Button type="submit" size="lg" disabled={read.isPending}>
        {read.isPending ? "Reading…" : "Read statement"}
      </Button>
    </form>
  );
}

function Review({
  upload,
  preview,
  onCompare,
  onBack,
}: {
  upload: { file: string; password: string };
  preview: StatementPreview;
  onCompare: (accountId?: string) => void;
  onBack: () => void;
}) {
  const router = useRouter();
  const { money } = useMoney();
  const { data: accounts = [] } = useQuery(accountsQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const cards = accounts.filter(({ kind }) => kind === "card");
  const payers = accounts.filter(({ kind, archived }) => kind !== "card" && !archived);

  const [newId] = useState(() => crypto.randomUUID());
  const [newName, setNewName] = useState(`${preview.issuer} ${preview.digits}`);
  const [skipped, setSkipped] = useState(
    () => new Set(preview.lines.filter((l) => l.status === "entered").map((l) => l.index)),
  );
  const [chosen, setChosen] = useState<Record<number, string>>({});
  const [problem, setProblem] = useState<string>();

  const open = preview.lines.filter((line) => line.status !== "imported");
  const included = open.filter((line) => !skipped.has(line.index));
  const valueOf = (line: StatementLine) =>
    chosen[line.index] ??
    (line.kind === "payment" ? payers[0]?.id : (line.category_id ?? undefined)) ??
    "";
  const missing = included.filter((line) => !valueOf(line));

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
              ...(line.kind === "payment"
                ? { from_account_id: valueOf(line) }
                : { category_id: valueOf(line) }),
            })),
          },
        }),
      ),
    {
      done: `Imported ${included.length} ${included.length === 1 ? "entry" : "entries"}`,
      onDone: () => router.push("/activity"),
    },
  );

  const choose = (line: StatementLine, value: string) => {
    // The same shop usually means the same thing, so fill in its other lines too.
    const same = open.filter(
      (other) =>
        other.index === line.index ||
        (other.kind === line.kind && other.description === line.description && !valueOf(other)),
    );
    setChosen((now) => ({ ...now, ...Object.fromEntries(same.map((l) => [l.index, value])) }));
    setProblem(undefined);
  };
  const toggle = (index: number) =>
    setSkipped((now) => {
      const next = new Set(now);
      if (!next.delete(index)) next.add(index);
      return next;
    });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setProblem(
      missing.length
        ? `Choose what ${missing[0].description} was for, or leave it out.`
        : undefined,
    );
    if (missing.length) document.getElementById(`line-${missing[0].index}`)?.focus();
    else save.mutate();
  };

  return (
    <form onSubmit={submit} className="space-y-8">
      <section className="rounded-2xl border bg-card p-5">
        <h2 className="text-lg font-medium">
          {preview.issuer} ending {preview.digits}, {shortDate(preview.statement_on)}
        </h2>
        <p className="mt-1 tabular-nums">
          {money(preview.total_due)} to pay by {shortDate(preview.due_on)}.
          {preview.closing > preview.total_due &&
            ` Another ${money(preview.closing - preview.total_due)} is EMIs for later bills.`}
        </p>
        <p className="mt-1 text-muted-foreground">
          Every line was read, and they add up to the bank&apos;s totals.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field id="statement-card" label="Card">
            <NativeSelect
              id="statement-card"
              value={preview.account_id ?? NEW_CARD}
              disabled={save.isPending}
              onChange={(event) => {
                const { value } = event.target;
                onCompare(value === NEW_CARD ? undefined : value);
              }}
            >
              {!preview.account_id && <option value={NEW_CARD}>Add as a new card</option>}
              {cards.map((card) => (
                <option key={card.id} value={card.id}>
                  {card.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {!preview.account_id && (
            <TextField
              id="statement-card-name"
              label="Card name"
              value={newName}
              onValue={setNewName}
              maxLength={60}
              required
            />
          )}
        </div>
      </section>

      {open.length === 0 ? (
        <p>You&apos;ve already imported everything in this statement.</p>
      ) : (
        <ul className="divide-y">
          {open.map((line) => {
            const isIn = !skipped.has(line.index);
            const moneyIn = line.kind === "credit" || line.kind === "payment";
            const label =
              line.kind === "payment"
                ? `Account that paid ${line.description}`
                : `Category for ${line.description}`;
            const options =
              line.kind === "payment"
                ? payers
                : categories.filter((c) => c.kind === (moneyIn ? "income" : "expense"));
            return (
              <li key={line.index} className="grid gap-3 py-4 sm:grid-cols-[1fr_14rem] sm:gap-6">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={isIn}
                    onChange={() => toggle(line.index)}
                    className="mt-0.5 size-5 shrink-0 accent-primary"
                  />
                  <span className={cn("min-w-0 flex-1", !isIn && "text-muted-foreground")}>
                    <span className="block font-medium break-words">{line.description}</span>
                    <span className="block text-sm text-muted-foreground">
                      {shortDate(line.occurred_on)}
                      {line.status === "entered" && ". Looks like one you already added"}
                    </span>
                  </span>
                  <span className={cn("font-medium tabular-nums", !isIn && "line-through")}>
                    {moneyIn && "+"}
                    {money(line.amount)}
                  </span>
                </label>
                {isIn && (
                  <NativeSelect
                    id={`line-${line.index}`}
                    aria-label={label}
                    aria-invalid={!valueOf(line)}
                    value={valueOf(line)}
                    onChange={(event) => choose(line, event.target.value)}
                  >
                    <option value="" disabled>
                      {line.kind === "payment" ? "Paid from which account?" : "What was it for?"}
                    </option>
                    {options.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {line.kind === "payment" ? `Paid from ${name}` : name}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Not sticky: on phones the tab bar would cover it. */}
      <FormActions error={problem ?? save.error?.message} className="static">
        {open.length > 0 && (
          <Button type="submit" size="lg" className="flex-1" disabled={save.isPending}>
            {save.isPending
              ? "Importing…"
              : included.length
                ? `Import ${included.length} ${included.length === 1 ? "entry" : "entries"}`
                : "Save the bill only"}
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
