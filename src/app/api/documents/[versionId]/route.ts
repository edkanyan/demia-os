import { getActor } from "@/server/session";
import { readDocumentVersion } from "@/server/services/records";
import { DomainError } from "@/server/errors";
import { prisma } from "@/server/db";

// Authenticated, permission-checked download. Files are never served from /public.
export async function GET(_: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const actor = await getActor();
  if (!actor) return new Response("Unauthorized", { status: 401 });
  try {
    const { meta, body } = await readDocumentVersion(actor, (await params).versionId);
    await prisma.auditEvent.create({ data: { organizationId: actor.organizationId, actorUserId: actor.userId, action: "document.downloaded", resourceType: "document_version", resourceId: meta.id } });
    return new Response(new Uint8Array(body), { headers: { "Content-Type": meta.mimeType, "Content-Disposition": `attachment; filename="${encodeURIComponent(meta.fileName)}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof DomainError) return new Response(e.message, { status: e.code === "FORBIDDEN" ? 403 : 404 });
    throw e;
  }
}
