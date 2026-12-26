"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { CheckRow } from "@/components/choice";
import { api, unwrap } from "@/lib/api";
import { assistantQuery, meQuery } from "@/lib/queries";

export function Assistant({ on }: { on: boolean }) {
  const client = useQueryClient();
  const { data } = useQuery(assistantQuery);
  // Moves at once, and moves back if saving fails.
  const [shown, setShown] = useState(on);
  const turn = useMutation({
    mutationFn: (ai_on: boolean) => unwrap(api.PATCH("/api/v1/auth/me", { body: { ai_on } })),
    onSuccess: (user) => client.setQueryData(meQuery.queryKey, user),
    onError: (error) => {
      setShown(on);
      toast.error(error.message);
    },
  });

  return (
    <div className="space-y-1">
      <h2 className="font-medium">AI help</h2>
      <CheckRow
        checked={shown}
        onChange={(next) => {
          setShown(next);
          turn.mutate(next);
        }}
      >
        Suggest categories and review my month
      </CheckRow>
      {on && data && data.status !== "ready" && (
        <p className="font-medium text-destructive">
          {data.status === "no_model"
            ? `Ollama is running, but it doesn't have ${data.model}. Run "ollama pull ${data.model}" there.`
            : "Ollama isn't running, so there's no AI help right now. Everything else works."}
        </p>
      )}
      <p className="max-w-prose text-sm text-muted-foreground">
        {data?.elsewhere
          ? `Shop names and monthly totals are sent to ${data.elsewhere}, where the AI runs.`
          : "It runs on the same computer as the app, so nothing is sent anywhere else."}{" "}
        It never changes your entries or works out amounts.
      </p>
    </div>
  );
}
