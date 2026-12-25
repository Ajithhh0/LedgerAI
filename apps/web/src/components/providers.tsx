"use client";

import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { ApiError } from "@/lib/api";
import { persister } from "@/lib/session";

const MONTH = 30 * 24 * 60 * 60 * 1000;

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: Infinity,
            // Retry a stumbling server. If it's unreachable, show saved data right away.
            retry: (count, error) => count < 2 && error instanceof ApiError && error.status >= 500,
          },
        },
      }),
  );

  useEffect(() => {
    // Only in the built app: in development it would serve stale code.
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  return (
    <ThemeProvider attribute="class" disableTransitionOnChange>
      {/* Raise the buster when saved data changes shape, to discard old copies. */}
      <PersistQueryClientProvider
        client={client}
        persistOptions={{
          persister,
          maxAge: MONTH,
          buster: "3",
          // By default a failed refresh would drop the data we still have.
          dehydrateOptions: { shouldDehydrateQuery: ({ state }) => state.data !== undefined },
        }}
        // Saved data is only for showing something at once. Always check for newer.
        onSuccess={() => void client.invalidateQueries()}
      >
        <MotionConfig reducedMotion="user">{children}</MotionConfig>
        <Toaster position="top-center" />
      </PersistQueryClientProvider>
    </ThemeProvider>
  );
}
