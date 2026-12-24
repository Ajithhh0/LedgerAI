"use client";

import { useSyncExternalStore } from "react";

const query = "(display-mode: standalone)";
const subscribe = (notify: () => void) => {
  const media = window.matchMedia(query);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};

export function InstallHint() {
  const installed = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => true,
  );
  if (installed) return null;
  return (
    <section className="space-y-2">
      <h2 className="font-medium">Put it on your phone</h2>
      <p className="max-w-prose text-muted-foreground">
        Open this page on your phone. On iPhone, use Safari: tap Share, then Add to Home Screen. On
        Android, use Chrome: open the menu, then Install app. It then opens like any other app, and
        you can add entries without a connection.
      </p>
    </section>
  );
}
