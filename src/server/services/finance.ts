// Management finance: P&L, cash projection, commitments (PRD pp.18–20, 30). Management basis, clearly labelled.
import { prisma } from "../db";
import { type Actor, requirePermission } from "../auth";
import { D, sum } from "@/lib/money";
import * as K from "@/domain/kpi";

export interface Period { from: Date; to: Date }

export async function salesFacts(organizationId: string, p: Period) {
  const lines = await prisma.orderLine.findMany({
    where: { order: { organizationId, status: { in: ["FULFILLED", "PARTIALLY_RETURNED", "RETURNED"] }, fulfilledAt: { gte: p.from, lt: p.to } } },
    include: { returns: true, order: { include: { channel: true } } },
  });
  const sl = lines.map((l) => ({
    quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, unitCost: l.unitCost ?? 0,
    returnedQty: l.returnedQty, restockedQty: l.returns.filter((r) => r.restock).reduce((a, r) => a + r.quantity, 0),
    channel: l.order.channel, orderId: l.orderId, skuId: l.skuId, taxAmount: l.taxAmount,
  }));
  return sl;
}

/** Management P&L. Variable selling costs = channel fee % × net sales + expenses flagged variable-selling. */
export async function managementPnl(actor: Actor, p: Period) {
  requirePermission(actor, "finance:read");
  const sl = await salesFacts(actor.organizationId, p);
  const ns = K.netSales(sl);
  const gross = sum(sl.map((l) => D(l.unitPrice).times(l.quantity)));
  const discounts = sum(sl.map((l) => D(l.discount)));
  const returns = gross.minus(discounts).minus(ns);
  const cg = K.cogs(sl);
  const gp = K.grossProfit(ns, cg);
  const channelFees = sum(sl.map((l) => K.netSales([l]).times(D(l.channel.variableCostPct))));
  const expenses = await prisma.expense.findMany({ where: { organizationId: actor.organizationId, date: { gte: p.from, lt: p.to } } });
  const varExp = sum(expenses.filter((e) => e.isVariableSelling).map((e) => e.amount));
  const opex = sum(expenses.filter((e) => !e.isVariableSelling).map((e) => e.amount));
  const variable = channelFees.plus(varExp);
  const contrib = K.contribution(gp, variable);
  const orders = new Set(sl.map((l) => l.orderId)).size;
  const tax = sum(sl.map((l) => D(l.taxAmount)));
  return {
    basis: "management", calcVersion: K.CALC_VERSION, currency: actor.baseCurrency, period: p,
    grossSales: gross, discounts, returns, netSales: ns, taxCollected: tax, cogs: cg, grossProfit: gp, grossMargin: K.grossMargin(gp, ns),
    channelFees, variableExpenses: varExp, contribution: contrib, operatingExpenses: opex,
    operatingProfit: contrib.minus(opex), // gp − variable − opex: variable costs counted once
    orders, aov: K.aov(ns, orders), units: sl.reduce((a, l) => a + l.quantity - l.returnedQty, 0),
    expenseLines: expenses.length, salesLines: sl.length,
  };
}

export async function cashPosition(organizationId: string, asOf = new Date()) {
  const accounts = await prisma.cashAccount.findMany({ where: { organizationId } });
  const txs = await prisma.cashTransaction.findMany({ where: { organizationId, postedDate: { lte: asOf } } });
  return sum(accounts.map((a) => a.openingBalance)).plus(sum(txs.map((t) => t.amount)));
}

/** 13-week cash: actual opening; committed = unpaid PO schedules & expense due dates; estimated = trailing sales run-rate (assumption, labelled). */
export async function cashForecast(actor: Actor, start = new Date()) {
  requirePermission(actor, "cash:read");
  const opening = await cashPosition(actor.organizationId, start);
  const weekOf = (d: Date) => Math.max(0, Math.floor((d.getTime() - start.getTime()) / (7 * 86400000)));
  const flows: (K.CashFlow & { label: string; source: string })[] = [];
  const sched = await prisma.paymentSchedule.findMany({ where: { paidAt: null, purchaseOrder: { organizationId: actor.organizationId, status: { notIn: ["CANCELLED", "DRAFT", "SUBMITTED"] } } }, include: { purchaseOrder: true } });
  for (const s of sched) if (D(s.amount).gt(0)) { const w = weekOf(s.dueDate); if (w < 13) flows.push({ week: w, amount: D(s.amount).neg().toString(), kind: "committed", label: `${s.purchaseOrder.number} ${s.label}`, source: `payment_schedule:${s.id}` }); }
  const exps = await prisma.expense.findMany({ where: { organizationId: actor.organizationId, paidAt: null, dueDate: { not: null } } });
  for (const e of exps) { const w = weekOf(e.dueDate!); if (w < 13) flows.push({ week: w, amount: D(e.amount).neg().toString(), kind: "committed", label: e.description ?? e.category, source: `expense:${e.id}` }); }
  // Estimated receipts: average weekly net sales incl. tax over the last 8 weeks.
  const from = new Date(start.getTime() - 56 * 86400000);
  const sl = await salesFacts(actor.organizationId, { from, to: start });
  const weekly = K.netSales(sl).div(8).toDecimalPlaces(2);
  if (weekly.gt(0)) for (let w = 0; w < 13; w++) flows.push({ week: w, amount: weekly.toString(), kind: "estimated", label: "Sales receipts (8-week run-rate)", source: "assumption:sales_run_rate" });
  const proj = K.cashProjection(opening, flows);
  return { opening, ...proj, flows, assumptions: ["Sales receipts estimated at trailing 8-week average net sales; no seasonality applied.", "PO payments follow the 30% deposit / 70% balance default terms unless changed.", "Overdue unpaid commitments are placed in week 1."], currency: actor.baseCurrency, asOf: start };
}

export async function openCommitments(organizationId: string) {
  const lines = await prisma.poLine.findMany({ where: { purchaseOrder: { organizationId, status: { in: ["APPROVED", "SENT", "ACKNOWLEDGED", "PARTIALLY_RECEIVED"] } } } });
  return sum(lines.map((l) => D(l.unitPrice).times(l.quantity - l.receivedQty - l.rejectedQty - l.cancelledQty)));
}

export async function inventoryAtCost(organizationId: string) {
  const rows = await prisma.$queryRaw<{ value: string | null; units: number | null }[]>`
    SELECT SUM(m.quantity * m."unitCost")::text AS value, SUM(m.quantity)::int AS units
    FROM "InventoryMovement" m JOIN "Location" l ON l.id = m."locationId"
    WHERE m."organizationId" = ${organizationId}::uuid`;
  return { value: D(rows[0]?.value ?? 0), units: rows[0]?.units ?? 0 };
}
