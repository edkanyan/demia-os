// Sales & returns (PRD p.14, W04). Unique ingest by (channel, external ID); fulfilment posts sale + inventory issue;
// returns reference the original line; refunds carry original amount and tax.
import { z } from "zod";
import { prisma } from "../db";
import { audit } from "../audit";
import { type Actor, requireLocation, requirePermission } from "../auth";
import { invalid, notFound, precondition } from "../errors";
import { D, round2, sum } from "@/lib/money";
import { carryingCost, postMovement, reserve } from "./inventory";

export const orderSchema = z.object({
  externalId: z.string().trim().min(1).max(80),
  channelCode: z.string(),
  locationId: z.string().uuid().optional(),
  orderedAt: z.string(),
  currency: z.string().length(3).optional(),
  customerEmail: z.string().email().optional().nullable(),
  sourceTotal: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(), // total incl. tax as reported by source
  lines: z.array(z.object({ skuCode: z.string(), quantity: z.number().int().positive(), unitPrice: z.string().regex(/^\d+(\.\d{1,4})?$/), discount: z.string().regex(/^\d+(\.\d{1,4})?$/).default("0"), taxRate: z.string().regex(/^\d+(\.\d+)?$/).default("0") })).min(1),
});

/** Idempotent order ingest. Replaying the same external ID returns the existing order and changes nothing. */
export async function ingestOrder(actor: Actor, input: z.input<typeof orderSchema>) {
  requirePermission(actor, "sales:create");
  const i = orderSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const channel = await tx.salesChannel.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code: i.channelCode } } });
    if (!channel) throw invalid(`Unknown sales channel ${i.channelCode}`);
    const existing = await tx.salesOrder.findUnique({ where: { organizationId_channelId_externalId: { organizationId: actor.organizationId, channelId: channel.id, externalId: i.externalId } } });
    if (existing) return { order: existing, replayed: true };
    const locationId = i.locationId ?? channel.locationId;
    if (!locationId) throw invalid("Order needs a fulfilment location");
    requireLocation(actor, locationId);
    const resolved = [];
    for (const l of i.lines) {
      const sku = await tx.sku.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code: l.skuCode } } });
      if (!sku) throw invalid(`Unknown SKU ${l.skuCode} — add it to the mapping review queue`);
      const net = D(l.unitPrice).times(l.quantity).minus(l.discount);
      if (net.lt(0)) throw invalid("Discount exceeds line value");
      const tax = round2(net.times(l.taxRate));
      resolved.push({ skuId: sku.id, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, taxRate: l.taxRate, taxAmount: tax.toString(), netAmount: net.toString() });
    }
    const computed = sum(resolved.map((r) => D(r.netAmount).plus(r.taxAmount)));
    if (i.sourceTotal && computed.minus(i.sourceTotal).abs().gt("0.05")) throw precondition(`Line sums (${computed}) do not match source total (${i.sourceTotal})`);
    let customerId: string | undefined;
    if (i.customerEmail) {
      const c = await tx.customer.upsert({ where: { organizationId_email: { organizationId: actor.organizationId, email: i.customerEmail.toLowerCase() } }, create: { organizationId: actor.organizationId, email: i.customerEmail.toLowerCase(), name: i.customerEmail.split("@")[0], isDemo: actor.isDemoOrg }, update: {} });
      customerId = c.id;
    }
    const order = await tx.salesOrder.create({ data: { organizationId: actor.organizationId, externalId: i.externalId, channelId: channel.id, locationId, customerId, currency: i.currency ?? actor.baseCurrency, orderedAt: new Date(i.orderedAt), sourceTotal: (i.sourceTotal ?? computed.toString()), isDemo: actor.isDemoOrg, lines: { create: resolved } }, include: { lines: true } });
    // Reserve stock — concurrent orders cannot oversell the same unit (advisory lock inside reserve).
    for (const l of order.lines) await reserve(tx, actor, { skuId: l.skuId, locationId, quantity: l.quantity, orderLineId: l.id });
    await audit(tx, actor, { action: "order.ingested", resourceType: "sales_order", resourceId: order.id, after: { externalId: i.externalId, channel: channel.code, total: computed.toString() } });
    return { order, replayed: false };
  });
}

/** Fulfilment is the revenue-recognition event: posts SALE movements and captures COGS. */
export async function fulfillOrder(actor: Actor, orderId: string, at?: Date) {
  requirePermission(actor, "sales:create");
  return prisma.$transaction(async (tx) => {
    const o = await tx.salesOrder.findFirst({ where: { id: orderId, organizationId: actor.organizationId }, include: { lines: true } });
    if (!o) throw notFound("Order");
    if (o.status === "FULFILLED") return o;
    if (o.status !== "OPEN") throw precondition(`Cannot fulfil a ${o.status.toLowerCase()} order`);
    for (const l of o.lines) {
      await tx.reservation.updateMany({ where: { orderLineId: l.id, status: "active" }, data: { status: "fulfilled" } });
      const cost = (await carryingCost(tx, l.skuId)) ?? D(0);
      await postMovement(tx, actor, { idempotencyKey: `sale:${l.id}`, type: "SALE", skuId: l.skuId, locationId: o.locationId, condition: "SELLABLE", quantity: -l.quantity, unitCost: cost.toString(), currency: o.currency, sourceType: "order_line", sourceId: l.id, postedAt: at });
      await tx.orderLine.update({ where: { id: l.id }, data: { unitCost: cost.toString() } });
    }
    const updated = await tx.salesOrder.update({ where: { id: o.id }, data: { status: "FULFILLED", fulfilledAt: at ?? new Date() } });
    await audit(tx, actor, { action: "order.fulfilled", resourceType: "sales_order", resourceId: o.id });
    return updated;
  });
}

