import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";

/** The platform's own picker: on phones it beats any custom dropdown for long lists. */
export function NativeSelect(props: ComponentProps<"select">) {
  return (
    <div className="relative">
      <select
        {...props}
        className="h-11 w-full appearance-none rounded-lg border border-input bg-transparent pr-9 pl-3 text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 md:text-sm dark:bg-input/30 [&>option]:bg-popover [&>option]:text-popover-foreground"
      />
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
    </div>
  );
}
