import type { StatementLine } from "@budget/api-client";

/** Lines with the same name, answered together: a month of UPI repeats the same few shops. */
export interface Group {
  key: string;
  name: string;
  moneyIn: boolean;
  lines: StatementLine[];
  total: number;
}

export function groupLines(lines: StatementLine[]): Group[] {
  const groups = new Map<string, Group>();
  for (const line of lines) {
    // Ones that pay a planned bill, or look already added, need looking at one by one.
    const alone = line.settles || line.status === "entered";
    const key = `${line.money_in} ${line.kind} ${line.description}${alone ? ` ${line.index}` : ""}`;
    const group = groups.get(key) ?? {
      key,
      name: line.description,
      moneyIn: line.money_in,
      lines: [],
      total: 0,
    };
    group.lines.push(line);
    group.total += line.amount;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total);
}

/** Where a line goes: a category or another account, as the value of one dropdown. */
export type Place = "" | `category:${string}` | `account:${string}`;

export const suggestedPlace = (line: StatementLine): Place =>
  line.category_id
    ? `category:${line.category_id}`
    : line.other_account_id
      ? `account:${line.other_account_id}`
      : "";

export function placeFields(place: Place) {
  const id = place.slice(place.indexOf(":") + 1);
  return place.startsWith("account:") ? { other_account_id: id } : { category_id: id };
}
