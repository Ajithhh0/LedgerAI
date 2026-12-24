"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarCheck,
  ChartPie,
  PiggyBank,
  Plus,
  ReceiptText,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { EntrySheetProvider, useEntrySheet } from "@/components/entry-sheet";
import { SyncStatus } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useHydrated } from "@/hooks/use-hydrated";
import { ApiError } from "@/lib/api";
import { categoriesQuery, meQuery } from "@/lib/queries";
import { switchSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/", label: "Today", icon: CalendarCheck },
  { href: "/activity", label: "Activity", icon: ReceiptText },
  { href: "/budget", label: "Budget", icon: ChartPie },
  { href: "/savings", label: "Savings", icon: PiggyBank },
  { href: "/settings", label: "Settings", icon: Settings },
];

/** Tab bar at the bottom on phones, sidebar from tablet width up. */
function Nav() {
  const pathname = usePathname();
  const showEntry = useEntrySheet();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-10 border-t bg-card/90 pb-[env(safe-area-inset-bottom)] backdrop-blur [view-transition-name:nav] md:sticky md:inset-x-auto md:top-0 md:h-dvh md:w-56 md:shrink-0 md:border-t-0 md:border-r md:bg-transparent md:px-3 md:py-8"
    >
      <p className="mb-6 hidden px-3 text-lg font-semibold tracking-tight md:block">
        Budget Planner
      </p>
      {/* First in tab order; floats above the bar on phones. */}
      <Button
        size="lg"
        onClick={() => showEntry()}
        className="absolute right-4 bottom-[calc(100%+1rem)] h-14 rounded-full px-6 text-base shadow-lg shadow-primary/25 md:static md:mb-4 md:h-11 md:w-full md:rounded-xl md:shadow-none"
      >
        <Plus className="size-5" aria-hidden />
        Add
      </Button>
      <ul className="flex md:flex-col md:gap-1">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = pathname === href;
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:min-h-11 md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3 md:text-base",
                  active && "text-primary hover:text-primary",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="nav-active"
                    transition={{ type: "spring", stiffness: 480, damping: 38 }}
                    className="absolute inset-x-2 inset-y-1 -z-10 rounded-xl bg-accent md:inset-0"
                  />
                )}
                <Icon className="size-5" strokeWidth={active ? 2.25 : 1.75} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const me = useQuery(meQuery);
  const { refetch, isFetching } = me;
  // Saved data can arrive before React has taken over the server's HTML, which shows the
  // skeleton. Rendering anything else at that point can freeze the page, so wait.
  const hydrated = useHydrated();
  const user = hydrated ? me.data : undefined;
  const error = hydrated ? me.error : null;
  // Loaded up front, so adding an entry works if the connection drops later.
  useQuery({ ...categoriesQuery, enabled: !!user });
  const signedOut = error instanceof ApiError && error.status === 401;

  useEffect(() => {
    if (signedOut) void switchSession(client, "/login");
  }, [client, signedOut]);

  const userId = user?.id;
  useEffect(() => {
    // Save the pages for opening without a connection.
    if (!userId || process.env.NODE_ENV !== "production" || !navigator.serviceWorker) return;
    void navigator.serviceWorker.ready.then(({ active }) => active?.postMessage("save-pages"));
  }, [userId]);

  let content = children;
  if (signedOut || (!user && !error)) {
    content = (
      <div className="mx-auto w-full max-w-3xl space-y-6 px-4 pt-8 md:px-8 md:pt-12" aria-busy>
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  } else if (!user) {
    content = (
      <main className="mx-auto w-full max-w-3xl px-4 pt-8 md:px-8 md:pt-12">
        <h1 className="mb-2 text-2xl font-semibold">Can&apos;t load your budget</h1>
        <p className="mb-6 text-muted-foreground" role="alert">
          {error?.message}
        </p>
        <Button size="lg" onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? "Trying…" : "Try again"}
        </Button>
      </main>
    );
  }

  return (
    <EntrySheetProvider>
      <div className="isolate md:flex">
        <Nav />
        <div className="min-w-0 flex-1">
          {user && <SyncStatus />}
          {content}
        </div>
      </div>
    </EntrySheetProvider>
  );
}
