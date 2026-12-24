import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import type { QueryClient } from "@tanstack/react-query";
import { cacheStorage } from "@/lib/local-db";

/** Keeps the last data seen on this device, so the app opens without the server. */
export const persister = createAsyncStoragePersister({ storage: cacheStorage, key: "queries" });

/**
 * Signing in or out: forget the previous person's data, then do a full page load, because
 * client-side navigation keeps earlier pages in memory. Entries waiting to sync are kept;
 * they are tied to their user.
 */
export async function switchSession(client: QueryClient, path: "/" | "/login") {
  client.clear();
  await Promise.resolve(persister.removeClient()).catch(() => {});
  window.location.assign(path);
}
