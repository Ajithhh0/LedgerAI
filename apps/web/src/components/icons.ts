import {
  ArrowLeftRight,
  Banknote,
  Bus,
  Clapperboard,
  Coffee,
  CreditCard,
  Ellipsis,
  Fuel,
  Gift,
  GraduationCap,
  HandCoins,
  HeartPulse,
  House,
  Landmark,
  Percent,
  Plane,
  ReceiptText,
  Scale,
  ShoppingBag,
  ShoppingBasket,
  Utensils,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { MoneyKind, Transaction } from "@budget/api-client";

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  groceries: ShoppingBasket,
  takeout: Utensils,
  tea_snacks: Coffee,
  transport: Bus,
  fuel: Fuel,
  bills: ReceiptText,
  rent: House,
  emi: Landmark,
  shopping: ShoppingBag,
  health: HeartPulse,
  entertainment: Clapperboard,
  travel: Plane,
  education: GraduationCap,
  gifts: Gift,
  salary: Banknote,
  interest: Percent,
  other_income: HandCoins,
};

export const categoryIcon = (key: string | null | undefined): LucideIcon =>
  CATEGORY_ICONS[key ?? ""] ?? Ellipsis;

export const accountIcons: Record<MoneyKind, LucideIcon> = {
  bank: Landmark,
  cash: Wallet,
  card: CreditCard,
};

export const kindIcon = (kind: Transaction["kind"]): LucideIcon =>
  kind === "transfer" ? ArrowLeftRight : Scale;
