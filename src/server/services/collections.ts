// Collection management & readiness (PRD pp.6, 31 W01). Creating a collection never creates inventory.
import { z } from "zod";
import { prisma, type Tx } from "../db";
import { audit } from "../audit";
import { type Actor, requirePermission } from "../auth";
import { conflict, invalid, notFound, precondition } from "../errors";
import { addStyleToCollectionTx } from "./product";
import { invalidateApprovals, registerApprovalHandler, registerVersionReader, requestApproval } from "./approvals";
import { propagateForecast } from "@/domain/schedule";
import { D } from "@/lib/money";

const amt = z.string().regex(/^\d+(\.\d{1,2})?$/).optional().nullable();
export const collectionSchema = z.object({
  seasonId: z.string().uuid(),
  code: z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9-]+$/),
  name: z.string().trim().min(2).max(120),
  type: z.enum(["main", "capsule", "drop", "collaboration"]).default("main"),
  narrative: z.string().max(4000).optional().nullable(),
  targetLaunchDate: z.string().date().optional().nullable(),
  budget: amt,
  targetRevenue: amt,
  targetMarginPct: z.string().regex(/^\d+(\.\d+)?$/).optional().nullable(), // e.g. "62.5"
  channel: z.string().max(60).optional().nullable(),
  coverImage: z.string().max(500).optional().nullable(),
});

export async function createSeason(actor: Actor, s: { code: string; label: string; startDate: string; endDate: string; region?: string }) {
  requirePermission(actor, "collection:create");
  if (s.endDate < s.startDate) throw invalid("Season end date must be after start date");
  return prisma.$transaction(async (tx) => {
    if (await tx.season.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code: s.code.toUpperCase() } } })) throw conflict("Season code already exists");
    const season = await tx.season.create({ data: { organizationId: actor.organizationId, code: s.code.toUpperCase(), label: s.label, startDate: new Date(s.startDate), endDate: new Date(s.endDate), region: s.region, isDemo: actor.isDemoOrg } });
    await audit(tx, actor, { action: "season.created", resourceType: "season", resourceId: season.id, after: season });
    return season;
  });
}

const MILESTONES: { title: string; offsetDays: number; duration: number; weight: number; external?: boolean }[] = [
  { title: "Assortment plan approved", offsetDays: -180, duration: 14, weight: 2 },
  { title: "Designs & tech packs approved", offsetDays: -150, duration: 30, weight: 3 },
  { title: "Samples approved", offsetDays: -110, duration: 30, weight: 3 },
  { title: "Purchase orders approved", offsetDays: -80, duration: 10, weight: 2 },
  { title: "Production complete", offsetDays: -30, duration: 45, weight: 3 },
  { title: "Goods received & inspected", offsetDays: -14, duration: 10, weight: 2 },
  { title: "Launch", offsetDays: 0, duration: 1, weight: 1, external: true },
];

export async function createCollection(actor: Actor, input: z.input<typeof collectionSchema>) {
  requirePermission(actor, "collection:create");
  const i = collectionSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const season = await tx.season.findFirst({ where: { id: i.seasonId, organizationId: actor.organizationId } });
    if (!season) throw notFound("Season");
    if (await tx.collection.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code: i.code.toUpperCase() } } })) throw conflict("Collection code already exists");
    const c = await tx.collection.create({
      data: {
        organizationId: actor.organizationId, seasonId: season.id, code: i.code.toUpperCase(), name: i.name, type: i.type, narrative: i.narrative,
        ownerId: actor.userId, currency: actor.baseCurrency, targetLaunchDate: i.targetLaunchDate ? new Date(i.targetLaunchDate) : null,
        budget: i.budget ?? null, targetRevenue: i.targetRevenue ?? null, targetMarginPct: i.targetMarginPct ? D(i.targetMarginPct).div(100).toString() : null,
        channel: i.channel, coverImage: i.coverImage, isDemo: actor.isDemoOrg,
      },
    });
    if (c.targetLaunchDate) await createMilestoneProject(tx, actor, c.id, c.code, c.name, c.targetLaunchDate);
    await audit(tx, actor, { action: "collection.created", resourceType: "collection", resourceId: c.id, after: { code: c.code } });
    return c;
  });
}

