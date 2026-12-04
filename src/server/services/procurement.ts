// Suppliers, purchase orders, production and receiving (PRD pp.11–13, W02, W03).
import { z } from "zod";
import type { ProductionStage } from "@prisma/client";
import { prisma, type Tx } from "../db";
import { audit } from "../audit";
import { type Actor, requireLocation, requirePermission } from "../auth";
import { conflict, invalid, notFound, precondition } from "../errors";
import { D, sum } from "@/lib/money";
import { approvedTechPack } from "./product";
import { registerApprovalHandler, registerVersionReader, requestApproval } from "./approvals";
import { postMovement } from "./inventory";

/** Assumption (labelled in UI): 30% deposit at approval, 70% balance at due date. Configurable later. */
export const DEFAULT_PAYMENT_TERMS = { depositPct: "0.30" };

export const supplierSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9-]+$/), legalName: z.string().trim().min(2).max(200), country: z.string().length(2).optional().nullable(),
  currency: z.string().length(3), moqUnits: z.number().int().min(0).optional().nullable(), leadTimeDays: z.number().int().min(0).optional().nullable(),
  paymentTerms: z.string().max(120).optional().nullable(), incoterm: z.string().max(20).optional().nullable(), contactEmail: z.string().email().optional().nullable(), capabilities: z.array(z.string()).default([]),
});
export async function createSupplier(actor: Actor, input: z.input<typeof supplierSchema>) {
  requirePermission(actor, "supplier:create");
  const i = supplierSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    if (await tx.supplier.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code: i.code.toUpperCase() } } })) throw conflict("Supplier code exists");
    const s = await tx.supplier.create({ data: { ...i, code: i.code.toUpperCase(), country: i.country?.toUpperCase(), currency: i.currency.toUpperCase(), organizationId: actor.organizationId, isDemo: actor.isDemoOrg } });
    await audit(tx, actor, { action: "supplier.created", resourceType: "supplier", resourceId: s.id, after: { code: s.code } });
    return s;
  });
}

/** External suppliers only see their own POs (server-side, not UI-only). */
export function poScope(actor: Actor) {
  return { organizationId: actor.organizationId, ...(actor.supplierScope ? { supplierId: { in: actor.supplierScope } } : {}) };
}

export const poSchema = z.object({
  supplierId: z.string().uuid(),
  dueDate: z.string().date(),
  notes: z.string().max(2000).optional().nullable(),
  moqExceptionReason: z.string().max(500).optional().nullable(),
  lines: z.array(z.object({ skuId: z.string().uuid(), quantity: z.number().int().positive(), unitPrice: z.string().regex(/^\d+(\.\d{1,4})?$/) })).min(1),
});

export async function createPurchaseOrder(actor: Actor, input: z.input<typeof poSchema>) {
  requirePermission(actor, "purchase_order:create");
  const i = poSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const sup = await tx.supplier.findFirst({ where: { id: i.supplierId, organizationId: actor.organizationId, isActive: true } });
    if (!sup) throw notFound("Supplier");
    const lines = [];
    for (const l of i.lines) {
      const sku = await tx.sku.findFirst({ where: { id: l.skuId, organizationId: actor.organizationId }, include: { colorway: { include: { style: true } } } });
      if (!sku) throw notFound("SKU");
      // A PO may only reference an approved technical revision (PRD p.7, W02).
      const tp = await approvedTechPack(tx, sku.colorway.styleId);
      if (!tp) throw precondition(`${sku.code}: style ${sku.colorway.style.code} has no approved tech pack`);
      lines.push({ skuId: sku.id, techPackId: tp.id, quantity: l.quantity, unitPrice: l.unitPrice });
    }
    const count = await tx.purchaseOrder.count({ where: { organizationId: actor.organizationId } });
    const po = await tx.purchaseOrder.create({
      data: { organizationId: actor.organizationId, number: `PO-${String(count + 1).padStart(5, "0")}`, supplierId: sup.id, currency: sup.currency, dueDate: new Date(i.dueDate), notes: i.notes, moqExceptionReason: i.moqExceptionReason, createdById: actor.userId, isDemo: actor.isDemoOrg, lines: { create: lines } },
      include: { lines: true },
    });
    await audit(tx, actor, { action: "po.drafted", resourceType: "purchase_order", resourceId: po.id, after: { number: po.number, lines: lines.length } });
    return po;
  });
}

