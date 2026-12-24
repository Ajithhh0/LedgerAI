import type { TransactionInput } from "@budget/api-client";
import { Dexie, type EntityTable, type Table } from "dexie";

/** An entry saved on this device and not yet confirmed by the server. */
export interface QueuedEntry {
  id: string;
  userId: string;
  queuedAt: number;
  entry: TransactionInput;
  /** True once sending has started: the server may have it even if no answer came back. */
  attempted?: boolean;
  /** A change made after sending started. Applied once the original is confirmed. */
  change?: { type: "replace"; entry: TransactionInput } | { type: "delete" };
  /** Why the server refused it. Needs the user's attention, so it isn't retried. */
  error?: string;
}

/** A streak answer for one day, waiting to be sent. Answering again replaces it. */
export interface QueuedCheckIn {
  userId: string;
  day: string;
  ateOut: boolean;
}

/** Data stored on this device: the queue, and the last server data seen for offline use. */
export const localDb = new Dexie("budget-planner") as Dexie & {
  queue: EntityTable<QueuedEntry, "id">;
  checkIns: Table<QueuedCheckIn, [string, string]>;
  cache: EntityTable<{ key: string; value: string }, "key">;
};
localDb.version(1).stores({ queue: "id, [userId+queuedAt]", cache: "key" });
localDb.version(2).stores({ checkIns: "[userId+day], userId" });

export const cacheStorage = {
  getItem: async (key: string) => (await localDb.cache.get(key))?.value ?? null,
  setItem: async (key: string, value: string) => void (await localDb.cache.put({ key, value })),
  removeItem: (key: string) => localDb.cache.delete(key),
};
