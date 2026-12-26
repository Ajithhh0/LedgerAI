import { ViewTransition, type ReactNode } from "react";

/** Page frame: heading, width and the transition between pages. */
export function Page({
  title,
  action,
  children,
}: {
  title: ReactNode;
  /** The page's main button, if it has one. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      <main className="mx-auto w-full max-w-3xl px-4 pt-[calc(env(safe-area-inset-top)+2rem)] pb-[calc(var(--tabs-bottom)+var(--tabs-height)+6rem)] md:px-8 md:pt-12 md:pb-12">
        <header className="mb-6 flex items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
          {action}
        </header>
        {children}
      </main>
    </ViewTransition>
  );
}