export const poTotal = (lines: { quantity: number; unitPrice: { toString(): string } }[]) => sum(lines.map((l) => D(l.unitPrice).times(l.quantity)));

export async function submitPurchaseOrder(actor: Actor, poId: string) {
  requirePermission(actor, "purchase_order:submit");
  return prisma.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findFirst({ where: { id: poId, organizationId: actor.organizationId }, include: { supplier: true, lines: true } });
    if (!po) throw notFound("Purchase order");
    if (po.status !== "DRAFT") throw precondition("Only a draft PO can be submitted");
    const units = po.lines.reduce((a, l) => a + l.quantity, 0);
    if (po.supplier.moqUnits && units < po.supplier.moqUnits && !po.moqExceptionReason) throw precondition(`Below supplier MOQ (${units} < ${po.supplier.moqUnits}). Add an MOQ exception reason.`);
    for (const l of po.lines) if (D(l.unitPrice).lte(0)) throw precondition("Every line needs a unit cost");
    await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: "SUBMITTED" } });
    const total = poTotal(po.lines);
    return requestApproval(tx, actor, { type: "purchase_order", targetType: "purchase_order", targetId: po.id, targetVersion: po.version, requiredPermission: "purchase_order:approve", title: `${po.number} · ${po.supplier.legalName}`, amount: total.toString(), currency: po.currency, dueDate: po.dueDate, snapshot: { number: po.number, supplier: po.supplier.code, currency: po.currency, dueDate: po.dueDate, total: total.toString(), lines: po.lines.map((l) => ({ skuId: l.skuId, qty: l.quantity, unitPrice: l.unitPrice.toString(), techPackId: l.techPackId })) } });
  });
}

registerVersionReader("purchase_order", async (tx, id) => (await tx.purchaseOrder.findUnique({ where: { id } }))?.version ?? null);
registerApprovalHandler("purchase_order", async (tx, actor, req, decision) => {
  const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: req.targetId }, include: { lines: true } });
  if (decision !== "approve") {
    await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: "DRAFT" } });
    return;
  }
  const total = poTotal(po.lines);
  const deposit = total.times(DEFAULT_PAYMENT_TERMS.depositPct).toDecimalPlaces(2);
  // Approval locks the PO snapshot. Commitment is recorded independently from cash payment.
  await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: "APPROVED", approvedSnapshot: JSON.parse(JSON.stringify(req.snapshot)), approvedById: actor.userId, approvedAt: new Date() } });
  await tx.paymentSchedule.createMany({ data: [
    { purchaseOrderId: po.id, label: "deposit", dueDate: new Date(), amount: deposit.toString(), currency: po.currency },
    { purchaseOrderId: po.id, label: "balance", dueDate: po.dueDate, amount: total.minus(deposit).toString(), currency: po.currency },
  ] });
  const pcount = await tx.productionOrder.count({ where: { organizationId: po.organizationId } });
  await tx.productionOrder.create({ data: { organizationId: po.organizationId, number: `MO-${String(pcount + 1).padStart(5, "0")}`, purchaseOrderId: po.id, plannedShipDate: po.dueDate, forecastShipDate: po.dueDate, isDemo: po.isDemo } });
});

export async function cancelOpenQuantity(actor: Actor, poId: string, reason: string) {
  requirePermission(actor, "purchase_order:edit");
  if (!reason?.trim()) throw invalid("A reason is required");
  return prisma.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findFirst({ where: { id: poId, organizationId: actor.organizationId }, include: { lines: true } });
    if (!po) throw notFound("Purchase order");
    if (["CLOSED", "CANCELLED", "RECEIVED"].includes(po.status)) throw precondition("PO is already closed");
    let released = D(0);
    for (const l of po.lines) {
      const open = l.quantity - l.receivedQty - l.rejectedQty - l.cancelledQty;
      if (open > 0) { await tx.poLine.update({ where: { id: l.id }, data: { cancelledQty: { increment: open } } }); released = released.plus(D(l.unitPrice).times(open)); }
    }
    const anyReceived = po.lines.some((l) => l.receivedQty > 0);
    await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: anyReceived ? "CLOSED" : "CANCELLED", version: { increment: 1 } } });
    // unpaid balance shrinks with released commitment
    const unpaid = await tx.paymentSchedule.findMany({ where: { purchaseOrderId: po.id, paidAt: null }, orderBy: { dueDate: "desc" } });
    let rem = released;
    for (const p of unpaid) { if (rem.lte(0)) break; const cut = Decimal_min(rem, D(p.amount)); await tx.paymentSchedule.update({ where: { id: p.id }, data: { amount: D(p.amount).minus(cut).toString() } }); rem = rem.minus(cut); }
    await audit(tx, actor, { action: "po.cancelled_open", resourceType: "purchase_order", resourceId: po.id, after: { released: released.toString() }, reason });
    return { released: released.toString() };
  });
}
const Decimal_min = (a: ReturnType<typeof D>, b: ReturnType<typeof D>) => (a.lt(b) ? a : b);

