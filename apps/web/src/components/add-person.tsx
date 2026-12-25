"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLedgerMutation } from "@/hooks/use-ledger-mutation";
import { api, unwrap } from "@/lib/api";

/** A name and a button. Not a form of its own, so it can sit inside one. */
export function AddPerson({ onAdded }: { onAdded?: (id: string) => void }) {
  const [name, setName] = useState("");
  const [id, setId] = useState(() => crypto.randomUUID());
  const add = useLedgerMutation(
    () => unwrap(api.POST("/api/v1/people", { body: { id, name: name.trim(), balance: 0 } })),
    {
      done: `${name.trim()} added`,
      onDone: () => {
        onAdded?.(id);
        setId(crypto.randomUUID());
        setName("");
      },
    },
  );
  const submit = () => {
    if (name.trim() && !add.isPending) add.mutate();
  };
  return (
    <div>
      <div className="flex max-w-sm gap-2">
        <Input
          aria-label="Name of someone to add"
          placeholder="Add someone"
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            submit();
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={submit}
          disabled={!name.trim() || add.isPending}
        >
          {add.isPending ? "Adding…" : "Add person"}
        </Button>
      </div>
      {add.error && (
        <p role="alert" className="mt-2 text-destructive">
          {add.error.message}
        </p>
      )}
    </div>
  );
}