export async function cancelOrder(actor: Actor, orderId: string, reason: string) {
  requirePermission(actor, "sales:edit");
  return prisma.$transaction(async (tx) => {
    const o = await tx.salesOrder.findFirst({ where: { id: orderId, organizationId: actor.organizationId }, include: { lines: true } });
    if (!o) throw notFound("Order");
    if (o.status !== "OPEN") throw precondition("Only unfulfilled orders can be cancelled; use a return instead");
    await tx.reservation.updateMany({ where: { orderLineId: { in: o.lines.map((l) => l.id) }, status: "active" }, data: { status: "released" } });
    await tx.salesOrder.update({ where: { id: o.id }, data: { status: "CANCELLED" } });
    await audit(tx, actor, { action: "order.cancelled", resourceType: "sales_order", resourceId: o.id, reason });
  });
}

/** Return: restocked units re-enter sellable stock and reverse COGS; damaged units go to DAMAGED. */
export async function returnLine(actor: Actor, r: { orderLineId: string; quantity: number; restock: boolean; reason?: string; idempotencyKey: string; at?: Date }) {
  requirePermission(actor, "sales:create");
  return prisma.$transaction(async (tx) => {
    const dup = await tx.returnLine.findUnique({ where: { organizationId_idempotencyKey: { organizationId: actor.organizationId, idempotencyKey: r.idempotencyKey } } });
    if (dup) return { returnLine: dup, replayed: true };
    const line = await tx.orderLine.findFirst({ where: { id: r.orderLineId, order: { organizationId: actor.organizationId } }, include: { order: true } });
    if (!line) throw notFound("Order line");
    if (line.order.status === "OPEN" || line.order.status === "CANCELLED") throw precondition("Only fulfilled orders can be returned");
    if (!Number.isInteger(r.quantity) || r.quantity <= 0) throw invalid("Return quantity must be positive");
    if (line.returnedQty + r.quantity > line.quantity) throw precondition(`Only ${line.quantity - line.returnedQty} units remain returnable`);
    const perUnitNet = D(line.netAmount).div(line.quantity);
    const perUnitTax = D(line.taxAmount).div(line.quantity);
    const refundAmount = round2(perUnitNet.times(r.quantity));
    const refundTax = round2(perUnitTax.times(r.quantity));
    const rl = await tx.returnLine.create({ data: { organizationId: actor.organizationId, orderLineId: line.id, idempotencyKey: r.idempotencyKey, quantity: r.quantity, restock: r.restock, reason: r.reason, refundAmount: refundAmount.toString(), refundTax: refundTax.toString() } });
    await postMovement(tx, actor, { idempotencyKey: `return:${rl.id}`, type: "RETURN", skuId: line.skuId, locationId: line.order.locationId, condition: r.restock ? "SELLABLE" : "DAMAGED", quantity: r.quantity, unitCost: (line.unitCost ?? 0).toString(), currency: line.order.currency, sourceType: "return_line", sourceId: rl.id, reason: r.reason, postedAt: r.at });
    const newReturned = line.returnedQty + r.quantity;
    await tx.orderLine.update({ where: { id: line.id }, data: { returnedQty: newReturned } });
    const all = await tx.orderLine.findMany({ where: { orderId: line.orderId } });
    const fully = all.every((l) => l.returnedQty === l.quantity);
    await tx.salesOrder.update({ where: { id: line.orderId }, data: { status: fully ? "RETURNED" : "PARTIALLY_RETURNED" } });
    await audit(tx, actor, { action: "order.returned", resourceType: "sales_order", resourceId: line.orderId, after: { line: line.id, qty: r.quantity, restock: r.restock, refund: refundAmount.toString(), tax: refundTax.toString() } });
    return { returnLine: rl, replayed: false };
  });
}

/** Parse a simple CSV (header row) into order payloads grouped by external_id. */
export function parseOrdersCsv(csv: string) {
  const [head, ...rows] = csv.trim().split(/\r?\n/);
  const cols = head.split(",").map((c) => c.trim());
  const need = ["external_id", "channel", "ordered_at", "sku", "quantity", "unit_price"];
  for (const n of need) if (!cols.includes(n)) throw invalid(`CSV is missing column ${n}`);
  const byId = new Map<string, z.input<typeof orderSchema>>();
  const errors: { row: number; message: string }[] = [];
  rows.forEach((r, idx) => {
    if (!r.trim()) return;
    const v = Object.fromEntries(r.split(",").map((x, i) => [cols[i], x.trim()]));
    const q = Number(v.quantity);
    if (!Number.isInteger(q) || q <= 0) return errors.push({ row: idx + 2, message: "quantity must be a positive whole number" });
    const o = byId.get(v.external_id) ?? { externalId: v.external_id, channelCode: v.channel, orderedAt: v.ordered_at, customerEmail: v.customer_email || null, lines: [] };
    o.lines.push({ skuCode: v.sku, quantity: q, unitPrice: v.unit_price, discount: v.discount || "0", taxRate: v.tax_rate || "0" });
    byId.set(v.external_id, o);
  });
  return { orders: [...byId.values()], errors };
}