export async function recordSupplierInvoice(actor: Actor, i: { purchaseOrderId: string; invoiceNumber: string; amount: string; invoiceDate: string }) {
  requirePermission(actor, "finance:create");
  return prisma.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findFirst({ where: { id: i.purchaseOrderId, organizationId: actor.organizationId } });
    if (!po) throw notFound("Purchase order");
    const dup = await tx.supplierInvoice.findUnique({ where: { organizationId_supplierId_invoiceNumber: { organizationId: actor.organizationId, supplierId: po.supplierId, invoiceNumber: i.invoiceNumber } } });
    if (dup) throw conflict(`Duplicate supplier invoice ${i.invoiceNumber}`);
    const inv = await tx.supplierInvoice.create({ data: { organizationId: actor.organizationId, purchaseOrderId: po.id, supplierId: po.supplierId, invoiceNumber: i.invoiceNumber, amount: i.amount, currency: po.currency, invoiceDate: new Date(i.invoiceDate) } });
    await audit(tx, actor, { action: "invoice.recorded", resourceType: "purchase_order", resourceId: po.id, after: { invoice: i.invoiceNumber, amount: i.amount } });
    return inv;
  });
}

export async function markPaymentPaid(actor: Actor, scheduleId: string, cashAccountId: string, paidDate: string) {
  requirePermission(actor, "cash:create");
  return prisma.$transaction(async (tx) => {
    const p = await tx.paymentSchedule.findFirst({ where: { id: scheduleId, purchaseOrder: { organizationId: actor.organizationId } }, include: { purchaseOrder: { include: { supplier: true } } } });
    if (!p) throw notFound("Payment");
    if (p.paidAt) throw precondition("Already paid");
    await tx.paymentSchedule.update({ where: { id: p.id }, data: { paidAt: new Date(paidDate), paidAmount: p.amount } });
    // deposit affects cash but is NOT COGS
    await tx.cashTransaction.create({ data: { organizationId: actor.organizationId, cashAccountId, idempotencyKey: `po-payment:${p.id}`, postedDate: new Date(paidDate), amount: D(p.amount).neg().toString(), currency: p.currency, category: `supplier_${p.label}`, counterparty: p.purchaseOrder.supplier.legalName, sourceType: "payment_schedule", sourceId: p.id, isDemo: actor.isDemoOrg } });
    await audit(tx, actor, { action: "payment.paid", resourceType: "purchase_order", resourceId: p.purchaseOrderId, after: { label: p.label, amount: p.amount.toString() } });
  });
}

