// Product information, design studio and technical records (PRD pp.7–9, 28).
import { z } from "zod";
import { prisma, type Tx } from "../db";
import { audit } from "../audit";
import { type Actor, requirePermission } from "../auth";
import { conflict, invalid, notFound, precondition } from "../errors";
import { buildSkuMatrix, skuCode } from "@/domain/sku";
import { D } from "@/lib/money";
import { invalidateApprovals, registerApprovalHandler, registerVersionReader, requestApproval } from "./approvals";
import type { DesignStage } from "@prisma/client";

export const STAGES: DesignStage[] = ["RESEARCH", "CONCEPT", "SKETCH", "MOCKUP", "DESIGN_REVIEW", "TECH_PACK", "FIRST_SAMPLE", "FITTING", "APPROVED_SAMPLE", "PRODUCTION_RELEASE"];

const code = z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9-]+$/, "Use letters, digits and dashes");
export const createStyleSchema = z.object({
  code,
  name: z.string().trim().min(2).max(120),
  categoryId: z.string().uuid().optional().nullable(),
  sizeScaleId: z.string().uuid(),
  description: z.string().max(4000).optional().nullable(),
  silhouette: z.string().max(120).optional().nullable(),
  fit: z.string().max(120).optional().nullable(),
  imageUrl: z.string().max(500).optional().nullable(),
  isCore: z.boolean().optional(),
  colorways: z.array(z.object({ code: z.string().trim().min(1).max(12).regex(/^[A-Za-z0-9]+$/), name: z.string().trim().min(1).max(60), hex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional().nullable() })).min(1).max(30),
  sizeCodes: z.array(z.string()).optional(), // subset of the scale; default all
  price: z.string().regex(/^\d+(\.\d{1,2})?$/).optional().nullable(),
  collectionId: z.string().uuid().optional().nullable(),
  plannedUnits: z.number().int().min(0).optional(),
});

export async function createStyle(actor: Actor, input: z.infer<typeof createStyleSchema>) {
  requirePermission(actor, "style:create");
  const i = createStyleSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const scale = await tx.sizeScale.findFirst({ where: { id: i.sizeScaleId, organizationId: actor.organizationId }, include: { sizes: { orderBy: { sortOrder: "asc" } } } });
    if (!scale) throw notFound("Size scale");
    const sizes = i.sizeCodes?.length ? scale.sizes.filter((s) => i.sizeCodes!.includes(s.code)) : scale.sizes;
    if (!sizes.length) throw invalid("Select at least one size");
    if (await tx.style.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code: i.code.toUpperCase() } } })) throw conflict(`Style code ${i.code} already exists`);
    if (new Set(i.colorways.map((c) => c.code.toUpperCase())).size !== i.colorways.length) throw invalid("Colorway codes must be unique");
    if (i.categoryId && !(await tx.category.findFirst({ where: { id: i.categoryId, organizationId: actor.organizationId } }))) throw notFound("Category");
    const style = await tx.style.create({
      data: {
        organizationId: actor.organizationId, code: i.code.toUpperCase(), name: i.name, categoryId: i.categoryId ?? null, sizeScaleId: scale.id,
        description: i.description, silhouette: i.silhouette, fit: i.fit, imageUrl: i.imageUrl, isCore: i.isCore ?? false, designerId: actor.userId,
        isDemo: actor.isDemoOrg,
      },
    });
    const matrix = buildSkuMatrix({ styleCode: style.code, colorways: i.colorways.map((c) => ({ code: c.code.toUpperCase() })), sizes });
    for (const c of i.colorways) {
      const cw = await tx.colorway.create({ data: { styleId: style.id, code: c.code.toUpperCase(), name: c.name, hex: c.hex } });
      for (const s of sizes) {
        const m = matrix.find((x) => x.colorCode === cw.code && x.sizeCode === s.code)!;
        if (await tx.sku.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code: m.code } } })) throw conflict(`SKU ${m.code} already exists`);
        const sku = await tx.sku.create({ data: { organizationId: actor.organizationId, colorwayId: cw.id, sizeId: s.id, code: m.code } });
        if (i.price) await tx.skuPrice.create({ data: { skuId: sku.id, currency: actor.baseCurrency, amount: i.price, createdById: actor.userId } });
      }
    }
    await tx.designRevision.create({ data: { styleId: style.id, revision: 1, stage: "RESEARCH", notes: "Style created", authorId: actor.userId } });
    if (i.collectionId) await addStyleToCollectionTx(tx, actor, i.collectionId, style.id, i.plannedUnits ?? 0);
    await audit(tx, actor, { action: "style.created", resourceType: "style", resourceId: style.id, after: { code: style.code, skus: matrix.length } });
    return { style, skuCount: matrix.length };
  });
}

