/** Money is whole minor units (paise) everywhere. These convert only for display and typing. */

const locale = (currency: string) => (currency === "INR" ? "en-IN" : "en");

/** Decimal places the currency uses: 2 for INR, 0 for JPY, 3 for KWD. */
export function currencyDigits(currency: string): number {
  const format = new Intl.NumberFormat("en", { style: "currency", currency });
  return format.resolvedOptions().maximumFractionDigits ?? 2;
}

export function formatMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat(locale(currency), {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    trailingZeroDisplay: "stripIfInteger",
  }).format(minor / 10 ** currencyDigits(currency));
}

export function currencySymbol(currency: string): string {
  const parts = new Intl.NumberFormat(locale(currency), {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  }).formatToParts(0);
  return parts.find((part) => part.type === "currency")?.value ?? currency;
}

const LIMIT = 10 ** 13;

/** Reads "1,234.5" as 123450, digit by digit so nothing is rounded. Null if not an amount. */
export function parseMoney(text: string, currency: string): number | null {
  const digits = currencyDigits(currency);
  const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(text.replace(/[,\s]/g, ""));
  if (!match) return null;
  const [, sign, whole, fraction = ""] = match;
  if ((!whole && !fraction) || fraction.length > digits) return null;
  const minor = Number(whole + fraction.padEnd(digits, "0"));
  if (minor > LIMIT) return null;
  return sign && minor ? -minor : minor;
}

/** The plain number for an input box: 123450 becomes "1234.50". */
export function moneyToInput(minor: number, currency: string): string {
  const digits = currencyDigits(currency);
  const text = String(Math.abs(minor)).padStart(digits + 1, "0");
  const whole = digits ? text.slice(0, -digits) : text;
  const fraction = digits ? text.slice(-digits) : "";
  const shown = Number(fraction) ? `${whole}.${fraction}` : whole;
  return minor < 0 ? `-${shown}` : shown;
}
