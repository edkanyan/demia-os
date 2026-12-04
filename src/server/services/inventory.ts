// Inventory ledger (PRD pp.15, 28). One immutable movement ledger; balances are derived, never set.
// Available = sellable on-hand − active reservations. Concurrency: per SKU/location advisory lock.
import { Prisma, type StockCondition, type MovementType } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { audit } from "../audit";
import { type Actor, requireLocation, requirePermission } from "../auth";
import { invalid, notFound, precondition } from "../errors";
import { D } from "@/lib/money";
import { registerApprovalHandler, requestApproval } from "./approvals";

export async function lockSkuLocation(tx: Tx, skuId: string, locationId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${skuId + ":" + locationId}))`;
}

export async function onHand(tx: Tx, organizationId: string, skuId: string, locationId: string, condition: StockCondition = "SELLABLE") {
  const r = await tx.inventoryMovement.aggregate({ where: { organizationId, skuId, locationId, condition }, _sum: { quantity: true } });
  return r._sum.quantity ?? 0;
}
export async function reserved(tx: Tx, organizationId: string, skuId: string, locationId: string) {
  const r = await tx.reservation.aggregate({ where: { organizationId, skuId, locationId, status: "active" }, _sum: { quantity: true } });
  return r._sum.quantity ?? 0;
}
export async function availableQty(tx: Tx, organizationId: string, skuId: string, locationId: string) {
  return (await onHand(tx, organizationId, skuId, locationId)) - (await reserved(tx, organizationId, skuId, locationId));
}

/** Moving-average carrying cost from cost layers (PRD: cost layers per SKU). */
export async function carryingCost(tx: Tx, skuId: string) {
  const layers = await tx.costLayer.findMany({ where: { skuId } });
  const qty = layers.reduce((a, l) => a + l.quantity, 0);
  if (!qty) return null;
  return layers.reduce((a, l) => a.plus(D(l.unitCost).times(l.quantity)), D(0)).div(qty).toDecimalPlaces(4);
}

export interface PostMovement {
  idempotencyKey: string;
  type: MovementType;
  skuId: string;
  locationId: string;
  condition: StockCondition;
  quantity: number;
  unitCost: string;
  currency: string;
  sourceType?: string;
  sourceId?: string;
  transferId?: string;
  reversesId?: string;
  reason?: string;
  postedAt?: Date; // source event timestamp for imports
}
/** Idempotent post: a replayed key returns the existing movement without double counting. */
export async function postMovement(tx: Tx, actor: Actor, m: PostMovement, opts: { allowNegative?: boolean } = {}) {
  const existing = await tx.inventoryMovement.findUnique({ where: { organizationId_idempotencyKey: { organizationId: actor.organizationId, idempotencyKey: m.idempotencyKey } } });
  if (existing) return { movement: existing, replayed: true };
  if (!Number.isInteger(m.quantity) || m.quantity === 0) throw invalid("Movement quantity must be a non-zero whole number");
  await lockSkuLocation(tx, m.skuId, m.locationId);
  if (m.quantity < 0 && !opts.allowNegative) {
    const have = m.condition === "SELLABLE" ? await availableQty(tx, actor.organizationId, m.skuId, m.locationId) : await onHand(tx, actor.organizationId, m.skuId, m.locationId, m.condition);
    if (have + m.quantity < 0) throw precondition(`Insufficient stock: ${have} available, ${-m.quantity} requested`);
  }
  const movement = await tx.inventoryMovement.create({ data: { organizationId: actor.organizationId, actorId: actor.userId, ...m } });
  return { movement, replayed: false };
}

export async function stockMatrix(actor: Actor, f: { locationId?: string; q?: string } = {}) {
  requirePermission(actor, "inventory:read");
  const locScope = actor.locationScope;
  const rows = await prisma.$queryRaw<{ skuId: string; locationId: string; condition: StockCondition; on_hand: number }[]>`
    SELECT "skuId", "locationId", condition, SUM(quantity)::int AS on_hand FROM "InventoryMovement"
    WHERE "organizationId" = ${actor.organizationId}::uuid
    ${f.locationId ? Prisma.sql`AND "locationId" = ${f.locationId}::uuid` : Prisma.empty}
    ${locScope ? Prisma.sql`AND "locationId" = ANY(${locScope}::uuid[])` : Prisma.empty}
    GROUP BY "skuId", "locationId", condition`;
  const res = await prisma.reservation.groupBy({ by: ["skuId", "locationId"], where: { organizationId: actor.organizationId, status: "active" }, _sum: { quantity: true } });
  const inbound = await prisma.poLine.findMany({ where: { purchaseOrder: { organizationId: actor.organizationId, status: { in: ["APPROVED", "SENT", "ACKNOWLEDGED", "PARTIALLY_RECEIVED"] } } }, select: { skuId: true, quantity: true, receivedQty: true, rejectedQty: true, cancelledQty: true } });
  const map = new Map<string, { skuId: string; locationId: string; sellable: number; quarantine: number; damaged: number; reserved: number }>();
  for (const r of rows) {
    const k = `${r.skuId}|${r.locationId}`;
    const e = map.get(k) ?? { skuId: r.skuId, locationId: r.locationId, sellable: 0, quarantine: 0, damaged: 0, reserved: 0 };
    if (r.condition === "SELLABLE") e.sellable += r.on_hand; else if (r.condition === "QUARANTINE") e.quarantine += r.on_hand; else e.damaged += r.on_hand;
    map.set(k, e);
  }
  for (const r of res) { const e = map.get(`${r.skuId}|${r.locationId}`); if (e) e.reserved = r._sum.quantity ?? 0; }
  const inboundBySku = new Map<string, number>();
  for (const l of inbound) inboundBySku.set(l.skuId, (inboundBySku.get(l.skuId) ?? 0) + (l.quantity - l.receivedQty - l.rejectedQty - l.cancelledQty));
  return { balances: [...map.values()].map((b) => ({ ...b, available: b.sellable - b.reserved })), inboundBySku };
}

// ── Reservations ──
export async function reserve(tx: Tx, actor: Actor, r: { skuId: string; locationId: string; quantity: number; orderLineId?: string }) {
  if (!Number.isInteger(r.quantity) || r.quantity <= 0) throw invalid("Reservation must be a positive whole number");
  await lockSkuLocation(tx, r.skuId, r.locationId);
  const avail = await availableQty(tx, actor.organizationId, r.skuId, r.locationId);
  if (avail < r.quantity) throw precondition(`Cannot reserve ${r.quantity}: only ${avail} available`);
  return tx.reservation.create({ data: { organizationId: actor.organizationId, ...r } });
}

// ── Transfers via in-transit location ──
async function inTransitLocation(tx: Tx, organizationId: string) {
  const l = await tx.location.findFirst({ where: { organizationId, type: "IN_TRANSIT" } });
  if (!l) throw precondition("No in-transit location is configured");
  return l;
}
export async function createTransfer(actor: Actor, t: { skuId: string; fromLocationId: string; toLocationId: string; quantity: number; idempotencyKey: string }) {
  requirePermission(actor, "inventory:create");
  requireLocation(actor, t.fromLocationId);
  if (t.fromLocationId === t.toLocationId) throw invalid("Origin and destination must differ");
  return prisma.$transaction(async (tx) => {
    const dup = await tx.inventoryMovement.findUnique({ where: { organizationId_idempotencyKey: { organizationId: actor.organizationId, idempotencyKey: `${t.idempotencyKey}:out` } } });
    if (dup) return tx.transfer.findUniqueOrThrow({ where: { id: dup.transferId! } });
    const sku = await tx.sku.findFirst({ where: { id: t.skuId, organizationId: actor.organizationId } });
    if (!sku) throw notFound("SKU");
    const transit = await inTransitLocation(tx, actor.organizationId);
    const count = await tx.transfer.count({ where: { organizationId: actor.organizationId } });
    const transfer = await tx.transfer.create({ data: { organizationId: actor.organizationId, number: `TR-${String(count + 1).padStart(5, "0")}`, skuId: t.skuId, fromLocationId: t.fromLocationId, toLocationId: t.toLocationId, quantity: t.quantity, createdById: actor.userId } });
    const cost = (await carryingCost(tx, t.skuId)) ?? D(0);
    await postMovement(tx, actor, { idempotencyKey: `${t.idempotencyKey}:out`, type: "TRANSFER_OUT", skuId: t.skuId, locationId: t.fromLocationId, condition: "SELLABLE", quantity: -t.quantity, unitCost: cost.toString(), currency: actor.baseCurrency, sourceType: "transfer", sourceId: transfer.id, transferId: transfer.id });
    await postMovement(tx, actor, { idempotencyKey: `${t.idempotencyKey}:transit`, type: "TRANSFER_IN", skuId: t.skuId, locationId: transit.id, condition: "SELLABLE", quantity: t.quantity, unitCost: cost.toString(), currency: actor.baseCurrency, sourceType: "transfer", sourceId: transfer.id, transferId: transfer.id });
    await audit(tx, actor, { action: "transfer.dispatched", resourceType: "transfer", resourceId: transfer.id, after: transfer });
    return transfer;
  });
}
export async function receiveTransfer(actor: Actor, transferId: string) {
  requirePermission(actor, "inventory:edit");
  return prisma.$transaction(async (tx) => {
    const tr = await tx.transfer.findFirst({ where: { id: transferId, organizationId: actor.organizationId } });
    if (!tr) throw notFound("Transfer");
    requireLocation(actor, tr.toLocationId);
    if (tr.status === "received") return tr; // idempotent
    if (tr.status !== "in_transit") throw precondition("Transfer is not in transit");
    const transit = await inTransitLocation(tx, actor.organizationId);
    const cost = (await carryingCost(tx, tr.skuId)) ?? D(0);
    await postMovement(tx, actor, { idempotencyKey: `transfer:${tr.id}:transit-out`, type: "TRANSFER_OUT", skuId: tr.skuId, locationId: transit.id, condition: "SELLABLE", quantity: -tr.quantity, unitCost: cost.toString(), currency: actor.baseCurrency, sourceType: "transfer", sourceId: tr.id, transferId: tr.id }, { allowNegative: false });
    await postMovement(tx, actor, { idempotencyKey: `transfer:${tr.id}:in`, type: "TRANSFER_IN", skuId: tr.skuId, locationId: tr.toLocationId, condition: "SELLABLE", quantity: tr.quantity, unitCost: cost.toString(), currency: actor.baseCurrency, sourceType: "transfer", sourceId: tr.id, transferId: tr.id });
    const updated = await tx.transfer.update({ where: { id: tr.id }, data: { status: "received", receivedAt: new Date() } });
    await audit(tx, actor, { action: "transfer.received", resourceType: "transfer", resourceId: tr.id });
    return updated;
  });
}

// ── Adjustments (count discrepancies) — require approval ──
export async function requestAdjustment(actor: Actor, a: { skuId: string; locationId: string; quantity: number; reason: string }) {
  requirePermission(actor, "inventory_adjustment:submit");
  requireLocation(actor, a.locationId);
  if (!a.reason?.trim()) throw invalid("A reason is required");
  if (!Number.isInteger(a.quantity) || a.quantity === 0) throw invalid("Adjustment must be a non-zero whole number");
  return prisma.$transaction(async (tx) => {
    const sku = await tx.sku.findFirst({ where: { id: a.skuId, organizationId: actor.organizationId } });
    if (!sku) throw notFound("SKU");
    const cost = (await carryingCost(tx, a.skuId)) ?? D(0);
    return requestApproval(tx, actor, { type: "inventory_adjustment", targetType: "inventory_adjustment", targetId: crypto.randomUUID(), targetVersion: 1, snapshot: { ...a, sku: sku.code, unitCost: cost.toString() }, title: `Stock adjustment ${sku.code} ${a.quantity > 0 ? "+" : ""}${a.quantity}`, amount: cost.times(Math.abs(a.quantity)).toString(), currency: actor.baseCurrency, requiredPermission: "inventory_adjustment:approve" });
  });
}
registerApprovalHandler("inventory_adjustment", async (tx, actor, req, decision) => {
  if (decision !== "approve") return;
  const s = req.snapshot as { skuId: string; locationId: string; quantity: number; reason: string; unitCost: string };
  await postMovement(tx, actor, { idempotencyKey: `adjustment:${req.targetId}`, type: "ADJUSTMENT", skuId: s.skuId, locationId: s.locationId, condition: "SELLABLE", quantity: s.quantity, unitCost: s.unitCost, currency: actor.baseCurrency, sourceType: "approval", sourceId: req.targetId, reason: s.reason });
});

/** Correct a posted movement by reversal (posted movements are immutable). */
export async function reverseMovement(actor: Actor, movementId: string, reason: string) {
  requirePermission(actor, "inventory:administer");
  if (!reason?.trim()) throw invalid("A reason is required");
  return prisma.$transaction(async (tx) => {
    const m = await tx.inventoryMovement.findFirst({ where: { id: movementId, organizationId: actor.organizationId } });
    if (!m) throw notFound("Movement");
    return postMovement(tx, actor, { idempotencyKey: `reversal:${m.id}`, type: "REVERSAL", skuId: m.skuId, locationId: m.locationId, condition: m.condition, quantity: -m.quantity, unitCost: m.unitCost.toString(), currency: m.currency, sourceType: "movement", sourceId: m.id, reversesId: m.id, reason });
  });
}