export async function addStyleToCollectionTx(tx: Tx, actor: Actor, collectionId: string, styleId: string, plannedUnits: number) {
  const col = await tx.collection.findFirst({ where: { id: collectionId, organizationId: actor.organizationId } });
  if (!col) throw notFound("Collection");
  if (["CLOSED", "ARCHIVED"].includes(col.status)) throw precondition("Collection is closed");
  const style = await tx.style.findFirst({ where: { id: styleId, organizationId: actor.organizationId } });
  if (!style) throw notFound("Style");
  // Membership, never a duplicated SKU: the style keeps its permanent ID.
  const cs = await tx.collectionStyle.upsert({
    where: { collectionId_styleId: { collectionId, styleId } },
    create: { collectionId, styleId, plannedUnits },
    update: { plannedUnits },
  });
  await tx.collection.update({ where: { id: collectionId }, data: { version: { increment: 1 } } });
  await invalidateApprovals(tx, actor, "collection", collectionId, "Assortment changed");
  return cs;
}

export async function addColorway(actor: Actor, styleId: string, c: { code: string; name: string; hex?: string | null }) {
  requirePermission(actor, "style:edit");
  return prisma.$transaction(async (tx) => {
    const style = await tx.style.findFirst({ where: { id: styleId, organizationId: actor.organizationId }, include: { sizeScale: { include: { sizes: true } }, colorways: { include: { skus: { include: { size: true } } } } } });
    if (!style) throw notFound("Style");
    const cc = c.code.toUpperCase();
    if (style.colorways.some((x) => x.code === cc)) throw conflict("Colorway already exists");
    const usedSizes = new Map<string, { id: string; code: string }>();
    for (const cw of style.colorways) for (const s of cw.skus) usedSizes.set(s.size.id, s.size);
    const sizes = usedSizes.size ? [...usedSizes.values()] : style.sizeScale.sizes;
    const cw = await tx.colorway.create({ data: { styleId, code: cc, name: c.name, hex: c.hex } });
    for (const s of sizes) await tx.sku.create({ data: { organizationId: actor.organizationId, colorwayId: cw.id, sizeId: s.id, code: skuCode(style.code, cc, s.code) } });
    await tx.style.update({ where: { id: styleId }, data: { version: { increment: 1 } } });
    await audit(tx, actor, { action: "colorway.added", resourceType: "style", resourceId: styleId, after: { colorway: cc, skus: sizes.length } });
    return cw;
  });
}

/** Versioned price: closes the current price, preserves history (orders keep their captured price). */
export async function setStylePrice(actor: Actor, styleId: string, amount: string, channel = "default") {
  requirePermission(actor, "style:edit");
  if (!/^\d+(\.\d{1,2})?$/.test(amount) || D(amount).lte(0)) throw invalid("Price must be a positive amount");
  return prisma.$transaction(async (tx) => {
    const skus = await tx.sku.findMany({ where: { organizationId: actor.organizationId, colorway: { styleId } } });
    if (!skus.length) throw notFound("Style SKUs");
    const now = new Date();
    for (const s of skus) {
      await tx.skuPrice.updateMany({ where: { skuId: s.id, channel, effectiveTo: null }, data: { effectiveTo: now } });
      await tx.skuPrice.create({ data: { skuId: s.id, channel, currency: actor.baseCurrency, amount, effectiveFrom: now, createdById: actor.userId } });
    }
    await audit(tx, actor, { action: "price.changed", resourceType: "style", resourceId: styleId, after: { amount, channel } });
  });
}

