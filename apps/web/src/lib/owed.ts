import type { Account, Budget, CardLoan, Commitment, Person } from "@budget/api-client";

export interface Debt {
  id: string;
  name: string;
  amount: number;
  /** For loans: EMIs still to pay, and the last one's date. */
  left?: number;
  endsOn?: string | null;
  /** For cards: the part of it that is due next. */
  due?: { amount: number; on: string };
  /** True when no loan details were given, so this is every EMI added up, interest included. */
  estimated?: boolean;
}

/**
 * Everything owed, what leaves every month, and what is still to pay before payday.
 * An EMI on a card is part of that card's debt, so it's never added to the total again.
 */
export function whatIsOwed(
  accounts: Account[],
  commitments: Commitment[],
  cardLoans: CardLoan[],
  people: Person[],
  budget: Budget,
) {
  const cards: Debt[] = accounts
    .filter(({ kind }) => kind === "card")
    .map(({ id, name, balance }) => {
      const bill = budget.card_bills.find(({ account_id }) => account_id === id);
      // As on the server: a typed bill wins over a balance that is behind.
      const asked = bill?.typed ? bill.left + bill.later : 0;
      return {
        id,
        name,
        amount: Math.max(-balance, asked),
        due: bill && { amount: bill.left, on: bill.due_on },
      };
    });
  const running = commitments.filter(({ archived, next_due_on }) => !archived && next_due_on);
  const emis = running.filter(({ kind }) => kind === "emi");
  const loans: Debt[] = emis.map((emi) => ({
    id: emi.id,
    name: emi.name,
    amount: emi.loan?.outstanding ?? emi.amount * (emi.installments_left ?? 0),
    left: emi.installments_left ?? undefined,
    endsOn: emi.ends_on,
    estimated: !emi.loan,
  }));
  const friends: Debt[] = people.map(({ id, name, balance }) => ({ id, name, amount: -balance }));
  const debts = [...cards, ...loans, ...friends].filter(({ amount }) => amount > 0);

  const monthly = (items: Commitment[]) =>
    items.reduce((sum, item) => sum + Math.round(item.amount / item.every_months), 0);
  const each = {
    bills: monthly(running.filter(({ kind }) => kind === "bill")),
    emis: monthly(emis),
    cardEmis: cardLoans.reduce((sum, loan) => sum + loan.monthly, 0),
  };
  return {
    debts,
    total: debts.reduce((sum, { amount }) => sum + amount, 0),
    each,
    everyMonth: each.bills + each.emis + each.cardEmis,
    beforePayday:
      budget.allowance.bills + budget.allowance.card_dues + budget.allowance.people_dues,
  };
}
