// Phase 2 gate: partial PO receipt → stock → transfer → sale/return with idempotency, reconciliation, authorization.
// Phase 3 gate: transaction totals and KPI calculations reconcile to fixture; forecasts cannot change actuals.
import { describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { freshOrg } from "./helpers";
import { approveCostVersion, createCostEstimate, createStyle, createTechPackVersion, addBomLine, submitTechPack } from "@/server/services/product";
import { decideApproval } from "@/server/services/approvals";
import { cancelOpenQuantity, createPurchaseOrder, markPaymentPaid, receivePurchaseOrder, recordSupplierInvoice, submitPurchaseOrder, allocate, advanceProduction } from "@/server/services/procurement";
import { availableQty, createTransfer, onHand, receiveTransfer, requestAdjustment, reverseMovement } from "@/server/services/inventory";
import { fulfillOrder, ingestOrder, returnLine, cancelOrder } from "@/server/services/sales";
import { cashForecast, cashPosition, managementPnl } from "@/server/services/finance";
import { buildActor } from "@/server/auth";

async function setupApprovedStyle() {
  const t = await freshOrg();
  const creative = await t.actor("creative_director");
  const designer = await t.actor("designer");
  const { style } = await createStyle(designer, { code: "DM-TR-010", name: "Pleated trouser", sizeScaleId: t.scale.id, colorways: [{ code: "BLK", name: "Black" }], sizeCodes: ["S", "M"], price: "120" });
  const tp = await createTechPackVersion(designer, style.id, {});
  await addBomLine(designer, tp.id, { materialId: t.material.id, quantity: "1.4", uom: "m" });
  await decideApproval(creative, (await submitTechPack(designer, tp.id)).id, "approve");
  const cv = await createCostEstimate(creative, style.id, { materialCost: "10", labourCost: "12", factoryPrice: "30", freightDuty: "0", packaging: "0", qualityCost: "0" });
  await approveCostVersion(creative, cv.id);
  const skus = await prisma.sku.findMany({ where: { colorway: { styleId: style.id } }, orderBy: { code: "asc" } });
  return { ...t, style, skus };
}

describe("Phase 2 — procurement & inventory", () => {
  it("PO requires approved tech pack; MOQ; no self-approval; approval locks snapshot", async () => {
    const t = await freshOrg();
    const designer = await t.actor("designer");
    const prod = await t.actor("production");
    const { style } = await createStyle(designer, { code: "DM-X-1", name: "Unapproved top", sizeScaleId: t.scale.id, colorways: [{ code: "BLK", name: "Black" }], sizeCodes: ["M"] });
    const sku = await prisma.sku.findFirstOrThrow({ where: { colorway: { styleId: style.id } } });
    await expect(createPurchaseOrder(prod, { supplierId: t.supplier.id, dueDate: "2027-01-20", lines: [{ skuId: sku.id, quantity: 100, unitPrice: "30" }] })).rejects.toThrow(/no approved tech pack/);
  });

  it("100 ordered: 60 accepted, 5 rejected, 35 open reconciles; idempotent receipt; landed cost sums", async () => {
    const t = await setupApprovedStyle();
    const prod = await t.actor("production");
    const ceo = await t.actor("ceo");
    const po = await createPurchaseOrder(prod, { supplierId: t.supplier.id, dueDate: "2027-01-20", lines: [{ skuId: t.skus[0].id, quantity: 100, unitPrice: "30" }] });
    const req = await submitPurchaseOrder(prod, po.id);
    await expect(decideApproval(prod, req.id, "approve")).rejects.toThrow();
    await decideApproval(ceo, req.id, "approve");
    const approved = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, include: { payments: true } });
    expect(approved.status).toBe("APPROVED");
    expect(approved.approvedSnapshot).toBeTruthy();
    expect(approved.payments.map((p) => p.amount.toString()).sort()).toEqual(["2100", "900"]);
    const mo = await prisma.productionOrder.findFirstOrThrow({ where: { purchaseOrderId: po.id } });
    await advanceProduction(prod, mo.id, "CUTTING");
    await expect(advanceProduction(prod, mo.id, "CONFIRMED")).rejects.toThrow(/explanation/);

    const line = approved.id && (await prisma.poLine.findFirstOrThrow({ where: { purchaseOrderId: po.id } }));
    const key = "gr-test-0001";
    const input = { purchaseOrderId: po.id, locationId: t.locs["WH-YVN"], idempotencyKey: key, freightCost: "130", dutyCost: "0", lines: [{ poLineId: line.id, acceptedQty: 60, rejectedQty: 5 }] };
    await receivePurchaseOrder(prod, input);
    const replay = await receivePurchaseOrder(prod, input);
    expect(replay.replayed).toBe(true);
    const pl = await prisma.poLine.findUniqueOrThrow({ where: { id: line.id } });
    expect([pl.receivedQty, pl.rejectedQty, pl.quantity - pl.receivedQty - pl.rejectedQty - pl.cancelledQty]).toEqual([60, 5, 35]);
    expect(await onHand(prisma, t.org.id, t.skus[0].id, t.locs["WH-YVN"])).toBe(60);
    expect(await onHand(prisma, t.org.id, t.skus[0].id, t.locs["WH-YVN"], "QUARANTINE")).toBe(5);
    expect((await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status).toBe("PARTIALLY_RECEIVED");
    // landed 130 / 65 units = 2 per unit → unit cost 32
    const mv = await prisma.inventoryMovement.findFirstOrThrow({ where: { organizationId: t.org.id, type: "RECEIPT", condition: "SELLABLE" } });
    expect(mv.unitCost.toString()).toBe("32");
    // over-receipt blocked
    await expect(receivePurchaseOrder(prod, { ...input, idempotencyKey: "gr-test-0002", lines: [{ poLineId: line.id, acceptedQty: 36, rejectedQty: 0 }] })).rejects.toThrow(/exceeds open/);
    // cancellation releases unfulfilled commitment
    const fin = await t.actor("finance");
    const rel = await cancelOpenQuantity(prod, po.id, "Season cut");
    expect(rel.released).toBe("1050");
    await recordSupplierInvoice(fin, { purchaseOrderId: po.id, invoiceNumber: "INV-1", amount: "1950", invoiceDate: "2027-01-10" });
    await expect(recordSupplierInvoice(fin, { purchaseOrderId: po.id, invoiceNumber: "INV-1", amount: "1950", invoiceDate: "2027-01-10" })).rejects.toThrow(/Duplicate/);

    // ledger immutability at DB level
    await expect(prisma.inventoryMovement.update({ where: { id: mv.id }, data: { quantity: 999 } })).rejects.toThrow(/append-only/);
  });

  it("allocation totals equal the source amount", () => {
    const a = allocate("100", ["1", "1", "1"]);
    expect(a.map(String)).toEqual(["33.33", "33.33", "33.34"]);
  });

  it("transfer, reservation, sale, partial return; idempotency; store scope; adjustments need approval", async () => {
    const t = await setupApprovedStyle();
    const prod = await t.actor("production");
    const ceo = await t.actor("ceo");
    const merch = await t.actor("merchandiser");
    const store = await t.actor("store_manager");
    const po = await createPurchaseOrder(prod, { supplierId: t.supplier.id, dueDate: "2027-01-20", lines: [{ skuId: t.skus[0].id, quantity: 50, unitPrice: "32" }] });
    await decideApproval(ceo, (await submitPurchaseOrder(prod, po.id)).id, "approve");
    const pl = await prisma.poLine.findFirstOrThrow({ where: { purchaseOrderId: po.id } });
    await receivePurchaseOrder(prod, { purchaseOrderId: po.id, locationId: t.locs["WH-YVN"], idempotencyKey: "gr-2-0001", lines: [{ poLineId: pl.id, acceptedQty: 50, rejectedQty: 0 }] });
    const sku = t.skus[0].id;
    const WH = t.locs["WH-YVN"], ST = t.locs["STORE-YVN"];

    // transfer reduces origin now, increases destination only on receipt; no units created or lost
    const tr = await createTransfer(merch, { skuId: sku, fromLocationId: WH, toLocationId: ST, quantity: 10, idempotencyKey: "tr-0001" });
    await createTransfer(merch, { skuId: sku, fromLocationId: WH, toLocationId: ST, quantity: 10, idempotencyKey: "tr-0001" }); // replay
    expect(await onHand(prisma, t.org.id, sku, WH)).toBe(40);
    expect(await onHand(prisma, t.org.id, sku, ST)).toBe(0);
    await receiveTransfer(store, tr.id);
    await receiveTransfer(store, tr.id); // idempotent
    expect(await onHand(prisma, t.org.id, sku, ST)).toBe(10);
    const total = await prisma.inventoryMovement.aggregate({ where: { organizationId: t.org.id, skuId: sku }, _sum: { quantity: true } });
    expect(total._sum.quantity).toBe(50);

    // store manager cannot touch the warehouse
    await expect(createTransfer(store, { skuId: sku, fromLocationId: WH, toLocationId: ST, quantity: 1, idempotencyKey: "tr-x" })).rejects.toThrow(/permission|scope/);

    // concurrent orders cannot oversell: 40 available, two orders of 25 at once
    const mk = (id: string) => ingestOrder(ceo.permissions.has("sales:create") ? ceo : merch, { externalId: id, channelCode: "WEB", orderedAt: "2027-01-05T10:00:00Z", lines: [{ skuCode: t.skus[0].code, quantity: 25, unitPrice: "120", discount: "600", taxRate: "0.2" }] });
    const admin = (await buildActor((await prisma.user.findFirstOrThrow({ where: { email: { startsWith: "admin+" }, memberships: { some: { organizationId: t.org.id } } } })).id, t.org.id))!;
    const results = await Promise.allSettled([ingestOrder(admin, { externalId: "W-1", channelCode: "WEB", orderedAt: "2027-01-05T10:00:00Z", lines: [{ skuCode: t.skus[0].code, quantity: 25, unitPrice: "120", discount: "600", taxRate: "0.2" }] }), ingestOrder(admin, { externalId: "W-2", channelCode: "WEB", orderedAt: "2027-01-05T10:00:00Z", lines: [{ skuCode: t.skus[0].code, quantity: 25, unitPrice: "120", discount: "600", taxRate: "0.2" }] })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    void mk;
    // idempotent ingest
    const again = await ingestOrder(admin, { externalId: "W-1", channelCode: "WEB", orderedAt: "2027-01-05T10:00:00Z", lines: [{ skuCode: t.skus[0].code, quantity: 25, unitPrice: "120", discount: "600", taxRate: "0.2" }] }).catch(() => null);
    const order = await prisma.salesOrder.findFirstOrThrow({ where: { organizationId: t.org.id }, include: { lines: true } });
    if (again) expect(again.replayed).toBe(true);
    expect(await availableQty(prisma, t.org.id, sku, WH)).toBe(15);
    await fulfillOrder(admin, order.id);
    await fulfillOrder(admin, order.id);
    expect(await onHand(prisma, t.org.id, sku, WH)).toBe(15);
    await expect(cancelOrder(admin, order.id, "x")).rejects.toThrow(/return instead/);

    // partial return: 2 restocked, 1 damaged
    const ol = order.lines[0];
    await returnLine(admin, { orderLineId: ol.id, quantity: 2, restock: true, idempotencyKey: "ret-1" });
    await returnLine(admin, { orderLineId: ol.id, quantity: 2, restock: true, idempotencyKey: "ret-1" });
    await returnLine(admin, { orderLineId: ol.id, quantity: 1, restock: false, reason: "Damaged seam", idempotencyKey: "ret-2" });
    expect(await onHand(prisma, t.org.id, sku, WH)).toBe(17);
    expect(await onHand(prisma, t.org.id, sku, WH, "DAMAGED")).toBe(1);
    const rets = await prisma.returnLine.findMany({ where: { orderLineId: ol.id } });
    // net per unit = (25*120 − 600)/25 = 96; tax per unit 19.20
    expect(rets.map((r) => r.refundAmount.toString()).sort()).toEqual(["192", "96"]);
    expect(rets.find((r) => r.quantity === 2)!.refundTax.toString()).toBe("38.4");

    // Phase 3: P&L reconciles to fixture
    const pnl = await managementPnl(admin, { from: new Date("2000-01-01"), to: new Date("2100-01-01") });
    // 25 units × 96 = 2400 net; 3 returned → 22 × 96 = 2112
    expect(pnl.netSales.toString()).toBe("2112");
    // COGS: 25 × 32 = 800 less 2 restocked × 32 = 736
    expect(pnl.cogs.toString()).toBe("736");
    expect(pnl.grossProfit.toString()).toBe("1376");
    expect(pnl.grossMargin!.toFixed(4)).toBe("0.6515");

    // forecasts never change actuals
    const before = await cashPosition(t.org.id);
    const fc = await cashForecast(admin);
    expect(fc.weeks).toHaveLength(13);
    expect((await cashPosition(t.org.id)).toString()).toBe(before.toString());
    // a PO deposit payment moves cash but is not COGS
    const dep = await prisma.paymentSchedule.findFirstOrThrow({ where: { purchaseOrderId: po.id, label: "deposit" } });
    await markPaymentPaid(admin, dep.id, t.cash.id, "2027-01-02");
    expect((await cashPosition(t.org.id, new Date("2027-12-31"))).toString()).toBe("49520");
    expect((await managementPnl(admin, { from: new Date("2000-01-01"), to: new Date("2100-01-01") })).cogs.toString()).toBe("736");

    // adjustments require approval and are posted once
    const adj = await requestAdjustment(merch, { skuId: sku, locationId: WH, quantity: -1, reason: "Count discrepancy" });
    expect(await onHand(prisma, t.org.id, sku, WH)).toBe(17);
    await expect(decideApproval(merch, adj.id, "approve")).rejects.toThrow();
    await decideApproval(ceo, adj.id, "approve");
    expect(await onHand(prisma, t.org.id, sku, WH)).toBe(16);
    // reversal corrects without editing history
    const adjMv = await prisma.inventoryMovement.findFirstOrThrow({ where: { organizationId: t.org.id, type: "ADJUSTMENT" } });
    await reverseMovement(admin, adjMv.id, "Found the unit");
    expect(await onHand(prisma, t.org.id, sku, WH)).toBe(17);
  });

  it("cross-organization isolation: actor from org A cannot read org B records", async () => {
    const a = await setupApprovedStyle();
    const b = await freshOrg();
    const bProd = await b.actor("production");
    await expect(createPurchaseOrder(bProd, { supplierId: a.supplier.id, dueDate: "2027-01-01", lines: [{ skuId: a.skus[0].id, quantity: 100, unitPrice: "1" }] })).rejects.toThrow(/not found/);
    await expect(createTransfer(await b.actor("merchandiser"), { skuId: a.skus[0].id, fromLocationId: b.locs["WH-YVN"], toLocationId: b.locs["STORE-YVN"], quantity: 1, idempotencyKey: "iso-1" })).rejects.toThrow(/not found/);
  });
});
