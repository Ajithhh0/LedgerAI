import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** False on the server and for the first render over its HTML, then true. */
export const useHydrated = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
