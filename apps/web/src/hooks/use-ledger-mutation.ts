import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { refreshLedger } from "@/lib/queries";

/** A change made straight on the server: refresh everything it may affect, then confirm. */
export function useLedgerMutation<Input = void>(
  change: (input: Input) => Promise<unknown>,
  { done, onDone }: { done: string; onDone?: () => void },
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: async () => {
      await refreshLedger(client);
      toast.success(done);
      onDone?.();
    },
  });
}
