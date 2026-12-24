/** Dates are plain YYYY-MM-DD strings in the user's own timezone. */

export const todayIn = (timezone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const utc = (day: string) => new Date(`${day}T00:00:00Z`);

export function dayLabel(day: string, today: string): string {
  const daysAgo = Math.round((utc(today).getTime() - utc(day).getTime()) / 86_400_000);
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
  }).format(utc(day));
}

export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", month: "long" }).format(utc(`${month}-01`));