export async function addDesignRevision(actor: Actor, styleId: string, r: { stage: DesignStage; notes?: string; files?: string[]; isConceptAI?: boolean }) {
  requirePermission(actor, "design:create");
  return prisma.$transaction(async (tx) => {
    const style = await tx.style.findFirst({ where: { id: styleId, organizationId: actor.organizationId } });
    if (!style) throw notFound("Style");
    if (STAGES.indexOf(r.stage) >= STAGES.indexOf("APPROVED_SAMPLE")) throw precondition("Approved-sample and release stages are reached through approvals, not manual revisions");
    const last = await tx.designRevision.findFirst({ where: { styleId }, orderBy: { revision: "desc" } });
    const rev = await tx.designRevision.create({ data: { styleId, revision: (last?.revision ?? 0) + 1, stage: r.stage, notes: r.notes, files: r.files ?? [], isConceptAI: r.isConceptAI ?? false, authorId: actor.userId } });
    await tx.style.update({ where: { id: styleId }, data: { designStage: r.stage } });
    await audit(tx, actor, { action: "design.revision", resourceType: "style", resourceId: styleId, after: { revision: rev.revision, stage: r.stage } });
    return rev;
  });
}

// ── Samples ──
export async function requestSample(actor: Actor, styleId: string) {
  requirePermission(actor, "sample:create");
  return prisma.$transaction(async (tx) => {
    const style = await tx.style.findFirst({ where: { id: styleId, organizationId: actor.organizationId } });
    if (!style) throw notFound("Style");
    const count = await tx.sample.count({ where: { styleId } });
    const rev = await tx.designRevision.findFirst({ where: { styleId }, orderBy: { revision: "desc" } });
    const s = await tx.sample.create({ data: { styleId, code: `S${count + 1}`, revision: rev?.revision ?? 1, status: "REQUESTED" } });
    if (STAGES.indexOf(style.designStage) < STAGES.indexOf("FIRST_SAMPLE")) await tx.style.update({ where: { id: styleId }, data: { designStage: "FIRST_SAMPLE" } });
    await audit(tx, actor, { action: "sample.requested", resourceType: "style", resourceId: styleId, after: { sample: s.code } });
    return s;
  });
}

export async function reviewSample(actor: Actor, sampleId: string, decision: "approve" | "reject", fitComments: string) {
  requirePermission(actor, "sample:approve");
  if (decision === "reject" && !fitComments.trim()) throw precondition("Fit comments are required when rejecting a sample");
  return prisma.$transaction(async (tx) => {
    const s = await tx.sample.findFirst({ where: { id: sampleId, style: { organizationId: actor.organizationId } }, include: { style: { include: { collections: { include: { collection: { include: { projects: true } } } } } } } });
    if (!s) throw notFound("Sample");
    if (["APPROVED", "REJECTED"].includes(s.status)) throw precondition("Sample already reviewed");
    await tx.sample.update({ where: { id: s.id }, data: { status: decision === "approve" ? "APPROVED" : "REJECTED", fitComments, reviewerId: actor.userId, reviewedAt: new Date() } });
    if (decision === "approve") {
      await tx.style.update({ where: { id: s.styleId }, data: { designStage: "APPROVED_SAMPLE" } });
    } else {
      // Rejection keeps all revisions/files and generates a correction task.
      await tx.style.update({ where: { id: s.styleId }, data: { designStage: "FITTING" } });
      const project = s.style.collections.flatMap((c) => c.collection.projects)[0];
      if (project) {
        const today = new Date();
        await tx.task.create({ data: { organizationId: actor.organizationId, projectId: project.id, title: `Correct ${s.style.code} after sample ${s.code}: ${fitComments.slice(0, 80)}`, assigneeId: s.style.designerId, priority: "high", forecastStart: today, forecastEnd: new Date(today.getTime() + 7 * 86400000), durationDays: 7, linkedType: "style", linkedId: s.styleId } });
      }
    }
    await audit(tx, actor, { action: `sample.${decision}d`, resourceType: "style", resourceId: s.styleId, after: { sample: s.code }, reason: fitComments });
  });
}

