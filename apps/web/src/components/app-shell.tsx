"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarCheck,
  ChartPie,
  Landmark,
  PiggyBank,
  ReceiptText,
  ChartColumn,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { EntrySheetProvider } from "@/components/entry-sheet";
import { SyncStatus } from "@/components/sync";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useHydrated } from "@/hooks/use-hydrated";
import { ApiError } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import {
  accountsQuery,
  budgetQuery,
  cardLoansQuery,
  categoriesQuery,
  commitmentsQuery,
  forecastQuery,
  meQuery,
  peopleQuery,
  piggyBanksQuery,
  spendingQuery,
  streakQuery,
  transactionsQuery,
} from "@/lib/queries";
import { switchSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const NAV: { href: string; label: string; icon: LucideIcon; wideOnly?: boolean }[] = [
  { href: "/", label: "Today", icon: CalendarCheck },
  { href: "/activity", label: "Activity", icon: ReceiptText },
  // Six tabs is all a phone has room for. There, Today links to the others.
  { href: "/accounts", label: "Accounts", icon: Landmark, wideOnly: true },
  { href: "/spending", label: "Spending", icon: ChartColumn, wideOnly: true },
  { href: "/budget", label: "Budget", icon: ChartPie },
  { href: "/split", label: "Split", icon: Users },
  { href: "/savings", label: "Savings", icon: PiggyBank },
  { href: "/settings", label: "Settings", icon: Settings },
];

/** Floating tab bar on phones, sidebar from tablet width up. */
function Nav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-10 bg-linear-to-t from-background from-40% to-transparent px-3 pt-6 pb-(--tabs-bottom) md:pointer-events-auto md:sticky md:inset-x-auto md:top-0 md:h-dvh md:w-56 md:shrink-0 md:border-r md:bg-none md:py-8"
    >
      <p className="mb-6 hidden px-3 text-lg font-semibold tracking-tight md:block">LedgerAI</p>
      <ul className="pointer-events-auto isolate mx-auto flex h-(--tabs-height) max-w-md gap-0.5 rounded-3xl border bg-popover p-1.5 shadow-lg shadow-black/10 md:h-auto md:max-w-none md:flex-col md:gap-1 md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none dark:shadow-black/40">
        {NAV.map(({ href, label, icon: Icon, wideOnly }) => {
          const active = pathname === href;
          return (
            <li key={href} className={cn("min-w-0 flex-1", wideOnly && "hidden md:block")}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-full flex-col items-center justify-center gap-0.5 rounded-[1.125rem] text-[0.6875rem] font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 md:h-11 md:flex-row md:justify-start md:gap-3 md:rounded-xl md:px-3 md:text-base",
                  active &&
                    "text-primary-foreground hover:text-primary-foreground md:text-primary md:hover:text-primary",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="nav-active"
                    transition={{ type: "spring", stiffness: 480, damping: 38 }}
                    className="absolute inset-0 -z-10 rounded-[1.125rem] bg-primary md:rounded-xl md:bg-accent"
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
  useQuery({ ...peopleQuery, enabled: !!user });
  const signedOut = error instanceof ApiError && error.status === 401;

  useEffect(() => {
    if (signedOut) void switchSession(client, "/login");
  }, [client, signedOut]);

  const userId = user?.id;
  const timezone = user?.timezone;
  useEffect(() => {
    // What the other pages show first, so they open complete instead of filling in.
    if (!userId || !timezone) return;
    // Once the page being looked at has had its turn.
    const later = setTimeout(() => {
      void client.prefetchQuery(budgetQuery);
      void client.prefetchQuery(commitmentsQuery);
      void client.prefetchQuery(cardLoansQuery);
      void client.prefetchQuery(streakQuery);
      void client.prefetchQuery(accountsQuery);
      void client.prefetchQuery(forecastQuery);
      void client.prefetchQuery(piggyBanksQuery);
      void client.prefetchQuery(spendingQuery(todayIn(timezone).slice(0, 7)));
      void client.prefetchInfiniteQuery(transactionsQuery);
    }, 1000);
    return () => clearTimeout(later);
  }, [client, userId, timezone]);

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
