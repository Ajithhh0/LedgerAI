import type { ComponentProps, ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

export function TextField({
  id,
  label,
  hint,
  onValue,
  ...props
}: { id: string; label: string; hint?: ReactNode; onValue: (value: string) => void } & Omit<
  ComponentProps<"input">,
  "id" | "onChange"
>) {
  return (
    <Field id={id} label={label} hint={hint}>
      <Input
        id={id}
        onChange={(event) => onValue(event.target.value)}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={props.type === "date" ? "appearance-none" : undefined}
        {...props}
      />
    </Field>
  );
}

/** For amounts and other decimals: opens the number pad on phones. */
export const NumberField = (props: ComponentProps<typeof TextField>) => (
  <TextField inputMode="decimal" autoComplete="off" placeholder="0" {...props} />
);

/** Buttons that stay in view at the bottom of a sheet, with any error beside them. */
export function FormActions({
  error,
  className,
  children,
}: {
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "sticky bottom-0 -mx-4 flex flex-wrap gap-3 border-t bg-background px-4 py-3 md:-mx-6 md:px-6",
        className,
      )}
    >
      {error && (
        <p role="alert" className="w-full text-destructive">
          {error}
        </p>
      )}
      {children}
    </div>
  );
}
