// CEO command center data (PRD p.5). Every figure traces to source records and carries period + freshness.
import { prisma } from "../db";
import { type Actor, requirePermission } from "../auth";
import { D, sum } from "@/lib/money";
import * as K from "@/domain/kpi";
import { cashForecast, cashPosition, inventoryAtCost, managementPnl, openCommitments, salesFacts } from "./finance";
import { collectionReadiness } from "./collections";

export async function commandCenter(actor: Actor, days = 30) {
  requirePermission(actor, "dashboard:read");
  const to = new Date();
  const from = new Date(to.getTime() - days * 86400000);
  const prevFrom = new Date(from.getTime() - days * 86400000);
  const canFinance = actor.permissions.has("finance:read");
  const [pnl, prev, cash, inv, commit, fc] = await Promise.all([
    canFinance ? managementPnl(actor, { from, to }) : null,
    canFinance ? managementPnl(actor, { from: prevFrom, to: from }) : null,
    canFinance ? cashPosition(actor.organizationId) : null,
    inventoryAtCost(actor.organizationId),
    canFinance ? openCommitments(actor.organizationId) : null,
    actor.permissions.has("cash:read") ? cashForecast(actor) : null,
  ]);
  // weekly revenue trend (13 weeks)
  const weekStart = new Date(to.getTime() - 13 * 7 * 86400000);
  const lines = await salesFacts(actor.organizationId, { from: weekStart, to });
  const linesWithDate = await prisma.orderLine.findMany({ where: { order: { organizationId: actor.organizationId, fulfilledAt: { gte: weekStart, lt: to } } }, select: { id: true, quantity: true, unitPrice: true, discount: true, returnedQty: true, order: { select: { fulfilledAt: true } } } });
  const weeks = Array.from({ length: 13 }, (_, i) => ({ i, start: new Date(weekStart.getTime() + i * 7 * 86400000), net: D(0) }));
  for (const l of linesWithDate) { const w = Math.min(12, Math.floor((l.order.fulfilledAt!.getTime() - weekStart.getTime()) / (7 * 86400000))); weeks[w].net = weeks[w].net.plus(K.netSales([l])); }
  void lines;
  // category contribution (period)
  const catLines = await prisma.orderLine.findMany({ where: { order: { organizationId: actor.organizationId, fulfilledAt: { gte: from, lt: to } } }, include: { returns: true } });
  const skuIds = [...new Set(catLines.map((l) => l.skuId))];
  const skus = await prisma.sku.findMany({ where: { id: { in: skuIds } }, include: { colorway: { include: { style: { include: { category: true } } } } } });
  const skuCat = new Map(skus.map((s) => [s.id, s.colorway.style.category?.name ?? "Uncategorised"]));
  const cats = new Map<string, { ns: ReturnType<typeof D>; cogs: ReturnType<typeof D> }>();
  for (const l of catLines) {
    const c = skuCat.get(l.skuId)!;
    const e = cats.get(c) ?? { ns: D(0), cogs: D(0) };
    const sl = { quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, returnedQty: l.returnedQty, unitCost: l.unitCost ?? 0, restockedQty: l.returns.filter((r) => r.restock).reduce((a, r) => a + r.quantity, 0) };
    e.ns = e.ns.plus(K.netSales([sl])); e.cogs = e.cogs.plus(K.cogs([sl]));
    cats.set(c, e);
  }
  const categories = [...cats.entries()].map(([name, v]) => ({ name, netSales: v.ns, margin: K.grossMargin(v.ns.minus(v.cogs), v.ns) })).sort((a, b) => b.netSales.cmp(a.netSales));
  const collections = await prisma.collection.findMany({ where: { organizationId: actor.organizationId, status: { notIn: ["ARCHIVED", "CLOSED"] } }, orderBy: { targetLaunchDate: "asc" } });
  const readiness = await Promise.all(collections.map((c) => collectionReadiness(actor.organizationId, c.id)));
  const approvals = await prisma.approvalRequest.findMany({ where: { organizationId: actor.organizationId, status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 6 });
  const alerts = await prisma.alert.findMany({ where: { organizationId: actor.organizationId, status: "open" }, orderBy: [{ severity: "asc" }, { lastSeenAt: "desc" }], take: 6 });
  const recent = await prisma.auditEvent.findMany({ where: { organizationId: actor.organizationId }, orderBy: { createdAt: "desc" }, take: 8 });
  const users = await prisma.user.findMany({ where: { id: { in: recent.map((r) => r.actorUserId!).filter(Boolean) } }, select: { id: true, name: true } });
  const lastMovement = await prisma.inventoryMovement.findFirst({ where: { organizationId: actor.organizationId }, orderBy: { postedAt: "desc" }, select: { postedAt: true } });
  const lastOrder = await prisma.salesOrder.findFirst({ where: { organizationId: actor.organizationId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const overdueTasks = await prisma.task.count({ where: { organizationId: actor.organizationId, status: { not: "done" }, forecastEnd: { lt: to } } });
  const aging = await stockAging(actor.organizationId);
  return {
    period: { from, to, days }, pnl, prev, cash, inv, commit, fc, weeks, categories, readiness, approvals, alerts, overdueTasks, aging,
    recent: recent.map((r) => ({ ...r, actorName: users.find((u) => u.id === r.actorUserId)?.name ?? "System" })),
    freshness: { inventory: lastMovement?.postedAt ?? null, sales: lastOrder?.createdAt ?? null, source: "Demo CSV import (no live connector)" },
    totals: { variance: pnl && prev ? pnl.netSales.minus(prev.netSales) : null },
  };
}

/** Stock aging by days since receipt layer (approximation: first receipt date per SKU). */
export async function stockAging(organizationId: string) {
  const rows = await prisma.$queryRaw<{ bucket: string; units: number; value: string }[]>`
    WITH bal AS (
      SELECT "skuId", SUM(quantity) AS qty, SUM(quantity * "unitCost") AS val FROM "InventoryMovement"
      WHERE "organizationId" = ${organizationId}::uuid AND condition = 'SELLABLE' GROUP BY "skuId" HAVING SUM(quantity) > 0),
    first_in AS (SELECT "skuId", MIN("postedAt") AS first_at FROM "InventoryMovement" WHERE "organizationId" = ${organizationId}::uuid AND type = 'RECEIPT' GROUP BY "skuId")
    SELECT CASE WHEN now() - f.first_at < interval '60 days' THEN '0–60 days' WHEN now() - f.first_at < interval '120 days' THEN '61–120 days' ELSE '120+ days' END AS bucket,
      SUM(b.qty)::int AS units, SUM(b.val)::text AS value
    FROM bal b JOIN first_in f USING ("skuId") GROUP BY 1 ORDER BY 1`;
  return rows.map((r) => ({ bucket: r.bucket, units: r.units, value: D(r.value) }));
}
export { sum };
