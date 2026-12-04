"use server";
// Server actions: thin adapters from forms to domain services. Every action re-validates the session and
// permissions server-side (services enforce resource:action + organization scope).
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { login, logout, SESSION_COOKIE } from "@/server/auth";
import { getActor } from "@/server/session";
import { DomainError } from "@/server/errors";
import { ZodError } from "zod";
import { decideApproval } from "@/server/services/approvals";
import * as col from "@/server/services/collections";
import * as product from "@/server/services/product";
import * as proc from "@/server/services/procurement";
import * as inv from "@/server/services/inventory";
import * as sales from "@/server/services/sales";
import { prisma } from "@/server/db";
import { BASE_PATH } from "@/lib/base";
import * as rec from "@/server/services/records";
import * as cat from "@/server/services/catalog";

export type ActionState = { ok: boolean; message: string; at?: number } | null;
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const n = (fd: FormData, k: string) => Number(fd.get(k) ?? 0);

async function run(fn: () => Promise<string | void>, revalidate: string[] = ["/"]): Promise<ActionState> {
  const actor = await getActor();
  if (!actor) return { ok: false, message: "Your session expired. Sign in again." };
  try {
    const msg = await fn();
    for (const p of revalidate) revalidatePath(p, "layout");
    return { ok: true, message: msg || "Saved", at: Date.now() };
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, message: e.message, at: Date.now() };
    if (e instanceof ZodError) return { ok: false, message: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "), at: Date.now() };
    console.error(e);
    return { ok: false, message: "Something went wrong. Nothing was saved.", at: Date.now() };
  }
}
async function me() { const a = await getActor(); if (!a) throw new DomainError("UNAUTHENTICATED", "Sign in again"); return a; }

// ── auth ──
export async function loginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  try {
    const { token, expiresAt } = await login(s(fd, "email"), String(fd.get("password") ?? ""));
    (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: BASE_PATH || "/", expires: expiresAt });
  } catch (e) {
    if (!(e instanceof DomainError)) console.error("login failed", e);
    return { ok: false, message: e instanceof DomainError ? e.message : "Sign-in failed" };
  }
  redirect("/");
}
export async function logoutAction() {
  const c = await cookies();
  const t = c.get(SESSION_COOKIE)?.value;
  if (t) await logout(t);
  c.delete({ name: SESSION_COOKIE, path: BASE_PATH || "/" });
  redirect("/login");
}

// ── approvals ──
export async function decideAction(_: ActionState, fd: FormData) {
  return run(async () => { const r = await decideApproval(await me(), s(fd, "id"), s(fd, "decision") as "approve" | "reject" | "revise", s(fd, "reason") || undefined); return `Request ${r.status.toLowerCase().replace("_", " ")}`; });
}

// ── collections & projects ──
export async function createSeasonAction(_: ActionState, fd: FormData) {
  return run(async () => { await col.createSeason(await me(), { code: s(fd, "code"), label: s(fd, "label"), startDate: s(fd, "startDate"), endDate: s(fd, "endDate") }); return "Season created"; });
}
export async function createCollectionAction(_: ActionState, fd: FormData) {
  let id = "";
  const r = await run(async () => {
    const c = await col.createCollection(await me(), { seasonId: s(fd, "seasonId"), code: s(fd, "code"), name: s(fd, "name"), type: (s(fd, "type") || "main") as "main", narrative: s(fd, "narrative") || null, targetLaunchDate: s(fd, "targetLaunchDate") || null, budget: s(fd, "budget") || null, targetRevenue: s(fd, "targetRevenue") || null, targetMarginPct: s(fd, "targetMarginPct") || null });
    id = c.id;
  });
  if (r?.ok) redirect(`/collections/${id}`);
  return r;
}
export async function submitPlanAction(_: ActionState, fd: FormData) { return run(async () => { await col.submitCollectionPlan(await me(), s(fd, "id")); return "Plan submitted for approval"; }); }
export async function launchDateAction(_: ActionState, fd: FormData) { return run(async () => { await col.changeLaunchDate(await me(), s(fd, "id"), s(fd, "date"), s(fd, "reason")); return "Launch date changed"; }); }
export async function addStyleToCollectionAction(_: ActionState, fd: FormData) { return run(async () => { await col.addStyleToCollection(await me(), s(fd, "collectionId"), s(fd, "styleId"), n(fd, "plannedUnits")); return "Style added — product ID preserved"; }); }
export async function rescheduleAction(_: ActionState, fd: FormData) {
  return run(async () => { const r = await col.rescheduleTask(await me(), s(fd, "id"), s(fd, "date"), s(fd, "reason")); return `Forecast updated · ${r.changed.length} dependent task(s) moved${r.conflicts.length ? " · launch at risk" : ""}`; });
}
export async function completeTaskAction(_: ActionState, fd: FormData) { return run(async () => { await col.completeTask(await me(), s(fd, "id")); return "Task completed"; }); }