// ── Tech packs & BOM ──
export async function createTechPackVersion(actor: Actor, styleId: string, data: { constructionNotes?: string; measurements?: unknown }) {
  requirePermission(actor, "tech_pack:create");
  return prisma.$transaction(async (tx) => {
    const style = await tx.style.findFirst({ where: { id: styleId, organizationId: actor.organizationId } });
    if (!style) throw notFound("Style");
    const last = await tx.techPackVersion.findFirst({ where: { styleId }, orderBy: { version: "desc" }, include: { bomLines: true } });
    if (last && (last.status === "DRAFT" || last.status === "SUBMITTED")) throw precondition(`Tech pack v${last.version} is still ${last.status.toLowerCase()}`);
    const tp = await tx.techPackVersion.create({
      data: {
        styleId, version: (last?.version ?? 0) + 1, constructionNotes: data.constructionNotes ?? last?.constructionNotes, measurements: (data.measurements ?? last?.measurements ?? undefined) as object | undefined,
        bomLines: { create: (last?.bomLines ?? []).map((b) => ({ materialId: b.materialId, quantity: b.quantity, uom: b.uom, placement: b.placement })) },
      },
    });
    if (STAGES.indexOf(style.designStage) < STAGES.indexOf("TECH_PACK")) await tx.style.update({ where: { id: styleId }, data: { designStage: "TECH_PACK" } });
    await audit(tx, actor, { action: "tech_pack.created", resourceType: "tech_pack", resourceId: tp.id, after: { version: tp.version, copiedFrom: last?.version ?? null } });
    return tp;
  });
}

export async function addBomLine(actor: Actor, techPackId: string, l: { materialId: string; quantity: string; uom: string; placement?: string }) {
  requirePermission(actor, "tech_pack:edit");
  return prisma.$transaction(async (tx) => {
    const tp = await tx.techPackVersion.findFirst({ where: { id: techPackId, style: { organizationId: actor.organizationId } } });
    if (!tp) throw notFound("Tech pack");
    if (tp.status !== "DRAFT") throw precondition("Only draft tech packs can be edited. Create a new version to change an approved BOM.");
    const mat = await tx.material.findFirst({ where: { id: l.materialId, organizationId: actor.organizationId } });
    if (!mat) throw notFound("Material");
    // Explicit units only: never infer weight→length.
    if (l.uom !== mat.uom) throw invalid(`Material is measured in ${mat.uom}; convert explicitly before adding (got ${l.uom})`);
    if (!(Number(l.quantity) > 0)) throw invalid("Quantity must be positive");
    const line = await tx.bomLine.create({ data: { techPackId, materialId: mat.id, quantity: l.quantity, uom: l.uom, placement: l.placement } });
    await audit(tx, actor, { action: "bom.line_added", resourceType: "tech_pack", resourceId: techPackId, after: { material: mat.code, quantity: l.quantity, uom: l.uom } });
    return line;
  });
}

export async function submitTechPack(actor: Actor, techPackId: string) {
  requirePermission(actor, "tech_pack:submit");
  return prisma.$transaction(async (tx) => {
    const tp = await tx.techPackVersion.findFirst({ where: { id: techPackId, style: { organizationId: actor.organizationId } }, include: { style: true, bomLines: { include: { material: true } } } });
    if (!tp) throw notFound("Tech pack");
    if (tp.status !== "DRAFT") throw precondition("Only a draft can be submitted");
    if (!tp.bomLines.length) throw precondition("Add at least one BOM line before submitting");
    await tx.techPackVersion.update({ where: { id: tp.id }, data: { status: "SUBMITTED" } });
    return requestApproval(tx, actor, {
      type: "tech_pack", targetType: "tech_pack", targetId: tp.id, targetVersion: tp.version, requiredPermission: "tech_pack:approve",
      title: `Tech pack ${tp.style.code} v${tp.version}`,
      snapshot: { style: tp.style.code, version: tp.version, notes: tp.constructionNotes, bom: tp.bomLines.map((b) => ({ material: b.material.code, qty: b.quantity.toString(), uom: b.uom })) },
    });
  });
}

