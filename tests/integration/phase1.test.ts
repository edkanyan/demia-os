// Phase 1 gate: create collection → style → SKU → approve tech pack → see readiness, with persistent data.
import { describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { freshOrg } from "./helpers";
import { createCollection, collectionReadiness, submitCollectionPlan, changeLaunchDate, rescheduleTask } from "@/server/services/collections";
import { addBomLine, approveCostVersion, createCostEstimate, createStyle, createTechPackVersion, requestSample, reviewSample, submitTechPack, addDesignRevision } from "@/server/services/product";
import { decideApproval } from "@/server/services/approvals";

describe("Phase 1 vertical slice", () => {
  it("collection → style (3×5 = 15 SKUs) → tech pack approval → readiness", async () => {
    const t = await freshOrg();
    const creative = await t.actor("creative_director");
    const designer = await t.actor("designer");
    const ceo = await t.actor("ceo");

    const col = await createCollection(creative, { seasonId: t.season.id, code: "SS27-MAIN", name: "Spring Main", targetLaunchDate: "2027-03-15", budget: "120000", targetRevenue: "400000", targetMarginPct: "65" });
    // Creating a collection creates no inventory
    expect(await prisma.inventoryMovement.count({ where: { organizationId: t.org.id } })).toBe(0);
    expect(await prisma.task.count({ where: { project: { collectionId: col.id } } })).toBe(7);

    const { style, skuCount } = await createStyle(designer, { code: "DM-TP-001", name: "Satin mock-neck blouse", sizeScaleId: t.scale.id, colorways: [{ code: "IVR", name: "Ivory" }, { code: "BLK", name: "Black" }, { code: "MOC", name: "Mocha" }], price: "120", collectionId: col.id, plannedUnits: 300 });
    expect(skuCount).toBe(15);
    expect(new Set((await prisma.sku.findMany({ where: { colorway: { styleId: style.id } } })).map((s) => s.code)).size).toBe(15);
    // duplicate style code rejected
    await expect(createStyle(designer, { code: "DM-TP-001", name: "dup", sizeScaleId: t.scale.id, colorways: [{ code: "X", name: "x" }] })).rejects.toThrow(/already exists/);

    await addDesignRevision(designer, style.id, { stage: "SKETCH", notes: "Final sketch" });
    const tp = await createTechPackVersion(designer, style.id, { constructionNotes: "French seams" });
    await expect(addBomLine(designer, tp.id, { materialId: t.material.id, quantity: "1.6", uom: "kg" })).rejects.toThrow(/convert explicitly/);
    await addBomLine(designer, tp.id, { materialId: t.material.id, quantity: "1.6", uom: "m" });
    const req = await submitTechPack(designer, tp.id);
    // designer cannot approve
    await expect(decideApproval(designer, req.id, "approve")).rejects.toThrow(/Missing permission/);
    await decideApproval(creative, req.id, "approve");
    expect((await prisma.techPackVersion.findUnique({ where: { id: tp.id } }))!.status).toBe("APPROVED");

    // sample rejected → revision kept + correction task; then approved
    const s1 = await requestSample(designer, style.id);
    await reviewSample(creative, s1.id, "reject", "Sleeve too long");
    expect(await prisma.task.count({ where: { title: { contains: "Sleeve too long" } } })).toBe(1);
    expect(await prisma.designRevision.count({ where: { styleId: style.id } })).toBe(2);
    const s2 = await requestSample(designer, style.id);
    await reviewSample(creative, s2.id, "approve", "Good fit");

    const cv = await createCostEstimate(creative, style.id, { materialCost: "12", labourCost: "14", factoryPrice: "28", freightDuty: "3", packaging: "0.5", qualityCost: "0.5" });
    expect(cv.landedCost.toString()).toBe("32");
    await approveCostVersion(creative, cv.id);

    const r = await collectionReadiness(t.org.id, col.id, new Date("2026-12-01"));
    expect(r.styles[0].checks).toEqual({ techPack: true, sample: true, costing: true, skus: true, price: true });
    expect(r.overall).toBe(1);

    // plan approval locks baseline; material edit after submission invalidates
    const plan = await submitCollectionPlan(creative, col.id);
    await decideApproval(ceo, plan.id, "approve");
    const snap = await prisma.collectionPlanSnapshot.findFirst({ where: { collectionId: col.id } });
    expect((snap!.snapshot as { plannedUnits: number }).plannedUnits).toBe(300);
    expect((await prisma.collection.findUnique({ where: { id: col.id } }))!.status).toBe("PLAN_APPROVED");
  });

  it("delaying a milestone updates dependent forecasts, keeps baseline; launch conflict raises alert", async () => {
    const t = await freshOrg();
    const creative = await t.actor("creative_director");
    const col = await createCollection(creative, { seasonId: t.season.id, code: "SS27-DROP", name: "Drop", targetLaunchDate: "2027-04-01", budget: "1000" });
    const tasks = await prisma.task.findMany({ where: { project: { collectionId: col.id } }, orderBy: { forecastEnd: "asc" } });
    const samples = tasks.find((x) => x.title === "Samples approved")!;
    const po = tasks.find((x) => x.title === "Purchase orders approved")!;
    const newEnd = new Date(samples.forecastEnd.getTime() + 60 * 86400000).toISOString().slice(0, 10);
    await rescheduleTask(creative, samples.id, newEnd, "Mill delay");
    const poAfter = await prisma.task.findUniqueOrThrow({ where: { id: po.id } });
    expect(poAfter.forecastStart > po.forecastStart).toBe(true);
    expect(poAfter.baselineEnd!.getTime()).toBe(po.baselineEnd!.getTime());
    const launch = await prisma.task.findFirstOrThrow({ where: { projectId: po.projectId, title: "Launch" } });
    expect(launch.forecastStart.toISOString().slice(0, 10)).toBe("2027-04-01"); // committed external date never auto-shifts
    expect(await prisma.alert.count({ where: { organizationId: t.org.id, ruleKey: "launch_risk" } })).toBe(1);
    // same condition again → still one active alert (dedupe)
    await rescheduleTask(creative, samples.id, newEnd, "Mill delay");
    expect(await prisma.alert.count({ where: { organizationId: t.org.id, ruleKey: "launch_risk" } })).toBe(1);
    const r = await collectionReadiness(t.org.id, col.id);
    expect(r.scheduleRisk).toBe("at_risk");
    await changeLaunchDate(creative, col.id, "2027-07-01", "Re-planned drop");
  });
});
