"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLiveQuery } from "dexie-react-hooks";
import { Dexie } from "dexie";
import { CloudAlert, CloudUpload } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { localDb, type QueuedCheckIn, type QueuedEntry } from "@/lib/local-db";
import { meQuery, refreshLedger } from "@/lib/queries";
import { syncQueue } from "@/lib/queue";

/** Entries waiting on this device, newest first. */
export function useQueued(): QueuedEntry[] {
  const { data: user } = useQuery(meQuery);
  const userId = user?.id;
  const items = useLiveQuery(
    () =>
      userId
        ? localDb.queue
            .where("[userId+queuedAt]")
            .between([userId, Dexie.minKey], [userId, Dexie.maxKey])
            .reverse()
            .toArray()
        : [],
    [userId],
  );
  return items ?? [];
}

/** Streak answers waiting on this device. */
export function useQueuedCheckIns(): QueuedCheckIn[] {
  const { data: user } = useQuery(meQuery);
  const userId = user?.id;
  return (
    useLiveQuery(() => (userId ? localDb.checkIns.where({ userId }).toArray() : []), [userId]) ?? []
  );
}

export function useSync() {
  const client = useQueryClient();
  const { data: user } = useQuery(meQuery);
  const userId = user?.id;
  return useCallback(async () => {
    if (!userId) return;
    if ((await syncQueue(userId)) > 0) await refreshLedger(client);
  }, [client, userId]);
}

const RETRY_MS = 30_000;

/** Sends waiting entries when the app opens, returns to view or reconnects. */
export function SyncStatus() {
  const queued = useQueued();
  const sync = useSync();
  const [busy, setBusy] = useState(false);
  const checkIns = useQueuedCheckIns().length;
  const refused = queued.filter((item) => item.error).length;
  const waiting = queued.length - refused + checkIns;

  useEffect(() => {
    const whenVisible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    whenVisible();
    window.addEventListener("online", whenVisible);
    document.addEventListener("visibilitychange", whenVisible);
    const timer = waiting ? setInterval(whenVisible, RETRY_MS) : undefined;
    return () => {
      window.removeEventListener("online", whenVisible);
      document.removeEventListener("visibilitychange", whenVisible);
      clearInterval(timer);
    };
  }, [sync, waiting]);

  const syncNow = async () => {
    setBusy(true);
    await sync().finally(() => setBusy(false));
  };

  return (
    <AnimatePresence initial={false}>
      {waiting + refused > 0 && (
        <motion.div
          role="status"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          // Wait a moment, so a save that syncs at once doesn't flash.
          transition={{ duration: 0.2, delay: 0.6 }}
          className="overflow-hidden bg-secondary text-secondary-foreground"
        >
          <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-sm md:px-8">
            {refused ? (
              <CloudAlert className="size-4 shrink-0 text-destructive" aria-hidden />
            ) : (
              <CloudUpload className="size-4 shrink-0" aria-hidden />
            )}
            <span className="flex-1">
              {waiting > 0 && `${waiting} waiting to sync. `}
              {refused > 0 && `${refused} couldn't be saved. Open Activity to fix.`}
            </span>
            {waiting > 0 && (
              <Button variant="ghost" className="h-9" onClick={syncNow} disabled={busy}>
                {busy ? "Syncing…" : "Sync now"}
              </Button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