// ── products ──
export async function createStyleAction(_: ActionState, fd: FormData) {
  let id = "";
  const r = await run(async () => {
    const colorways = s(fd, "colorways").split(",").map((x) => x.trim()).filter(Boolean).map((x) => { const [code, ...name] = x.split(":"); return { code: code.trim().toUpperCase(), name: (name.join(":") || code).trim() }; });
    const res = await product.createStyle(await me(), { code: s(fd, "code"), name: s(fd, "name"), categoryId: s(fd, "categoryId") || null, sizeScaleId: s(fd, "sizeScaleId"), colorways, sizeCodes: fd.getAll("sizes").map(String), price: s(fd, "price") || null, collectionId: s(fd, "collectionId") || null, plannedUnits: n(fd, "plannedUnits") || 0, description: s(fd, "description") || null });
    id = res.style.id;
    return `${res.skuCount} SKUs created`;
  });
  if (r?.ok) redirect(`/products/${id}`);
  return r;
}
export async function addColorwayAction(_: ActionState, fd: FormData) { return run(async () => { await product.addColorway(await me(), s(fd, "styleId"), { code: s(fd, "code"), name: s(fd, "name"), hex: s(fd, "hex") || null }); return "Colorway added with SKUs"; }); }
export async function setPriceAction(_: ActionState, fd: FormData) { return run(async () => { await product.setStylePrice(await me(), s(fd, "styleId"), s(fd, "amount")); return "Price updated (history preserved)"; }); }
export async function addRevisionAction(_: ActionState, fd: FormData) { return run(async () => { const r = await product.addDesignRevision(await me(), s(fd, "styleId"), { stage: s(fd, "stage") as never, notes: s(fd, "notes") }); return `Revision ${r.revision} saved`; }); }
export async function requestSampleAction(_: ActionState, fd: FormData) { return run(async () => { const x = await product.requestSample(await me(), s(fd, "styleId")); return `Sample ${x.code} requested`; }); }
export async function reviewSampleAction(_: ActionState, fd: FormData) { return run(async () => { await product.reviewSample(await me(), s(fd, "sampleId"), s(fd, "decision") as "approve" | "reject", s(fd, "comments")); return "Sample reviewed"; }); }
export async function newTechPackAction(_: ActionState, fd: FormData) { return run(async () => { const tp = await product.createTechPackVersion(await me(), s(fd, "styleId"), { constructionNotes: s(fd, "notes") || undefined }); return `Tech pack v${tp.version} created`; }); }
export async function addBomAction(_: ActionState, fd: FormData) { return run(async () => { await product.addBomLine(await me(), s(fd, "techPackId"), { materialId: s(fd, "materialId"), quantity: s(fd, "quantity"), uom: s(fd, "uom"), placement: s(fd, "placement") }); return "BOM line added"; }); }
export async function submitTechPackAction(_: ActionState, fd: FormData) { return run(async () => { await product.submitTechPack(await me(), s(fd, "techPackId")); return "Submitted for approval"; }); }
export async function costEstimateAction(_: ActionState, fd: FormData) {
  return run(async () => { const cv = await product.createCostEstimate(await me(), s(fd, "styleId"), { materialCost: s(fd, "materialCost"), labourCost: s(fd, "labourCost"), factoryPrice: s(fd, "factoryPrice"), freightDuty: s(fd, "freightDuty"), packaging: s(fd, "packaging"), qualityCost: s(fd, "qualityCost") }); return `Cost v${cv.version} estimated: landed ${cv.landedCost}`; });
}
export async function approveCostAction(_: ActionState, fd: FormData) { return run(async () => { await product.approveCostVersion(await me(), s(fd, "id")); return "Cost locked"; }); }

