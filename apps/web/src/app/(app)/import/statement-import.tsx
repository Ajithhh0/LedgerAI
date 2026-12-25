"use client";

import { useMutation } from "@tanstack/react-query";
import { FileUp } from "lucide-react";
import { useState, type FormEvent } from "react";
import { TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { api, ApiError, unwrap } from "@/lib/api";
import { NEW_ACCOUNT, Review } from "./review";

const MAX_BYTES = 5 * 1024 * 1024;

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
    mutationFn: async (accountId?: string) => {
      const upload = { file: await toBase64(file!), password };
      const preview = await unwrap(
        api.POST("/api/v1/statements/preview", {
          body: {
            ...upload,
            account_id: accountId === NEW_ACCOUNT ? undefined : accountId,
            new_account: accountId === NEW_ACCOUNT,
          },
        }),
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
        // Another account can change which lines are already there, so its choices start again.
        key={preview.account_id ?? NEW_ACCOUNT}
        upload={upload}
        preview={preview}
        onCompare={(accountId) => read.mutate(accountId)}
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
    if (!wrong) read.mutate(undefined);
  };

  return (
    <form onSubmit={submit} className="max-w-prose space-y-6">
      <p className="text-muted-foreground">
        Upload the PDF your bank emails you. Federal Bank and SBI Card work today; Amazon Pay ICICI
        is next. The file is read on your own computer and isn&apos;t kept.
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
