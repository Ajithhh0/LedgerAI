import type { Person, Transaction, TransactionInput } from "@budget/api-client";

type Entry = Pick<
  Transaction | TransactionInput,
  "kind" | "amount" | "account_id" | "to_account_id" | "shares"
>;

/** What the user spent themselves: all of it, less what others owe them for. */
export const ownPart = (entry: Pick<Entry, "amount" | "shares">) =>
  entry.amount - (entry.shares ?? []).reduce((sum, share) => sum + share.amount, 0);

const isPerson = (people: Person[], id?: string | null) => people.some((p) => p.id === id);

/** An expense others have a part in, or that someone else paid. */
export const isShared = (entry: Entry, people: Person[]) =>
  entry.kind === "expense" && (!!entry.shares?.length || isPerson(people, entry.account_id));

/** Whom a payment settles with, if it's between the user and a person. */
export const settledPerson = (entry: Entry, people: Person[]) =>
  entry.kind === "transfer"
    ? [entry.account_id, entry.to_account_id].find((id) => isPerson(people, id))
    : undefined;

/**
 * Shares a total in proportion to weights, to the last paisa: rounding down leaves a few over,
 * which go to those who lost most by it. Whole-number arithmetic throughout.
 */
export function allocate(total: number, weights: number[]): number[] {
  const whole = weights.reduce((sum, weight) => sum + weight, 0);
  if (whole <= 0) return weights.map(() => 0);
  const parts = weights.map((weight, index) => {
    const exact = BigInt(total) * BigInt(weight);
    return { index, amount: Number(exact / BigInt(whole)), lost: Number(exact % BigInt(whole)) };
  });
  let left = total - parts.reduce((sum, { amount }) => sum + amount, 0);
  for (const part of [...parts].sort((a, b) => b.lost - a.lost || a.index - b.index)) {
    if (left <= 0) break;
    part.amount += 1;
    left -= 1;
  }
  return parts.map(({ amount }) => amount);
}

export interface Item {
  amount: number;
  /** Who had it. Empty means everyone. */
  who: string[];
}

/**
 * Each person's part of a bill split by item. Whatever the total has beyond the items (tax,
 * service, a discount) is shared in proportion to what each had.
 */
export function splitByItem(total: number, items: Item[], everyone: string[]): number[] {
  const had = everyone.map(() => 0);
  for (const { amount, who } of items) {
    const sharing = everyone.map((id) => (!who.length || who.includes(id) ? 1 : 0));
    allocate(amount, sharing).forEach((part, index) => (had[index] += part));
  }
  return allocate(total, had);
}
