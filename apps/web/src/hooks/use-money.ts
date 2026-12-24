import { useQuery } from "@tanstack/react-query";
import { formatMoney } from "@/lib/money";
import { meQuery } from "@/lib/queries";

/** The user's currency, and a formatter for it. */
export function useMoney() {
  const { data: user } = useQuery(meQuery);
  const currency = user?.currency ?? "INR";
  return { currency, money: (minor: number) => formatMoney(minor, currency) };
}
