import Decimal from "decimal.js";

// All money arithmetic goes through decimal.js — never JS floats (PRD p.29).
Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_EVEN });

export type Num = Decimal.Value | { toString(): string };
export const D = (v: Num | null | undefined): Decimal =>
  v === null || v === undefined ? new Decimal(0) : new Decimal(v.toString());

/** Round to currency minor units (2 dp, banker's rounding). */
export const round2 = (v: Num) => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN);

export const sum = (vals: Num[]) => vals.reduce<Decimal>((a, v) => a.plus(D(v)), new Decimal(0));

export function formatMoney(v: Num | null | undefined, currency = "USD", locale = "en-US") {
  if (v === null || v === undefined) return "N/A";
  const n = D(v).toNumber();
  return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: currency === "AMD" ? 0 : 2 }).format(n);
}

export function formatPct(v: Decimal | null | undefined, dp = 1) {
  if (v === null || v === undefined) return "N/A";
  return `${v.times(100).toFixed(dp)}%`;
}

export { Decimal };
