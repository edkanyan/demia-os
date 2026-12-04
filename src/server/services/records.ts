// Decision journal and document storage (PRD: decision journal; contracts & documents with versions, expiry and confidentiality).
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { prisma } from "../db";
import { type Actor, requirePermission } from "../auth";
import { audit } from "../audit";
import { DomainError } from "../errors";

const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED = ["application/pdf", "image/png", "image/jpeg", "image/webp", "text/plain", "text/csv", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"];
const storageDir = () => path.resolve(process.env.STORAGE_DIR || "./storage");

export const decisionSchema = z.object({
  title: z.string().trim().min(3).max(200), hypothesis: z.string().trim().min(3).max(4000), selectedAction: z.string().trim().min(3).max(4000),
  alternatives: z.string().max(4000).optional().nullable(), baseline: z.string().max(500).optional().nullable(), target: z.string().max(500).optional().nullable(),
  reviewDate: z.string().date().optional().nullable(),
});
export async function createDecision(actor: Actor, input: z.input<typeof decisionSchema>) {
  requirePermission(actor, "decision:create");
  const d = decisionSchema.parse(input);
  return prisma.$transaction(async (tx) => {
    const r = await tx.decision.create({ data: { organizationId: actor.organizationId, ownerId: actor.userId, ...d, reviewDate: d.reviewDate ? new Date(d.reviewDate) : null } });
    await audit(tx, actor, { action: "decision.created", resourceType: "decision", resourceId: r.id, after: r });
    return r;
  });
}
export async function recordOutcome(actor: Actor, id: string, actualOutcome: string, retrospective: string) {
  requirePermission(actor, "decision:edit");
  if (actualOutcome.trim().length < 3) throw new DomainError("VALIDATION", "Describe the actual outcome");
  return prisma.$transaction(async (tx) => {
    const before = await tx.decision.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!before) throw new DomainError("NOT_FOUND", "Decision not found");
    const r = await tx.decision.update({ where: { id }, data: { actualOutcome, retrospective } });
    await audit(tx, actor, { action: "decision.outcome_recorded", resourceType: "decision", resourceId: id, before, after: r });
    return r;
  });
}

/** Which confidentiality levels an actor may read. */
export function readableLevels(actor: Actor) {
  const l = ["internal"];
  if (actor.permissions.has("document_restricted:read")) l.push("restricted");
  if (actor.permissions.has("finance_sensitive:read")) l.push("finance");
  return l;
}

export async function uploadDocument(actor: Actor, i: { documentId?: string | null; name?: string; type?: string; counterparty?: string | null; confidentiality?: string; expiryDate?: string | null; effectiveDate?: string | null; renewalNoticeDays?: number | null; file: File }) {
  requirePermission(actor, "document:create");
  if (process.env.VERCEL && !process.env.STORAGE_DIR) throw new DomainError("PRECONDITION", "File storage is not connected on this deployment yet, so uploads are switched off.");
  if (!i.file || !i.file.size) throw new DomainError("VALIDATION", "Choose a file");
  if (i.file.size > MAX_BYTES) throw new DomainError("VALIDATION", "File is larger than 20 MB");
  if (!ALLOWED.includes(i.file.type)) throw new DomainError("VALIDATION", `File type ${i.file.type || "unknown"} is not allowed`);
  const conf = i.confidentiality ?? "internal";
  if (!["internal", "restricted", "finance"].includes(conf) || !readableLevels(actor).includes(conf)) throw new DomainError("FORBIDDEN", "You cannot file documents at that confidentiality level");
  const buf = Buffer.from(await i.file.arrayBuffer());
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const key = `${actor.organizationId}/${randomUUID()}`;
  await mkdir(path.join(storageDir(), actor.organizationId), { recursive: true });
  await writeFile(path.join(storageDir(), key), buf, { flag: "wx" });
  return prisma.$transaction(async (tx) => {
    let doc = i.documentId ? await tx.document.findFirst({ where: { id: i.documentId, organizationId: actor.organizationId, confidentiality: { in: readableLevels(actor) } }, include: { versions: true } }) : null;
    if (i.documentId && !doc) throw new DomainError("NOT_FOUND", "Document not found");
    if (!doc) {
      const name = z.string().trim().min(2).max(200).parse(i.name);
      const created = await tx.document.create({ data: { organizationId: actor.organizationId, name, type: i.type || "other", counterparty: i.counterparty || null, confidentiality: conf, ownerId: actor.userId, effectiveDate: i.effectiveDate ? new Date(i.effectiveDate) : null, expiryDate: i.expiryDate ? new Date(i.expiryDate) : null, renewalNoticeDays: i.renewalNoticeDays ?? null } });
      doc = { ...created, versions: [] };
    }
    const version = (doc.versions.reduce((m, v) => Math.max(m, v.version), 0) || 0) + 1;
    const v = await tx.documentVersion.create({ data: { documentId: doc.id, version, storageKey: key, fileName: i.file.name.slice(0, 200), mimeType: i.file.type, sizeBytes: buf.length, sha256, uploadedById: actor.userId } });
    await audit(tx, actor, { action: "document.version_uploaded", resourceType: "document", resourceId: doc.id, after: { version, sha256, fileName: v.fileName } });
    return { document: doc, version: v };
  });
}

export async function readDocumentVersion(actor: Actor, versionId: string) {
  requirePermission(actor, "document:read");
  const v = await prisma.documentVersion.findFirst({ where: { id: versionId, document: { organizationId: actor.organizationId, confidentiality: { in: readableLevels(actor) } } } });
  if (!v) throw new DomainError("NOT_FOUND", "File not found");
  const p = path.join(storageDir(), v.storageKey);
  if (!p.startsWith(storageDir() + path.sep)) throw new DomainError("FORBIDDEN", "Invalid path");
  return { meta: v, body: await readFile(p) };
}