export async function createMilestoneProject(tx: Tx, actor: Actor, collectionId: string, code: string, name: string, launch: Date) {
  const project = await tx.project.create({ data: { organizationId: actor.organizationId, code: `PRJ-${code}`, name: `${name} — go to market`, collectionId, ownerId: actor.userId, isDemo: actor.isDemoOrg } });
  let prev: string | null = null;
  for (const m of MILESTONES) {
    const end = new Date(launch.getTime() + m.offsetDays * 86400000);
    const start = new Date(end.getTime() - (m.duration - 1) * 86400000);
    const t: { id: string } = await tx.task.create({ data: { organizationId: actor.organizationId, projectId: project.id, title: m.title, isMilestone: true, isExternalCommitment: !!m.external, weight: m.weight, durationDays: m.duration, forecastStart: start, forecastEnd: end, baselineStart: start, baselineEnd: end, assigneeId: actor.userId } });
    if (prev) await tx.taskDependency.create({ data: { predecessorId: prev, successorId: t.id } });
    prev = t.id;
  }
  return project;
}

export async function updateCollection(actor: Actor, id: string, patch: Partial<z.input<typeof collectionSchema>>) {
  requirePermission(actor, "collection:edit");
  return prisma.$transaction(async (tx) => {
    const c = await tx.collection.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!c) throw notFound("Collection");
    if (["CLOSED", "ARCHIVED"].includes(c.status)) throw precondition("Collection is closed");
    patch = collectionSchema.partial().parse(patch);
    const data: Record<string, unknown> = {};
    const differs = (a: unknown, b: unknown) => (a == null || b == null ? a != b : !D(String(a)).eq(D(String(b))));
    if (patch.name) data.name = patch.name;
    if (patch.narrative !== undefined) data.narrative = patch.narrative;
    if (patch.budget !== undefined && differs(patch.budget, c.budget)) data.budget = patch.budget;
    if (patch.targetRevenue !== undefined && differs(patch.targetRevenue, c.targetRevenue)) data.targetRevenue = patch.targetRevenue;
    if (patch.targetMarginPct !== undefined) { const m = patch.targetMarginPct ? D(patch.targetMarginPct).div(100).toString() : null; if (differs(m, c.targetMarginPct)) data.targetMarginPct = m; }
    const material = ["budget", "targetRevenue", "targetMarginPct"].some((k) => k in data);
    const updated = await tx.collection.update({ where: { id }, data: { ...data, version: material ? { increment: 1 } : undefined } });
    if (material) await invalidateApprovals(tx, actor, "collection", id, "Plan figures changed");
    await audit(tx, actor, { action: "collection.updated", resourceType: "collection", resourceId: id, before: c, after: updated });
    return updated;
  });
}

/** Changing the launch date moves the external Launch milestone (an authorised change) and re-plans risk. */
export async function changeLaunchDate(actor: Actor, id: string, newDate: string, reason: string) {
  requirePermission(actor, "collection:edit");
  if (!reason?.trim()) throw invalid("A reason is required to change a launch date");
  return prisma.$transaction(async (tx) => {
    const c = await tx.collection.findFirst({ where: { id, organizationId: actor.organizationId }, include: { projects: true } });
    if (!c) throw notFound("Collection");
    const launch = new Date(newDate);
    await tx.collection.update({ where: { id }, data: { targetLaunchDate: launch } });
    for (const p of c.projects) {
      const lt = await tx.task.findFirst({ where: { projectId: p.id, isExternalCommitment: true, title: "Launch" } });
      if (lt) await tx.task.update({ where: { id: lt.id }, data: { forecastStart: launch, forecastEnd: launch } });
    }
    await audit(tx, actor, { action: "collection.launch_moved", resourceType: "collection", resourceId: id, before: { targetLaunchDate: c.targetLaunchDate }, after: { targetLaunchDate: launch }, reason });
  });
}

export async function duplicateCollection(actor: Actor, id: string, newCode: string, seasonId: string) {
  requirePermission(actor, "collection:create");
  return prisma.$transaction(async (tx) => {
    const c = await tx.collection.findFirst({ where: { id, organizationId: actor.organizationId }, include: { styles: true } });
    if (!c) throw notFound("Collection");
    if (await tx.collection.findUnique({ where: { organizationId_code: { organizationId: actor.organizationId, code: newCode.toUpperCase() } } })) throw conflict("Collection code already exists");
    const copy = await tx.collection.create({ data: { organizationId: actor.organizationId, seasonId, code: newCode.toUpperCase(), name: `${c.name} (copy)`, type: c.type, narrative: c.narrative, ownerId: actor.userId, currency: c.currency, budget: c.budget, targetRevenue: c.targetRevenue, targetMarginPct: c.targetMarginPct, channel: c.channel, colorPalette: c.colorPalette, coverImage: c.coverImage, isDemo: actor.isDemoOrg } });
    // continuing styles keep their IDs and SKUs — membership only
    for (const s of c.styles) await tx.collectionStyle.create({ data: { collectionId: copy.id, styleId: s.styleId, plannedUnits: s.plannedUnits } });
    await audit(tx, actor, { action: "collection.duplicated", resourceType: "collection", resourceId: copy.id, after: { from: c.code } });
    return copy;
  });
}