// ── procurement ──
export async function createPoAction(_: ActionState, fd: FormData) {
  let id = "";
  const r = await run(async () => {
    const skuIds = fd.getAll("skuId").map(String), qtys = fd.getAll("qty").map(Number), prices = fd.getAll("unitPrice").map(String);
    const lines = skuIds.map((skuId, i) => ({ skuId, quantity: qtys[i], unitPrice: prices[i] })).filter((l) => l.quantity > 0);
    const po = await proc.createPurchaseOrder(await me(), { supplierId: s(fd, "supplierId"), dueDate: s(fd, "dueDate"), lines, moqExceptionReason: s(fd, "moqExceptionReason") || null, notes: s(fd, "notes") || null });
    id = po.id;
  });
  if (r?.ok) redirect(`/purchasing/${id}`);
  return r;
}
export async function submitPoAction(_: ActionState, fd: FormData) { return run(async () => { await proc.submitPurchaseOrder(await me(), s(fd, "id")); return "PO submitted for approval"; }); }
export async function receivePoAction(_: ActionState, fd: FormData) {
  return run(async () => {
    const ids = fd.getAll("poLineId").map(String), acc = fd.getAll("accepted").map(Number), rej = fd.getAll("rejected").map(Number);
    const r = await proc.receivePurchaseOrder(await me(), { purchaseOrderId: s(fd, "id"), locationId: s(fd, "locationId"), idempotencyKey: s(fd, "idempotencyKey"), freightCost: s(fd, "freight") || "0", dutyCost: s(fd, "duty") || "0", allocationBasis: (s(fd, "basis") || "units") as "units", lines: ids.map((poLineId, i) => ({ poLineId, acceptedQty: acc[i] || 0, rejectedQty: rej[i] || 0 })) });
    return r.replayed ? "This receipt was already posted — nothing changed" : `Receipt ${r.receipt.number} posted`;
  });
}
export async function cancelPoAction(_: ActionState, fd: FormData) { return run(async () => { const r = await proc.cancelOpenQuantity(await me(), s(fd, "id"), s(fd, "reason")); return `Released ${r.released} of open commitment`; }); }
export async function advanceProductionAction(_: ActionState, fd: FormData) { return run(async () => { await proc.advanceProduction(await me(), s(fd, "id"), s(fd, "stage") as never, s(fd, "reason") || undefined); return "Stage updated"; }); }
export async function productionForecastAction(_: ActionState, fd: FormData) { return run(async () => { await proc.updateProductionForecast(await me(), s(fd, "id"), s(fd, "date"), s(fd, "reason")); return "Ship forecast updated"; }); }
export async function payScheduleAction(_: ActionState, fd: FormData) { return run(async () => { await proc.markPaymentPaid(await me(), s(fd, "id"), s(fd, "cashAccountId"), s(fd, "date")); return "Payment recorded"; }); }
export async function invoiceAction(_: ActionState, fd: FormData) { return run(async () => { await proc.recordSupplierInvoice(await me(), { purchaseOrderId: s(fd, "id"), invoiceNumber: s(fd, "invoiceNumber"), amount: s(fd, "amount"), invoiceDate: s(fd, "date") }); return "Invoice recorded"; }); }

