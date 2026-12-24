import type { LucideIcon } from "lucide-react";

export function EmptyState({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: string;
}) {
  return (
    <section className="flex flex-col items-start gap-3 rounded-2xl border border-dashed p-6 md:p-8">
      <Icon className="size-7 text-primary" strokeWidth={1.75} aria-hidden />
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="max-w-prose text-muted-foreground">{children}</p>
    </section>
  );
}