export async function addStyleToCollection(actor: Actor, collectionId: string, styleId: string, plannedUnits: number) {
  requirePermission(actor, "collection:edit");
  if (!Number.isInteger(plannedUnits) || plannedUnits < 0) throw invalid("Planned units must be a whole number ≥ 0");
  return prisma.$transaction((tx) => addStyleToCollectionTx(tx, actor, collectionId, styleId, plannedUnits));
}

async function planSnapshot(tx: Tx, id: string) {
  const c = await tx.collection.findUniqueOrThrow({ where: { id }, include: { styles: { include: { style: { include: { colorways: { include: { skus: { include: { prices: { where: { effectiveTo: null } } } } } } } } } } } });
  return {
    code: c.code, version: c.version, budget: c.budget?.toString() ?? null, targetRevenue: c.targetRevenue?.toString() ?? null, targetMarginPct: c.targetMarginPct?.toString() ?? null,
    targetLaunchDate: c.targetLaunchDate, styles: c.styles.map((s) => ({ styleId: s.styleId, code: s.style.code, plannedUnits: s.plannedUnits, skus: s.style.colorways.reduce((a, cw) => a + cw.skus.length, 0) })),
    plannedUnits: c.styles.reduce((a, s) => a + s.plannedUnits, 0),
  };
}

export async function submitCollectionPlan(actor: Actor, id: string) {
  requirePermission(actor, "collection:submit");
  return prisma.$transaction(async (tx) => {
    const c = await tx.collection.findFirst({ where: { id, organizationId: actor.organizationId }, include: { styles: true } });
    if (!c) throw notFound("Collection");
    if (c.status !== "DRAFT") throw precondition("Only a draft plan can be submitted");
    if (!c.budget || !c.targetLaunchDate) throw precondition("Budget and target launch date are required before approval");
    if (!c.styles.length) throw precondition("Add at least one style to the assortment");
    const snap = await planSnapshot(tx, id);
    return requestApproval(tx, actor, { type: "collection_plan", targetType: "collection", targetId: id, targetVersion: c.version, snapshot: snap, title: `Collection plan ${c.code} v${c.version}`, amount: c.budget.toString(), currency: c.currency, requiredPermission: "collection:approve" });
  });
}

registerVersionReader("collection", async (tx, id) => (await tx.collection.findUnique({ where: { id } }))?.version ?? null);
registerApprovalHandler("collection_plan", async (tx, actor, req, decision) => {
  if (decision !== "approve") return;
  const snap = await planSnapshot(tx, req.targetId);
  await tx.collectionPlanSnapshot.create({ data: { collectionId: req.targetId, version: req.targetVersion, snapshot: JSON.parse(JSON.stringify(snap)), approvedById: actor.userId } });
  await tx.collection.update({ where: { id: req.targetId }, data: { status: "PLAN_APPROVED" } });
  // approval locks the project baseline for comparison
  const projects = await tx.project.findMany({ where: { collectionId: req.targetId } });
  for (const p of projects) {
    await tx.project.update({ where: { id: p.id }, data: { baselineApprovedAt: new Date() } });
    const tasks = await tx.task.findMany({ where: { projectId: p.id } });
    for (const t of tasks) await tx.task.update({ where: { id: t.id }, data: { baselineStart: t.forecastStart, baselineEnd: t.forecastEnd } });
  }
});

