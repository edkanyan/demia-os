// Documents (versioning, checksum, confidentiality) and decision journal.
import { describe, expect, it, beforeAll } from "vitest";
import { createHash } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/server/db";
import { freshOrg } from "./helpers";
import { createDecision, readDocumentVersion, recordOutcome, uploadDocument } from "@/server/services/records";

beforeAll(async () => { process.env.STORAGE_DIR = await mkdtemp(path.join(tmpdir(), "demia-docs-")); });
const pdf = (text: string) => new File([`%PDF-1.4 ${text}`], "contract.pdf", { type: "application/pdf" });

describe("documents", () => {
  it("versions a file with sha256 and enforces confidentiality", async () => {
    const t = await freshOrg();
    const finance = await t.actor("finance");
    const designer = await t.actor("designer");
    const a = await uploadDocument(finance, { name: "Atelier agreement", type: "contract", confidentiality: "finance", file: pdf("v1") });
    const b = await uploadDocument(finance, { documentId: a.document.id, file: pdf("v2") });
    expect(b.version.version).toBe(2);
    expect(b.version.sha256).toBe(createHash("sha256").update("%PDF-1.4 v2").digest("hex"));
    expect((await readDocumentVersion(finance, a.version.id)).body.toString()).toBe("%PDF-1.4 v1");
    // A role without finance-sensitive access can neither read nor see it
    await expect(readDocumentVersion(designer, a.version.id)).rejects.toThrow();
    // Disallowed type rejected, nothing written
    await expect(uploadDocument(finance, { name: "Script", file: new File(["x"], "x.exe", { type: "application/x-msdownload" }) })).rejects.toThrow(/not allowed/);
    expect(await prisma.documentVersion.count({ where: { document: { organizationId: t.org.id } } })).toBe(2);
    expect(await prisma.auditEvent.count({ where: { organizationId: t.org.id, action: "document.version_uploaded" } })).toBe(2);
  });
});

describe("decision journal", () => {
  it("records a decision and its outcome with audit", async () => {
    const t = await freshOrg();
    const ceo = await t.actor("ceo");
    const d = await createDecision(ceo, { title: "Hold SS27 reorder", hypothesis: "Sell-through below 40% by week 6", selectedAction: "Delay reorder by 3 weeks", reviewDate: "2027-04-01" });
    const r = await recordOutcome(ceo, d.id, "Sell-through reached 46%; reorder placed week 9", "Week-6 trigger was too early");
    expect(r.actualOutcome).toContain("46%");
    expect(await prisma.auditEvent.count({ where: { organizationId: t.org.id, resourceType: "decision" } })).toBe(2);
  });
});