// ── Production ──
const STAGE_ORDER: ProductionStage[] = ["CONFIRMED", "DEPOSIT_PAID", "MATERIALS_READY", "CUTTING", "SEWING", "FINISHING", "INSPECTION", "PACKAGING", "READY_TO_SHIP", "DISPATCHED", "RECEIVED"];
export async function advanceProduction(actor: Actor, productionOrderId: string, to: ProductionStage, reason?: string) {
  requirePermission(actor, "production:edit");
  return prisma.$transaction(async (tx) => {
    const mo = await tx.productionOrder.findFirst({ where: { id: productionOrderId, organizationId: actor.organizationId } });
    if (!mo) throw notFound("Production order");
    if (actor.supplierScope) {
      const po = await tx.purchaseOrder.findUnique({ where: { id: mo.purchaseOrderId } });
      if (!po || !actor.supplierScope.includes(po.supplierId)) throw notFound("Production order");
    }
    if (to === "RECEIVED") throw precondition("Receipt is recorded through receiving, not a stage change");
    const regress = STAGE_ORDER.indexOf(to) < STAGE_ORDER.indexOf(mo.stage);
    if (regress && !reason?.trim()) throw precondition("Moving a production order backwards needs an explanation");
    await tx.productionOrder.update({ where: { id: mo.id }, data: { stage: to } });
    await tx.productionStageEvent.create({ data: { productionOrderId: mo.id, fromStage: mo.stage, toStage: to, reason, actorId: actor.userId } });
    await audit(tx, actor, { action: "production.stage", resourceType: "production_order", resourceId: mo.id, before: { stage: mo.stage }, after: { stage: to }, reason });
  });
}
export async function updateProductionForecast(actor: Actor, productionOrderId: string, forecastShipDate: string, reason: string) {
  requirePermission(actor, "production:edit");
  return prisma.$transaction(async (tx) => {
    const mo = await tx.productionOrder.findFirst({ where: { id: productionOrderId, organizationId: actor.organizationId } });
    if (!mo) throw notFound("Production order");
    const d = new Date(forecastShipDate);
    await tx.productionOrder.update({ where: { id: mo.id }, data: { forecastShipDate: d } });
    const delayDays = Math.round((d.getTime() - mo.plannedShipDate.getTime()) / 86400000);
    if (delayDays > 0) {
      await tx.alert.upsert({
        where: { organizationId_dedupeKey: { organizationId: actor.organizationId, dedupeKey: `production-delay:${mo.id}` } },
        create: { organizationId: actor.organizationId, ruleKey: "production_delay", dedupeKey: `production-delay:${mo.id}`, severity: delayDays > 14 ? "critical" : "warning", title: `${mo.number} delayed ${delayDays} days`, detail: reason, href: `/purchasing` },
        update: { lastSeenAt: new Date(), status: "open", title: `${mo.number} delayed ${delayDays} days`, detail: reason },
      });
    }
    await audit(tx, actor, { action: "production.forecast", resourceType: "production_order", resourceId: mo.id, before: { forecastShipDate: mo.forecastShipDate }, after: { forecastShipDate: d }, reason });
  });
}

// ── Receiving (W03) ──
export const receiptSchema = z.object({
  purchaseOrderId: z.string().uuid(),
  locationId: z.string().uuid(),
  idempotencyKey: z.string().min(8).max(120),
  freightCost: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0"),
  dutyCost: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0"),
  allocationBasis: z.enum(["units", "value"]).default("units"),
  receivedAt: z.coerce.date().optional(),
  lines: z.array(z.object({ poLineId: z.string().uuid(), acceptedQty: z.number().int().min(0), rejectedQty: z.number().int().min(0) })).min(1),
});

/** Allocate an amount across weights; rounding remainder goes to the last line so totals reconcile exactly. */
export function allocate(amount: string, weights: number[] | string[]) {
  const total = sum(weights as string[]);
  const amt = D(amount);
  if (total.isZero()) return weights.map(() => D(0));
  const out = weights.map((w) => amt.times(D(w)).div(total).toDecimalPlaces(2));
  const diff = amt.minus(sum(out));
  out[out.length - 1] = out[out.length - 1].plus(diff);
  return out;
}