// ── inventory ──
export async function transferAction(_: ActionState, fd: FormData) { return run(async () => { const t = await inv.createTransfer(await me(), { skuId: s(fd, "skuId"), fromLocationId: s(fd, "from"), toLocationId: s(fd, "to"), quantity: n(fd, "quantity"), idempotencyKey: s(fd, "idempotencyKey") }); return `Transfer ${t.number} dispatched`; }); }
export async function receiveTransferAction(_: ActionState, fd: FormData) { return run(async () => { await inv.receiveTransfer(await me(), s(fd, "id")); return "Transfer received"; }); }
export async function adjustmentAction(_: ActionState, fd: FormData) { return run(async () => { await inv.requestAdjustment(await me(), { skuId: s(fd, "skuId"), locationId: s(fd, "locationId"), quantity: n(fd, "quantity"), reason: s(fd, "reason") }); return "Adjustment sent for approval"; }); }

// ── sales ──
export async function importOrdersAction(_: ActionState, fd: FormData) {
  return run(async () => {
    const file = fd.get("file");
    const text = file instanceof File && file.size ? await file.text() : s(fd, "csv");
    if (!text) throw new DomainError("VALIDATION", "Choose a CSV file or paste rows");
    const { orders, errors } = sales.parseOrdersCsv(text);
    const actor = await me();
    let created = 0, replayed = 0; const failed: string[] = errors.map((e) => `row ${e.row}: ${e.message}`);
    for (const o of orders) {
      try { const r = await sales.ingestOrder(actor, o); if (r.replayed) replayed++; else created++; } catch (e) { failed.push(`${o.externalId}: ${e instanceof Error ? e.message : "failed"}`); }
    }
    if (failed.length && !created && !replayed) throw new DomainError("VALIDATION", failed.slice(0, 5).join(" · "));
    return `${created} imported · ${replayed} duplicates ignored${failed.length ? ` · ${failed.length} in review: ${failed.slice(0, 3).join(" · ")}` : ""}`;
  });
}
export async function fulfillAction(_: ActionState, fd: FormData) { return run(async () => { await sales.fulfillOrder(await me(), s(fd, "id")); return "Order fulfilled — sale and COGS posted"; }); }
export async function cancelOrderAction(_: ActionState, fd: FormData) { return run(async () => { await sales.cancelOrder(await me(), s(fd, "id"), s(fd, "reason")); return "Order cancelled, reservations released"; }); }
export async function returnAction(_: ActionState, fd: FormData) { return run(async () => { const r = await sales.returnLine(await me(), { orderLineId: s(fd, "lineId"), quantity: n(fd, "quantity"), restock: s(fd, "restock") === "yes", reason: s(fd, "reason"), idempotencyKey: s(fd, "idempotencyKey") }); return r.replayed ? "Already processed" : `Refund ${r.returnLine.refundAmount} + tax ${r.returnLine.refundTax}`; }); }

// ── alerts & notifications ──
export async function resolveAlertAction(_: ActionState, fd: FormData) {
  return run(async () => { const a = await me(); await prisma.alert.updateMany({ where: { id: s(fd, "id"), organizationId: a.organizationId }, data: { status: "resolved", resolvedAt: new Date() } }); return "Alert resolved"; });
}
export async function readNotificationsAction() {
  const a = await getActor(); if (!a) return;
  await prisma.notification.updateMany({ where: { userId: a.userId, organizationId: a.organizationId, readAt: null }, data: { readAt: new Date() } });
  revalidatePath("/", "layout");
}
export async function newKey() { return randomUUID(); }

