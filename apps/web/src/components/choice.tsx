import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

const chip =
  "flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-input px-4 text-sm font-medium transition-[background-color,border-color,color,scale] select-none active:scale-95 has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50";

/** A radio group shown as chips: every option visible, one tap to choose. */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string; icon?: LucideIcon }[];
  value: T | undefined;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(({ value: option, label: text, icon: Icon }) => (
          <label key={option} className={chip}>
            <input
              type="radio"
              name={label}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {Icon && <Icon className="size-4" aria-hidden />}
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The same chips, any number of them at once. */
export function MultiChoice({
  label,
  hideLabel,
  options,
  values,
  onToggle,
}: {
  label: string;
  hideLabel?: boolean;
  options: { value: string; label: string }[];
  values: string[];
  onToggle: (value: string) => void;
}) {
  return (
    <fieldset>
      <legend className={hideLabel ? "sr-only" : "mb-2 text-sm font-medium"}>{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(({ value, label: text }) => (
          <label key={value} className={chip}>
            <input
              type="checkbox"
              checked={values.includes(value)}
              onChange={() => onToggle(value)}
              className="sr-only"
            />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function CheckRow({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-5 accent-primary"
      />
      <span>{children}</span>
    </label>
  );
}
