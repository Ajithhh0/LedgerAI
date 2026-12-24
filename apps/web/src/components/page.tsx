import { ViewTransition, type ReactNode } from "react";

/** Page frame: heading, width and the transition between pages. */
export function Page({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      <main className="mx-auto w-full max-w-3xl px-4 pt-[calc(env(safe-area-inset-top)+2rem)] pb-44 md:px-8 md:pt-12 md:pb-12">
        <h1 className="mb-6 text-3xl font-semibold tracking-tight text-balance">{title}</h1>
        {children}
      </main>
    </ViewTransition>
  );
}
