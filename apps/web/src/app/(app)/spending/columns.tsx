"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { useMoney } from "@/hooks/use-money";
import { niceMax } from "@/lib/chart";
import { currencyDigits } from "@/lib/money";
import { cn } from "@/lib/utils";

export interface Column {
  key: string;
  /** Under the axis. Left out where labels would crowd. */
  tick?: string;
  /** In full, for the reading and the table. */
  name: string;
  value: number;
}

/**
 * Columns over time. Sliding a finger or the pointer across, or the arrow keys, reads out any
 * one of them. The reading sits above the plot, where a finger doesn't cover it.
 */
export function Columns({
  label,
  columns,
  resting,
  heading,
}: {
  label: string;
  columns: Column[];
  /** What the reading says when nothing is picked. */
  resting: string;
  heading: string;
}) {
  const { money, currency } = useMoney();
  const [picked, setPicked] = useState<string>();
  const index = columns.findIndex(({ key }) => key === picked);
  const chosen = columns[index];
  const unit = 10 ** currencyDigits(currency);
  const top = niceMax(Math.max(0, ...columns.map(({ value }) => value)) / unit) * unit;

  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = Math.floor(((event.clientX - box.left) / box.width) * columns.length);
    setPicked(columns[Math.max(0, Math.min(columns.length - 1, at))]?.key);
  };
  const move = (event: KeyboardEvent) => {
    const now = index < 0 ? columns.length - 1 : index;
    const next = {
      ArrowLeft: index < 0 ? now : now - 1,
      ArrowRight: index < 0 ? now : now + 1,
      Home: 0,
      End: columns.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setPicked(columns[Math.max(0, Math.min(columns.length - 1, next))].key);
  };

  return (
    <div>
      <p className="mb-4 min-h-6 tabular-nums" aria-hidden>
        {chosen ? (
          <>
            <span className="font-semibold">{money(chosen.value)}</span>{" "}
            <span className="text-muted-foreground">{chosen.name}</span>
          </>
        ) : (
          <span className="text-muted-foreground">{resting}</span>
        )}
      </p>
      <div className="flex gap-2">
        <div
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={columns.length - 1}
          aria-valuenow={index < 0 ? columns.length - 1 : index}
          aria-valuetext={chosen ? `${chosen.name}: ${money(chosen.value)}` : resting}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={(event) => event.pointerType === "mouse" && setPicked(undefined)}
          onKeyDown={move}
          onBlur={() => setPicked(undefined)}
          className="relative min-w-0 flex-1 touch-pan-y rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <div className="relative h-40">
            <div className="absolute inset-x-0 top-0 border-t" />
            <div className="absolute inset-x-0 top-1/2 border-t" />
            <div className="absolute inset-x-0 bottom-0 border-t border-input" />
            <div className="absolute inset-0 flex">
              {columns.map((column) => (
                <div
                  key={column.key}
                  className="flex h-full min-w-0 flex-1 items-end justify-center px-px"
                >
                  <div
                    style={{ height: `${(Math.max(0, column.value) / top) * 100}%` }}
                    className={cn(
                      "w-full max-w-6 rounded-t-[4px] bg-primary transition-[height,opacity] duration-300 motion-reduce:transition-none",
                      column.value > 0 && "min-h-0.5",
                      chosen && chosen.key !== column.key && "opacity-40",
                    )}
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="flex h-6 pt-1.5 text-xs text-muted-foreground tabular-nums" aria-hidden>
            {columns.map((column) => (
              <span key={column.key} className="flex min-w-0 flex-1 justify-center">
                <span className="whitespace-nowrap">{column.tick}</span>
              </span>
            ))}
          </div>
        </div>
        <div
          className="flex h-40 flex-col justify-between text-xs text-muted-foreground tabular-nums"
          aria-hidden
        >
          <span className="-translate-y-1/2">{money(top)}</span>
          <span>{money(top / 2)}</span>
          <span className="translate-y-1/2">{money(0)}</span>
        </div>
      </div>
      <details className="mt-1">
        <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-lg text-sm text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
          Show as a table
        </summary>
        <table className="w-full max-w-sm text-left tabular-nums">
          <thead className="text-sm text-muted-foreground">
            <tr>
              <th className="py-1 font-medium">{heading}</th>
              <th className="py-1 text-right font-medium">Spent</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {columns.map((column) => (
              <tr key={column.key}>
                <td className="py-1.5">{column.name}</td>
                <td className="py-1.5 text-right">{money(column.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
