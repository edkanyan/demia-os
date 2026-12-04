// Approval center (PRD pp.5, 32). One queue for design, sample, tech pack, collection plan, PO, budget,
// discount, contract and inventory adjustment requests. Snapshot + version guard; material edits invalidate.
import { prisma, type Tx } from "../db";
import { audit } from "../audit";
import { type Actor, requirePermission } from "../auth";
import { forbidden, notFound, precondition } from "../errors";
import type { PermissionKey } from "../rbac";
import { D } from "@/lib/money";

export type ApprovalType = "collection_plan" | "tech_pack" | "sample" | "purchase_order" | "inventory_adjustment" | "budget" | "cost_version";

/** High-risk commitments cannot be self-approved by default (PRD p.32). */
const NO_SELF_APPROVAL: ApprovalType[] = ["purchase_order", "inventory_adjustment", "budget"];

export async function requestApproval(
  tx: Tx,
  actor: Actor,
  r: { type: ApprovalType; targetType: string; targetId: string; targetVersion: number; snapshot: unknown; title: string; amount?: string | null; currency?: string | null; requiredPermission: PermissionKey; dueDate?: Date },
) {
  // one pending request per target
  const existing = await tx.approvalRequest.findFirst({ where: { organizationId: actor.organizationId, targetType: r.targetType, targetId: r.targetId, status: "PENDING" } });
  if (existing) throw precondition("An approval request is already pending for this record");
  const req = await tx.approvalRequest.create({
    data: {
      organizationId: actor.organizationId,
      type: r.type,
      targetType: r.targetType,
      targetId: r.targetId,
      targetVersion: r.targetVersion,
      snapshot: JSON.parse(JSON.stringify(r.snapshot)),
      title: r.title,
      amount: r.amount ?? undefined,
      currency: r.currency ?? undefined,
      requiredPermission: r.requiredPermission,
      requestedById: actor.userId,
      dueDate: r.dueDate,
      events: { create: { actorId: actor.userId, action: "submitted" } },
    },
  });
  // notify everyone who can approve
  const [resource, action] = r.requiredPermission.split(":");
  const approvers = await tx.membership.findMany({
    where: { organizationId: actor.organizationId, isActive: true, roleAssignments: { some: { role: { permissions: { some: { permission: { resource, action } } } } } } },
    select: { userId: true },
  });
  for (const a of approvers)
    if (a.userId !== actor.userId)
      await tx.notification.create({ data: { organizationId: actor.organizationId, userId: a.userId, kind: "approval_requested", title: `Approval needed: ${r.title}`, href: `/approvals?focus=${req.id}` } });
  await audit(tx, actor, { action: "approval.requested", resourceType: r.targetType, resourceId: r.targetId, after: { requestId: req.id, type: r.type } });
  return req;
}

/** Mark pending approvals for a target invalid after a material edit. */
export async function invalidateApprovals(tx: Tx, actor: Actor, targetType: string, targetId: string, reason: string) {
  const pending = await tx.approvalRequest.findMany({ where: { organizationId: actor.organizationId, targetType, targetId, status: "PENDING" } });
  for (const p of pending) {
    await tx.approvalRequest.update({ where: { id: p.id }, data: { status: "INVALIDATED", decisionReason: reason } });
    await tx.approvalEvent.create({ data: { requestId: p.id, actorId: actor.userId, action: "invalidated", reason } });
  }
  return pending.length;
}

type Handler = (tx: Tx, actor: Actor, req: { targetId: string; targetVersion: number; snapshot: unknown }, decision: "approve" | "reject" | "revise", reason?: string) => Promise<void>;
const handlers: Partial<Record<ApprovalType, Handler>> = {};
export function registerApprovalHandler(type: ApprovalType, h: Handler) {
  handlers[type] = h;
}
/** Current version of the target, used to detect stale approvals. */
const versionReaders: Partial<Record<string, (tx: Tx, id: string) => Promise<number | null>>> = {};
export function registerVersionReader(targetType: string, fn: (tx: Tx, id: string) => Promise<number | null>) {
  versionReaders[targetType] = fn;
}

export async function decideApproval(actor: Actor, requestId: string, decision: "approve" | "reject" | "revise", reason?: string) {
  await ensureHandlersLoaded();
  return prisma.$transaction(async (tx) => {
    const req = await tx.approvalRequest.findFirst({ where: { id: requestId, organizationId: actor.organizationId } });
    if (!req) throw notFound("Approval request");
    if (req.status !== "PENDING") throw precondition(`Request is already ${req.status.toLowerCase()}`);
    requirePermission(actor, req.requiredPermission as PermissionKey);
    if (decision === "approve" && req.requestedById === actor.userId && NO_SELF_APPROVAL.includes(req.type as ApprovalType))
      throw forbidden("Self-approval is not allowed for high-risk commitments");
    if ((decision === "reject" || decision === "revise") && !reason?.trim()) throw precondition("A reason is required to reject or request revision");
    const reader = versionReaders[req.targetType];
    if (reader) {
      const current = await reader(tx, req.targetId);
      if (current === null) throw notFound(req.targetType);
      if (current !== req.targetVersion) {
        await tx.approvalRequest.update({ where: { id: req.id }, data: { status: "INVALIDATED", decisionReason: "Target changed after submission" } });
        await tx.approvalEvent.create({ data: { requestId: req.id, actorId: actor.userId, action: "invalidated", reason: "Target changed after submission" } });
        throw precondition("The record changed after this request was submitted. It must be resubmitted.");
      }
    }
    const h = handlers[req.type as ApprovalType];
    if (h) await h(tx, actor, req, decision, reason);
    const status = decision === "approve" ? "APPROVED" : decision === "reject" ? "REJECTED" : "REVISION_REQUESTED";
    await tx.approvalRequest.update({ where: { id: req.id }, data: { status, decidedById: actor.userId, decidedAt: new Date(), decisionReason: reason } });
    await tx.approvalEvent.create({ data: { requestId: req.id, actorId: actor.userId, action: decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "revision_requested", reason } });
    await tx.notification.create({ data: { organizationId: actor.organizationId, userId: req.requestedById, kind: `approval_${status.toLowerCase()}`, title: `${req.title}: ${status.replace("_", " ").toLowerCase()}`, body: reason, href: `/approvals?focus=${req.id}` } });
    await audit(tx, actor, { action: `approval.${status.toLowerCase()}`, resourceType: req.targetType, resourceId: req.targetId, after: { requestId: req.id, amount: req.amount ? D(req.amount).toString() : null }, reason });
    return { id: req.id, status };
  });
}

let loaded = false;
export async function ensureHandlersLoaded() {
  if (loaded) return;
  await Promise.all([import("./product"), import("./collections"), import("./procurement"), import("./inventory")]);
  loaded = true;
}
