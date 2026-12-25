import type { TransactionInput } from "@budget/api-client";
import { useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import type { EntryTarget } from "@/components/entry-sheet";
import { useSync } from "@/components/sync";
import { useMoney } from "@/hooks/use-money";
import { api, unwrap } from "@/lib/api";
import { meQuery, refreshLedger } from "@/lib/queries";
import { changeQueued, enqueue } from "@/lib/queue";

/** Where the account used last is remembered on this device. */
export const LAST_ACCOUNT = "last-account";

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

/** Saving and deleting, the same way from every form. New entries work offline. */
export function useSaveEntry(target: EntryTarget | undefined, onDone: () => void) {
  const client = useQueryClient();
  const sync = useSync();
  const { data: user } = useQuery(meQuery);
  const { money } = useMoney();
  const save = useMutation({
    networkMode: "always", // saving works offline
    mutationFn: async (entry: TransactionInput) => {
      if (target) await applyChange(target, { type: "replace", entry });
      else if (user) await enqueue(user.id, entry);
    },
    onSuccess: (_, entry) => {
      localStorage.setItem(LAST_ACCOUNT, entry.account_id);
      toast.success(`${target ? "Updated" : "Added"} ${money(entry.amount)}`);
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
  return { save, remove };
}