export async function receivePurchaseOrder(actor: Actor, input: z.input<typeof receiptSchema>) {
  requirePermission(actor, "receipt:create");
  const i = receiptSchema.parse(input);
  requireLocation(actor, i.locationId);
  return prisma.$transaction(async (tx) => {
    // Repeated receiving event is idempotent.
    const existing = await tx.receipt.findUnique({ where: { organizationId_idempotencyKey: { organizationId: actor.organizationId, idempotencyKey: i.idempotencyKey } }, include: { lines: true } });
    if (existing) return { receipt: existing, replayed: true };
    const po = await tx.purchaseOrder.findFirst({ where: { id: i.purchaseOrderId, organizationId: actor.organizationId }, include: { lines: true } });
    if (!po) throw notFound("Purchase order");
    if (!["APPROVED", "SENT", "ACKNOWLEDGED", "PARTIALLY_RECEIVED"].includes(po.status)) throw precondition(`Cannot receive against a ${po.status.toLowerCase()} PO`);
    const loc = await tx.location.findFirst({ where: { id: i.locationId, organizationId: actor.organizationId } });
    if (!loc) throw notFound("Location");
    const lines = i.lines.filter((l) => l.acceptedQty + l.rejectedQty > 0);
    if (!lines.length) throw invalid("Enter at least one received quantity");
    for (const l of lines) {
      const pl = po.lines.find((x) => x.id === l.poLineId);
      if (!pl) throw invalid("Line does not belong to this PO");
      const open = pl.quantity - pl.receivedQty - pl.rejectedQty - pl.cancelledQty;
      if (l.acceptedQty + l.rejectedQty > open) throw precondition(`Line ${pl.skuId.slice(0, 8)}: receiving ${l.acceptedQty + l.rejectedQty} exceeds open quantity ${open}`);
    }
    const count = await tx.receipt.count({ where: { organizationId: actor.organizationId } });
    const receipt = await tx.receipt.create({ data: { organizationId: actor.organizationId, number: `GR-${String(count + 1).padStart(5, "0")}`, locationId: loc.id, idempotencyKey: i.idempotencyKey, receivedById: actor.userId, receivedAt: i.receivedAt, freightCost: i.freightCost, dutyCost: i.dutyCost, currency: po.currency } });
    const landedPool = D(i.freightCost).plus(i.dutyCost).toString();
    const weights = lines.map((l) => {
      const pl = po.lines.find((x) => x.id === l.poLineId)!;
      const q = l.acceptedQty + l.rejectedQty;
      return i.allocationBasis === "units" ? String(q) : D(pl.unitPrice).times(q).toString();
    });
    const alloc = allocate(landedPool, weights);
    for (const [idx, l] of lines.entries()) {
      const pl = po.lines.find((x) => x.id === l.poLineId)!;
      const units = l.acceptedQty + l.rejectedQty;
      const landedPerUnit = alloc[idx].div(units);
      const unitCost = D(pl.unitPrice).plus(landedPerUnit).toDecimalPlaces(4);
      await tx.receiptLine.create({ data: { receiptId: receipt.id, poLineId: pl.id, acceptedQty: l.acceptedQty, rejectedQty: l.rejectedQty, allocatedLandedCost: alloc[idx].toString() } });
      await tx.poLine.update({ where: { id: pl.id }, data: { receivedQty: { increment: l.acceptedQty }, rejectedQty: { increment: l.rejectedQty } } });
      if (l.acceptedQty > 0) {
        await postMovement(tx, actor, { idempotencyKey: `receipt:${receipt.id}:${pl.id}:ok`, type: "RECEIPT", skuId: pl.skuId, locationId: loc.id, condition: "SELLABLE", quantity: l.acceptedQty, unitCost: unitCost.toString(), currency: po.currency, sourceType: "receipt", sourceId: receipt.id, postedAt: i.receivedAt });
        await tx.costLayer.create({ data: { organizationId: actor.organizationId, skuId: pl.skuId, sourceType: "receipt", sourceId: receipt.id, quantity: l.acceptedQty, unitCost: unitCost.toString(), currency: po.currency } });
      }
      // Rejected/damaged units go to quarantine: not available to sell.
      if (l.rejectedQty > 0) await postMovement(tx, actor, { idempotencyKey: `receipt:${receipt.id}:${pl.id}:qc`, type: "RECEIPT", skuId: pl.skuId, locationId: loc.id, condition: "QUARANTINE", quantity: l.rejectedQty, unitCost: unitCost.toString(), currency: po.currency, sourceType: "receipt", sourceId: receipt.id, reason: "Failed inspection", postedAt: i.receivedAt });
    }
    const after = await tx.poLine.findMany({ where: { purchaseOrderId: po.id } });
    const open = after.reduce((a, l) => a + (l.quantity - l.receivedQty - l.rejectedQty - l.cancelledQty), 0);
    await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: open === 0 ? "RECEIVED" : "PARTIALLY_RECEIVED" } });
    if (open === 0) await tx.productionOrder.updateMany({ where: { purchaseOrderId: po.id }, data: { stage: "RECEIVED" } });
    const accepted = lines.reduce((a, l) => a + l.acceptedQty, 0), rejected = lines.reduce((a, l) => a + l.rejectedQty, 0);
    if (rejected > 0) await tx.alert.upsert({ where: { organizationId_dedupeKey: { organizationId: actor.organizationId, dedupeKey: `inspection:${receipt.id}` } }, create: { organizationId: actor.organizationId, ruleKey: "inspection_failure", dedupeKey: `inspection:${receipt.id}`, severity: "warning", title: `${rejected} units quarantined on ${receipt.number}`, detail: `PO ${po.number}: ${rejected} of ${accepted + rejected} units failed inspection.`, href: "/inventory" }, update: {} });
    await audit(tx, actor, { action: "receipt.posted", resourceType: "purchase_order", resourceId: po.id, after: { receipt: receipt.number, accepted, rejected, landed: landedPool } });
    return { receipt, replayed: false };
  });
}
