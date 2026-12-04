// Business rules & KPI dictionary (PRD p.30). Deterministic, unit-tested.
// Every ratio returns null (rendered "N/A") when the denominator is undefined or zero.
import { D, Decimal, Num, sum } from "@/lib/money";

export const CALC_VERSION = "kpi-1.0.0";

export const safeDiv = (n: Num, d: Num): Decimal | null => {
  const dd = D(d);
  return dd.isZero() ? null : D(n).div(dd);
};

export interface SaleLine {
  quantity: number;
  unitPrice: Num;
  discount: Num; // total line discount
  returnedQty?: number;
  unitCost?: Num | null; // carrying cost captured at fulfilment
  restockedQty?: number; // returned units that went back to sellable stock
}

/** Net line revenue excl. tax: qty*price − discount. */
export const lineNet = (l: Pick<SaleLine, "quantity" | "unitPrice" | "discount">) =>
  D(l.unitPrice).times(l.quantity).minus(D(l.discount));

/** Net sales = recognised merchandise revenue − discounts − returns, excl. tax. Returns pro-rated per unit. */
export function netSales(lines: SaleLine[]): Decimal {
  return sum(
    lines.map((l) => {
      const net = lineNet(l);
      const ret = l.returnedQty ?? 0;
      return ret > 0 ? net.minus(net.div(l.quantity).times(ret)) : net;
    }),
  );
}

/** COGS = carrying cost of units sold less reversals for qualifying (restocked) returns. */
export function cogs(lines: SaleLine[]): Decimal {
  return sum(lines.map((l) => D(l.unitCost ?? 0).times(l.quantity - (l.restockedQty ?? 0))));
}

export const grossProfit = (netSalesV: Num, cogsV: Num) => D(netSalesV).minus(D(cogsV));
export const grossMargin = (gp: Num, ns: Num) => safeDiv(gp, ns);
export const contribution = (gp: Num, variableSellingCosts: Num) => D(gp).minus(D(variableSellingCosts));
export const operatingProfit = (gp: Num, operatingExpenses: Num) => D(gp).minus(D(operatingExpenses));

/** Weighted aggregate margin — never an average of per-SKU margins. */
export function weightedMargin(items: { netSales: Num; cogs: Num }[]) {
  const ns = sum(items.map((i) => i.netSales));
  const c = sum(items.map((i) => i.cogs));
  return safeDiv(ns.minus(c), ns);
}

/** Unit economics (PRD p.20 acceptance fixture). */
export function unitEconomics(i: { price: Num; discountPct: Num; landedCost: Num; variableSellingCost: Num }) {
  const net = D(i.price).times(D(1).minus(D(i.discountPct)));
  const gp = net.minus(D(i.landedCost));
  const contrib = gp.minus(D(i.variableSellingCost));
  return { netPrice: net, grossProfit: gp, grossMargin: safeDiv(gp, net), contribution: contrib };
}

export function breakEvenUnits(fixedCosts: Num, unitContribution: Num): Decimal | null {
  const uc = D(unitContribution);
  if (uc.lte(0)) return null;
  return D(fixedCosts).div(uc).ceil();
}

// ── Inventory & buying ──
export const available = (sellableOnHand: number, activeReservations: number) => sellableOnHand - activeReservations;

export function sellThrough(netUnitsSold: number, beginningSellable: number, eligibleReceipts: number, netTransfersIn = 0) {
  return safeDiv(netUnitsSold, beginningSellable + eligibleReceipts + netTransfersIn);
}
export const weeksOfCover = (availableUnits: number, demandPerWeek: Num) => safeDiv(availableUnits, demandPerWeek);
export const turnover = (periodCogs: Num, avgInventoryAtCost: Num) => safeDiv(periodCogs, avgInventoryAtCost);
export const gmroi = (gp: Num, avgInventoryAtCost: Num) => safeDiv(gp, avgInventoryAtCost);