export interface ReadinessCheck { key: string; label: string; ok: boolean; detail: string; href?: string }
/** Launch readiness: mandatory checks per style + schedule risk (PRD p.6). */
export async function collectionReadiness(organizationId: string, collectionId: string, today = new Date()) {
  const c = await prisma.collection.findFirst({
    where: { id: collectionId, organizationId },
    include: {
      styles: { include: { style: { include: { techPacks: true, samples: true, costVersions: true, colorways: { include: { skus: { include: { prices: { where: { effectiveTo: null } } } } } } } } } },
      projects: { include: { tasks: true } },
    },
  });
  if (!c) throw notFound("Collection");
  const styleRows = c.styles.map(({ style, plannedUnits }) => {
    const skus = style.colorways.flatMap((cw) => cw.skus);
    const checks = {
      techPack: style.techPacks.some((t) => t.status === "APPROVED"),
      sample: style.samples.some((s) => s.status === "APPROVED"),
      costing: style.costVersions.some((v) => v.isLocked),
      skus: skus.length > 0,
      price: skus.length > 0 && skus.every((s) => s.prices.length > 0),
    };
    const passed = Object.values(checks).filter(Boolean).length;
    return { styleId: style.id, code: style.code, name: style.name, imageUrl: style.imageUrl, plannedUnits, checks, score: passed / 5 };
  });
  const tasks = c.projects.flatMap((p) => p.tasks);
  const launch = tasks.find((t) => t.isExternalCommitment && t.title === "Launch");
  const prelaunch = tasks.filter((t) => !t.isExternalCommitment);
  const latestPre = prelaunch.reduce<Date | null>((m, t) => (!m || t.forecastEnd > m ? t.forecastEnd : m), null);
  const overdue = tasks.filter((t) => t.status !== "done" && t.forecastEnd < today);
  const scheduleRisk = launch && latestPre && latestPre >= launch.forecastStart ? "at_risk" : overdue.length ? "watch" : "on_track";
  const overall = styleRows.length ? styleRows.reduce((a, s) => a + s.score, 0) / styleRows.length : 0;
  return {
    collection: { id: c.id, code: c.code, name: c.name, status: c.status, targetLaunchDate: c.targetLaunchDate },
    overall, styles: styleRows, scheduleRisk, overdueTasks: overdue.map((t) => ({ id: t.id, title: t.title, forecastEnd: t.forecastEnd })),
    slackDays: launch && latestPre ? Math.round((launch.forecastStart.getTime() - latestPre.getTime()) / 86400000) - 1 : null,
  };
}

/** Move a task's forecast and re-propagate dependent forecasts. Baselines are never changed here. */
export async function rescheduleTask(actor: Actor, taskId: string, newEnd: string, reason?: string) {
  requirePermission(actor, "project:edit");
  return prisma.$transaction(async (tx) => {
    const t = await tx.task.findFirst({ where: { id: taskId, organizationId: actor.organizationId } });
    if (!t) throw notFound("Task");
    if (t.isExternalCommitment) throw precondition("External commitments can only be moved through an authorised launch-date change");
    const end = new Date(newEnd);
    const start = new Date(end.getTime() - (t.durationDays - 1) * 86400000);
    await tx.task.update({ where: { id: t.id }, data: { forecastStart: start, forecastEnd: end } });
    const tasks = await tx.task.findMany({ where: { projectId: t.projectId } });
    const deps = await tx.taskDependency.findMany({ where: { predecessor: { projectId: t.projectId } } });
    const r = propagateForecast(tasks.map((x) => ({ ...x, isExternalCommitment: x.isExternalCommitment })), deps);
    for (const id of r.changed) {
      const nt = r.tasks.find((x) => x.id === id)!;
      await tx.task.update({ where: { id }, data: { forecastStart: nt.forecastStart, forecastEnd: nt.forecastEnd } });
    }
    for (const cf of r.conflicts) {
      await tx.alert.upsert({
        where: { organizationId_dedupeKey: { organizationId: actor.organizationId, dedupeKey: `launch-risk:${cf.taskId}` } },
        create: { organizationId: actor.organizationId, ruleKey: "launch_risk", dedupeKey: `launch-risk:${cf.taskId}`, severity: "critical", title: "Launch date at risk", detail: `Dependencies now finish after the committed launch. Earliest feasible start ${cf.requiredStart.toISOString().slice(0, 10)}.`, href: `/projects/${t.projectId}` },
        update: { lastSeenAt: new Date(), status: "open", detail: `Earliest feasible start ${cf.requiredStart.toISOString().slice(0, 10)}.` },
      });
    }
    await audit(tx, actor, { action: "task.rescheduled", resourceType: "task", resourceId: t.id, before: { forecastEnd: t.forecastEnd }, after: { forecastEnd: end, propagated: r.changed.length }, reason });
    return r;
  });
}

export async function completeTask(actor: Actor, taskId: string) {
  requirePermission(actor, "project:edit");
  return prisma.$transaction(async (tx) => {
    const t = await tx.task.findFirst({ where: { id: taskId, organizationId: actor.organizationId } });
    if (!t) throw notFound("Task");
    await tx.task.update({ where: { id: t.id }, data: { status: "done", actualEnd: new Date() } });
    await audit(tx, actor, { action: "task.completed", resourceType: "task", resourceId: t.id });
  });
}