// ── decisions & documents ──
export async function createDecisionAction(_: ActionState, fd: FormData) {
  return run(async () => { await rec.createDecision(await me(), { title: s(fd, "title"), hypothesis: s(fd, "hypothesis"), selectedAction: s(fd, "selectedAction"), alternatives: s(fd, "alternatives") || null, baseline: s(fd, "baseline") || null, target: s(fd, "target") || null, reviewDate: s(fd, "reviewDate") || null }); return "Decision recorded"; });
}
export async function decisionOutcomeAction(_: ActionState, fd: FormData) { return run(async () => { await rec.recordOutcome(await me(), s(fd, "id"), s(fd, "actualOutcome"), s(fd, "retrospective")); return "Outcome recorded"; }); }
export async function uploadDocumentAction(_: ActionState, fd: FormData) {
  return run(async () => {
    const f = fd.get("file");
    const r = await rec.uploadDocument(await me(), { documentId: s(fd, "documentId") || null, name: s(fd, "name"), type: s(fd, "type"), counterparty: s(fd, "counterparty") || null, confidentiality: s(fd, "confidentiality") || "internal", effectiveDate: s(fd, "effectiveDate") || null, expiryDate: s(fd, "expiryDate") || null, renewalNoticeDays: n(fd, "renewalNoticeDays") || null, file: f as File });
    return `Uploaded version ${r.version.version} · sha256 ${r.version.sha256.slice(0, 10)}…`;
  });
}

// ── master data edits ──
const optInt = (fd: FormData, k: string) => { const v = s(fd, k); return v === "" ? null : Number(v); };
const list = (fd: FormData, k: string) => s(fd, k).split(",").map((x) => x.trim()).filter(Boolean);
export async function updateStyleAction(_: ActionState, fd: FormData) {
  return run(async () => {
    await cat.updateStyle(await me(), s(fd, "id"), { code: s(fd, "code"), name: s(fd, "name"), categoryId: s(fd, "categoryId") || null, description: s(fd, "description"), silhouette: s(fd, "silhouette"), fit: s(fd, "fit"), careInstructions: s(fd, "careInstructions"), imageUrl: s(fd, "imageUrl"), isCore: fd.get("isCore") === "on", status: s(fd, "status") as never });
    return "Style updated";
  });
}
export async function updateCollectionAction(_: ActionState, fd: FormData) {
  return run(async () => {
    await col.updateCollection(await me(), s(fd, "id"), { name: s(fd, "name"), narrative: s(fd, "narrative") || null, budget: s(fd, "budget") || undefined, targetRevenue: s(fd, "targetRevenue") || undefined, targetMarginPct: s(fd, "targetMarginPct") || undefined } as never);
    return "Collection updated";
  });
}
function materialInput(fd: FormData) {
  return { code: s(fd, "code"), name: s(fd, "name"), type: s(fd, "type") as never, composition: s(fd, "composition"), uom: s(fd, "uom") as never, gsm: optInt(fd, "gsm"), widthCm: optInt(fd, "widthCm"), colorRef: s(fd, "colorRef"), swatchHex: s(fd, "swatchHex") || null, certifications: list(fd, "certifications") };
}
export async function createMaterialAction(_: ActionState, fd: FormData) { return run(async () => { const m = await cat.createMaterial(await me(), materialInput(fd)); return `Material ${m.code} added`; }); }
export async function updateMaterialAction(_: ActionState, fd: FormData) { return run(async () => { const archive = fd.get("archive") === "on"; await cat.updateMaterial(await me(), s(fd, "id"), { ...materialInput(fd), archive }); return archive ? "Material archived" : "Material updated"; }); }
function supplierInput(fd: FormData) {
  return { code: s(fd, "code"), legalName: s(fd, "legalName"), country: s(fd, "country") || null, currency: s(fd, "currency") || "USD", moqUnits: optInt(fd, "moqUnits"), leadTimeDays: optInt(fd, "leadTimeDays"), paymentTerms: s(fd, "paymentTerms") || null, incoterm: s(fd, "incoterm") || null, contactEmail: s(fd, "contactEmail") || null, capabilities: list(fd, "capabilities") };
}
export async function createSupplierAction(_: ActionState, fd: FormData) { return run(async () => { const x = await proc.createSupplier(await me(), supplierInput(fd)); return `Supplier ${x.code} added`; }); }
export async function updateSupplierAction(_: ActionState, fd: FormData) { return run(async () => { await cat.updateSupplier(await me(), s(fd, "id"), { ...supplierInput(fd), isActive: fd.get("isActive") === "on" }); return "Supplier updated"; }); }
