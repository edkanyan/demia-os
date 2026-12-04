// Editing master data: style details, materials and suppliers. Every change is permission-checked,
// organization-scoped and audited with before/after values.
import { z } from "zod";
import { prisma } from "../db";
import { audit } from "../audit";
import { type Actor, requirePermission } from "../auth";
import { conflict, notFound } from "../errors";
import { supplierSchema } from "./procurement";

const opt = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
const codeRe = /^[A-Za-z0-9-]+$/;

export const styleUpdateSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(codeRe, "Use letters, digits and dashes"),
  name: z.string().trim().min(2).max(120),
  categoryId: z.string().uuid().optional().nullable().or(z.literal("")).transform((v) => v || null),
  description: opt(4000), silhouette: opt(120), fit: opt(120), careInstructions: opt(1000),
  imageUrl: opt(500).refine((v) => !v || v.startsWith("/") || /^https:\/\//.test(v), "Image must be an https:// link"),
  isCore: z.boolean(),
  status: z.enum(["DRAFT", "APPROVED", "ACTIVE", "DISCONTINUED", "ARCHIVED"]),
});

/** Edits a style's details. A code change keeps the old code as an alias; existing SKU codes stay unchanged. */
export async function updateStyle(actor: Actor, id: string, input: z.input<typeof styleUpdateSchema>) {
  requirePermission(actor, "style:edit");
  const i = styleUpdateSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const s = await tx.style.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!s) throw notFound("Style");
    const code = i.code.toUpperCase();
    if (code !== s.code) {
      if (await tx.style.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code } } })) throw conflict(`Style code ${code} already exists`);
      await tx.styleCodeAlias.create({ data: { styleId: s.id, oldCode: s.code } });
    }
    if (i.categoryId && !(await tx.category.findFirst({ where: { id: i.categoryId, organizationId: actor.organizationId } }))) throw notFound("Category");
    if (i.status === "ARCHIVED" && s.status !== "ARCHIVED") requirePermission(actor, "style:archive");
    const updated = await tx.style.update({ where: { id }, data: { ...i, code, version: { increment: 1 } } });
    await audit(tx, actor, { action: "style.updated", resourceType: "style", resourceId: id, before: s, after: updated });
    return updated;
  });
}

export const materialSchema = z.object({
  code: z.string().trim().min(2).max(30).regex(codeRe, "Use letters, digits and dashes"),
  name: z.string().trim().min(2).max(120),
  type: z.enum(["fabric", "trim", "label", "packaging"]),
  composition: opt(200), uom: z.enum(["m", "kg", "pcs"]),
  gsm: z.number().int().min(0).max(2000).optional().nullable(), widthCm: z.number().int().min(0).max(1000).optional().nullable(),
  colorRef: opt(120), swatchHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional().nullable(),
  certifications: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
});

export async function createMaterial(actor: Actor, input: z.input<typeof materialSchema>) {
  requirePermission(actor, "material:create");
  const i = materialSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const code = i.code.toUpperCase();
    if (await tx.material.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code } } })) throw conflict(`Material code ${code} already exists`);
    const m = await tx.material.create({ data: { ...i, code, organizationId: actor.organizationId, isDemo: actor.isDemoOrg } });
    await audit(tx, actor, { action: "material.created", resourceType: "material", resourceId: m.id, after: m });
    return m;
  });
}

/** The unit of measure is fixed once a material is on a BOM, so existing BOM quantities keep their meaning. */
export async function updateMaterial(actor: Actor, id: string, input: z.input<typeof materialSchema> & { archive?: boolean }) {
  requirePermission(actor, "material:edit");
  const i = materialSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const m = await tx.material.findFirst({ where: { id, organizationId: actor.organizationId }, include: { _count: { select: { bomLines: true } } } });
    if (!m) throw notFound("Material");
    const code = i.code.toUpperCase();
    if (code !== m.code && (await tx.material.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code } } }))) throw conflict(`Material code ${code} already exists`);
    if (i.uom !== m.uom && m._count.bomLines > 0) throw conflict("Unit of measure can't change: this material is already used on a BOM");
    const { _count, ...before } = m;
    const updated = await tx.material.update({ where: { id }, data: { ...i, code, isArchived: input.archive ?? m.isArchived } });
    await audit(tx, actor, { action: input.archive ? "material.archived" : "material.updated", resourceType: "material", resourceId: id, before, after: updated });
    return updated;
  });
}

export async function updateSupplier(actor: Actor, id: string, input: z.input<typeof supplierSchema> & { isActive?: boolean }) {
  requirePermission(actor, "supplier:edit");
  const i = supplierSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const s = await tx.supplier.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!s) throw notFound("Supplier");
    const code = i.code.toUpperCase();
    if (code !== s.code && (await tx.supplier.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code } } }))) throw conflict("Supplier code exists");
    const updated = await tx.supplier.update({ where: { id }, data: { ...i, code, country: i.country?.toUpperCase() ?? null, currency: i.currency.toUpperCase(), isActive: input.isActive ?? s.isActive } });
    await audit(tx, actor, { action: "supplier.updated", resourceType: "supplier", resourceId: id, before: s, after: updated });
    return updated;
  });
}
