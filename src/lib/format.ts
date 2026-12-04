import { D, type Num } from "./money";
import type Decimal from "decimal.js";
export function money(v: Num | null | undefined, currency = "USD", opts: { compact?: boolean } = {}) {
  if (v === null || v === undefined) return "N/A";
  const n = D(v).toNumber();
  const compact = opts.compact && Math.abs(n) >= 10000;
  const dp = currency === "AMD" ? 0 : opts.compact ? 0 : 2;
  return new Intl.NumberFormat("en-US", { style: "currency", currency, notation: compact ? "compact" : "standard", maximumFractionDigits: compact ? 1 : dp, minimumFractionDigits: compact ? 0 : dp }).format(n);
}
export const pct = (v: Decimal | number | null | undefined, dp = 1) => (v === null || v === undefined ? "N/A" : `${(typeof v === "number" ? v * 100 : v.times(100).toNumber()).toFixed(dp)}%`);
export const num = (v: number | null | undefined) => (v === null || v === undefined ? "N/A" : new Intl.NumberFormat("en-US").format(v));
export const date = (d: Date | string | null | undefined) => (d ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Yerevan" }).format(new Date(d)) : "—");
export const dateTime = (d: Date | string | null | undefined) => (d ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Yerevan" }).format(new Date(d)) : "—");
export const humanize = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
