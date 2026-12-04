// Rule evaluation (PRD p.36): source metric, threshold, scope, severity, dedupe key. Idempotent per condition.
import { prisma } from "../db";

async function upsert(organizationId: string, ruleKey: string, dedupeKey: string, severity: string, title: string, detail: string, href: string) {
  await prisma.alert.upsert({
    where: { organizationId_dedupeKey: { organizationId, dedupeKey } },
    create: { organizationId, ruleKey, dedupeKey, severity, title, detail, href },
    update: { lastSeenAt: new Date(), title, detail },
  });
}

export async function evaluateAlerts(organizationId: string) {
  const now = new Date();
  const overdue = await prisma.task.findMany({ where: { organizationId, isMilestone: true, status: { not: "done" }, forecastEnd: { lt: now } }, include: { project: true } });
  for (const t of overdue) await upsert(organizationId, "overdue_milestone", `overdue:${t.id}`, "warning", `Overdue milestone: ${t.title}`, `${t.project.name} — due ${t.forecastEnd.toISOString().slice(0, 10)}`, `/projects/${t.projectId}`);
  const due = await prisma.paymentSchedule.findMany({ where: { paidAt: null, dueDate: { lte: new Date(now.getTime() + 7 * 86400000) }, amount: { gt: 0 }, purchaseOrder: { organizationId, status: { notIn: ["DRAFT", "SUBMITTED", "CANCELLED"] } } }, include: { purchaseOrder: true } });
  for (const p of due) await upsert(organizationId, "po_payment_due", `payment:${p.id}`, "warning", `${p.purchaseOrder.number} ${p.label} payment due`, `${p.amount} ${p.currency} due ${p.dueDate.toISOString().slice(0, 10)}`, `/purchasing/${p.purchaseOrderId}`);
  const docs = await prisma.document.findMany({ where: { organizationId, expiryDate: { not: null } } });
  for (const d of docs) {
    const daysLeft = Math.round((d.expiryDate!.getTime() - now.getTime()) / 86400000);
    if (daysLeft <= (d.renewalNoticeDays ?? 30)) await upsert(organizationId, "contract_renewal", `doc:${d.id}`, daysLeft < 0 ? "critical" : "warning", daysLeft < 0 ? `${d.name} has expired` : `${d.name} expires in ${daysLeft} days`, "Expired documents are flagged, never renewed automatically.", "/documents");
  }
  const open = await prisma.alert.findMany({ where: { organizationId, status: "open", ruleKey: { in: ["overdue_milestone", "po_payment_due"] } } });
  const live = new Set([...overdue.map((t) => `overdue:${t.id}`), ...due.map((p) => `payment:${p.id}`)]);
  for (const a of open) if (!live.has(a.dedupeKey)) await prisma.alert.update({ where: { id: a.id }, data: { status: "resolved", resolvedAt: now } });
}
