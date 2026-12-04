import type { Tx } from "./db";
import type { Actor } from "./auth";

export async function audit(
  tx: Tx,
  actor: Actor,
  e: { action: string; resourceType: string; resourceId?: string; before?: unknown; after?: unknown; reason?: string },
) {
  await tx.auditEvent.create({
    data: {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: e.action,
      resourceType: e.resourceType,
      resourceId: e.resourceId,
      before: e.before === undefined ? undefined : JSON.parse(JSON.stringify(e.before)),
      after: e.after === undefined ? undefined : JSON.parse(JSON.stringify(e.after)),
      reason: e.reason,
      correlationId: actor.correlationId,
    },
  });
}
