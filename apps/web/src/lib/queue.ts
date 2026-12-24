import type { TransactionInput } from "@budget/api-client";
import { Dexie } from "dexie";
import { api, ApiError, unwrap } from "@/lib/api";
import { localDb, type QueuedEntry } from "@/lib/local-db";

/**
 * New entries always go through this queue, online or not, so there is one path to get
 * right. Each keeps the id it was created with, and the server records an id only once,
 * so sending again after a lost answer is safe.
 */

/** One tab or task works on the queue at a time. */
const withLock = <T>(work: () => Promise<T>): Promise<T> =>
  navigator.locks.request("budget-queue", work) as Promise<T>;

export async function enqueue(userId: string, entry: TransactionInput) {
  await localDb.queue.add({ id: entry.id, userId, entry, queuedAt: Date.now() });
  // Ask the browser not to clear this under storage pressure. Fine if it declines.
  void navigator.storage?.persist?.();
}

async function send(item: QueuedEntry) {
  await localDb.queue.update(item.id, { attempted: true });
  await unwrap(api.POST("/api/v1/transactions", { body: item.entry }));
  const params = { path: { transaction_id: item.id } };
  if (item.change?.type === "replace") {
    const body = item.change.entry;
    await unwrap(api.POST("/api/v1/transactions/{transaction_id}/replace", { params, body }));
  } else if (item.change?.type === "delete") {
    const body = { id: crypto.randomUUID() };
    await unwrap(api.POST("/api/v1/transactions/{transaction_id}/reverse", { params, body }));
  }
}

/** Sends everything waiting. Returns how many were saved. */
export async function syncQueue(userId: string): Promise<number> {
  return (await syncEntries(userId)) + (await syncCheckIns(userId));
}

function syncCheckIns(userId: string): Promise<number> {
  return withLock(async () => {
    let saved = 0;
    for (const { day, ateOut } of await localDb.checkIns.where({ userId }).toArray()) {
      try {
        const params = { path: { day } };
        await unwrap(api.PUT("/api/v1/check-ins/{day}", { params, body: { ate_out: ateOut } }));
        saved += 1;
      } catch (error) {
        // Refused means it's too old to count now, so there's nothing left to fix.
        if (!(error instanceof ApiError) || !error.refused) break;
      }
      // Unless it was answered differently while being sent.
      const key: [string, string] = [userId, day];
      await localDb.transaction("rw", localDb.checkIns, async () => {
        const latest = await localDb.checkIns.get(key);
        if (latest?.ateOut === ateOut) await localDb.checkIns.delete(key);
      });
    }
    return saved;
  });
}

/** Oldest first, so a later entry never arrives before one it may depend on. */
function syncEntries(userId: string): Promise<number> {
  return withLock(async () => {
    const items = await localDb.queue
      .where("[userId+queuedAt]")
      .between([userId, Dexie.minKey], [userId, Dexie.maxKey])
      .toArray();
    let saved = 0;
    for (const item of items) {
      if (item.error) continue;
      try {
        await send(item);
        await localDb.queue.delete(item.id);
        saved += 1;
      } catch (error) {
        if (!(error instanceof ApiError) || !error.refused) break; // try again later
        await localDb.queue.update(item.id, { error: error.message });
      }
    }
    return saved;
  });
}

/**
 * Changes or deletes an entry that is still waiting. Returns false if it reached the
 * server in the meantime, in which case it must be changed there.
 */
export function changeQueued(
  id: string,
  change: NonNullable<QueuedEntry["change"]>,
): Promise<boolean> {
  return withLock(async () => {
    const item = await localDb.queue.get(id);
    if (!item) return false;
    const mayBeOnServer = item.change !== undefined || (item.attempted && !item.error);
    if (mayBeOnServer) {
      await localDb.queue.put({ ...item, change, error: undefined });
    } else {
      await localDb.transaction("rw", localDb.queue, async () => {
        await localDb.queue.delete(id);
        if (change.type === "replace") {
          const { userId, queuedAt } = item;
          await localDb.queue.add({ id: change.entry.id, userId, queuedAt, entry: change.entry });
        }
      });
    }
    return true;
  });
}
