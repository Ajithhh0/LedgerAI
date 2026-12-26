/** Dates are plain YYYY-MM-DD strings in the user's own timezone. */

export const todayIn = (timezone: string) => dayIn(new Date(), timezone);

/** The day it was somewhere at a moment in time. */
export const dayIn = (moment: Date | string, timezone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(moment));

/** "11:54 am" */
export const timeIn = (moment: string, timezone: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: timezone, timeStyle: "short" }).format(
    new Date(moment),
  );

const utc = (day: string) => new Date(`${day}T00:00:00Z`);

export function dayLabel(day: string, today: string): string {
  const daysAgo = Math.round((utc(today).getTime() - utc(day).getTime()) / 86_400_000);
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  if (daysAgo === -1) return "Tomorrow";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
  }).format(utc(day));
}

export const addDays = (day: string, count: number) =>
  new Date(utc(day).getTime() + count * 86_400_000).toISOString().slice(0, 10);

/** "M" to "S", for columns of a week. */
export const weekdayLetter = (day: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "narrow" }).format(utc(day));

export const daysBetween = (from: string, to: string) =>
  Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);

/** "1 Jan", for dates that are always close by. */
export const shortDate = (day: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short" })
    .format(utc(day))
    .replace(" ", "\u00a0"); // never split over two lines

export const monthAndYear = (day: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    utc(day),
  );

export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", month: "long" }).format(utc(`${month}-01`));