/** OTB at cost = planned ending stock + planned COGS − beginning stock − committed receipts. */
export const openToBuy = (i: { plannedEndingStock: Num; plannedCogs: Num; beginningStock: Num; committedReceipts: Num }) =>
  D(i.plannedEndingStock).plus(D(i.plannedCogs)).minus(D(i.beginningStock)).minus(D(i.committedReceipts));

// ── Cash & budget ──
export interface CashFlow {
  week: number; // 0-based week index
  amount: Num; // + receipt, − payment
  kind: "actual" | "committed" | "estimated";
}
export interface CashWeek {
  week: number;
  opening: Decimal;
  receipts: Decimal;
  payments: Decimal;
  closing: Decimal;
  byKind: Record<CashFlow["kind"], Decimal>;
}
/** Closing = opening + receipts − payments; prior closing becomes next opening. */
export function cashProjection(openingCash: Num, flows: CashFlow[], weeks = 13): { weeks: CashWeek[]; trough: { week: number; closing: Decimal } } {
  const out: CashWeek[] = [];
  let opening = D(openingCash);
  for (let w = 0; w < weeks; w++) {
    const f = flows.filter((x) => x.week === w);
    const receipts = sum(f.filter((x) => D(x.amount).gt(0)).map((x) => x.amount));
    const payments = sum(f.filter((x) => D(x.amount).lt(0)).map((x) => D(x.amount).abs()));
    const byKind = { actual: D(0), committed: D(0), estimated: D(0) };
    for (const x of f) byKind[x.kind] = byKind[x.kind].plus(D(x.amount));
    const closing = opening.plus(receipts).minus(payments);
    out.push({ week: w, opening, receipts, payments, closing, byKind });
    opening = closing;
  }
  const trough = out.reduce((m, w) => (w.closing.lt(m.closing) ? { week: w.week, closing: w.closing } : m), {
    week: out[0]?.week ?? 0,
    closing: out[0]?.closing ?? D(openingCash),
  });
  return { weeks: out, trough };
}

export const budgetVariance = (actual: Num, budget: Num) => D(actual).minus(D(budget));
export const uncommittedBudget = (approved: Num, actualCost: Num, outstandingCommitments: Num) =>
  D(approved).minus(D(actualCost)).minus(D(outstandingCommitments));

// ── Marketing & retail ──
export const roas = (attributedRevenue: Num, adSpend: Num) => safeDiv(attributedRevenue, adSpend);
export const mer = (totalNetSales: Num, totalMarketingSpend: Num) => safeDiv(totalNetSales, totalMarketingSpend);
export const cac = (acqSpend: Num, newCustomers: number) => safeDiv(acqSpend, newCustomers);
export const aov = (ns: Num, distinctOrders: number) => safeDiv(ns, distinctOrders);
/** Conversion is unavailable (null), not zero, when footfall is missing. */
export const conversion = (orders: number, visits: number | null | undefined) =>
  visits === null || visits === undefined ? null : safeDiv(orders, visits);

// ── Operations ──
export const onTimeDelivery = (onTimeLines: number, dueLines: number) => safeDiv(onTimeLines, dueLines);
export const defectRate = (defective: number, inspected: number) => safeDiv(defective, inspected);
export const returnRate = (returned: number, sold: number) => safeDiv(returned, sold);
export function wape(pairs: { forecast: Num; actual: Num }[]) {
  return safeDiv(sum(pairs.map((p) => D(p.forecast).minus(D(p.actual)).abs())), sum(pairs.map((p) => p.actual)));
}

/** Reorder = max(0, lead-time demand + safety stock − inventory position), rounded up to MOQ/pack. */
export function suggestedReorder(i: { weeklyDemand: Num; leadTimeWeeks: Num; safetyStock: number; inventoryPosition: number; packSize?: number; moq?: number }) {
  const ltd = D(i.weeklyDemand).times(D(i.leadTimeWeeks));
  let q = Decimal.max(0, ltd.plus(i.safetyStock).minus(i.inventoryPosition)).ceil().toNumber();
  if (q === 0) return 0;
  if (i.packSize && i.packSize > 1) q = Math.ceil(q / i.packSize) * i.packSize;
  if (i.moq && q < i.moq) q = i.moq;
  return q;
}
