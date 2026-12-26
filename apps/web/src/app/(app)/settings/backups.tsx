"use client";

import { useQuery } from "@tanstack/react-query";
import { dayIn, dayLabel, daysBetween, timeIn, todayIn } from "@/lib/dates";
import { backupQuery } from "@/lib/queries";

export function Backups({ timezone }: { timezone: string }) {
  const { data } = useQuery(backupQuery);
  if (!data) return null;

  const at = data.last_at;
  const today = todayIn(timezone);
  const day = at && dayIn(at, timezone);
  const late = !day || daysBetween(day, today) > 2;
  return (
    <div className="space-y-1">
      <h2 className="font-medium">Backups</h2>
      <p className={late ? "font-medium text-destructive" : undefined}>
        {at && day
          ? `Last backed up: ${dayLabel(day, today)}, ${timeIn(at, timezone)}.`
          : "Nothing is backed up yet."}
        {late && " Start the app again where it runs, and look for a message about backups."}
      </p>
      <p className="max-w-prose text-sm text-muted-foreground">
        Made every day on the computer or server that runs the app.
      </p>
    </div>
  );
}