registerVersionReader("tech_pack", async (tx, id) => (await tx.techPackVersion.findUnique({ where: { id } }))?.version ?? null);
registerApprovalHandler("tech_pack", async (tx, actor, req, decision) => {
  const tp = await tx.techPackVersion.findUniqueOrThrow({ where: { id: req.targetId } });
  if (decision === "approve") {
    await tx.techPackVersion.updateMany({ where: { styleId: tp.styleId, status: "APPROVED" }, data: { status: "SUPERSEDED" } });
    await tx.techPackVersion.update({ where: { id: tp.id }, data: { status: "APPROVED", approvedById: actor.userId, approvedAt: new Date() } });
    const style = await tx.style.findUniqueOrThrow({ where: { id: tp.styleId } });
    if (style.status === "DRAFT") await tx.style.update({ where: { id: style.id }, data: { status: "APPROVED" } });
  } else {
    await tx.techPackVersion.update({ where: { id: tp.id }, data: { status: decision === "reject" ? "REJECTED" : "DRAFT" } });
  }
});

// ── Costing ──
export const costSchema = z.object({
  materialCost: z.string(), labourCost: z.string(), factoryPrice: z.string(), freightDuty: z.string(), packaging: z.string(), qualityCost: z.string(),
});
export async function createCostEstimate(actor: Actor, styleId: string, c: z.infer<typeof costSchema>) {
  requirePermission(actor, "style:edit");
  const v = costSchema.parse(c);
  for (const [k, val] of Object.entries(v)) if (!/^\d+(\.\d{1,4})?$/.test(val)) throw invalid(`${k} must be a non-negative amount`);
  return prisma.$transaction(async (tx) => {
    const style = await tx.style.findFirst({ where: { id: styleId, organizationId: actor.organizationId } });
    if (!style) throw notFound("Style");
    const last = await tx.costVersion.findFirst({ where: { styleId }, orderBy: { version: "desc" } });
    // landed = factory price (which already includes material+labour) + freight/duty + packaging + quality
    const landed = D(v.factoryPrice).plus(v.freightDuty).plus(v.packaging).plus(v.qualityCost);
    const cv = await tx.costVersion.create({ data: { styleId, version: (last?.version ?? 0) + 1, kind: "estimate", currency: actor.baseCurrency, ...v, landedCost: landed.toString() } });
    await audit(tx, actor, { action: "cost.estimated", resourceType: "style", resourceId: styleId, after: { version: cv.version, landed: landed.toString() } });
    return cv;
  });
}
export async function approveCostVersion(actor: Actor, costVersionId: string) {
  requirePermission(actor, "style:approve");
  return prisma.$transaction(async (tx) => {
    const cv = await tx.costVersion.findFirst({ where: { id: costVersionId, style: { organizationId: actor.organizationId } } });
    if (!cv) throw notFound("Cost version");
    if (cv.isLocked) throw precondition("Cost version already locked");
    await tx.costVersion.update({ where: { id: cv.id }, data: { kind: "approved", isLocked: true } });
    await audit(tx, actor, { action: "cost.approved", resourceType: "style", resourceId: cv.styleId, after: { version: cv.version, landed: cv.landedCost.toString() } });
  });
}

/** Latest approved tech pack for a style (the only revision a PO may reference). */
export async function approvedTechPack(tx: Tx, styleId: string) {
  return tx.techPackVersion.findFirst({ where: { styleId, status: "APPROVED" }, orderBy: { version: "desc" } });
}
