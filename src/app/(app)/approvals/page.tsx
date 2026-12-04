import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Badge, Card, Empty, PageHeader, Segmented, inputCls, Restricted } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { decideAction } from "@/app/actions";
import { money, dateTime, humanize } from "@/lib/format";
import type { PermissionKey } from "@/server/rbac";

export const metadata = { title: "Approvals" };
const tone = (s: string) => (s === "APPROVED" ? "ok" : s === "REJECTED" ? "bad" : s === "PENDING" ? "warn" : "neutral") as "ok";
const HIGH_RISK = ["purchase_order", "inventory_adjustment", "budget"];

export default async function Approvals({ searchParams }: { searchParams: Promise<{ view?: string; focus?: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("approval:read")) return <Restricted what="Approvals" />;
  const sp = await searchParams;
  const view = sp.view === "history" ? "history" : "pending";
  const reqs = await prisma.approvalRequest.findMany({ where: { organizationId: actor.organizationId, status: view === "pending" ? "PENDING" : { not: "PENDING" } }, orderBy: { createdAt: view === "pending" ? "asc" : "desc" }, take: 100, include: { events: { orderBy: { createdAt: "asc" } } } });
  const users = new Map((await prisma.user.findMany({ where: { memberships: { some: { organizationId: actor.organizationId } } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return (
    <>
      <PageHeader eyebrow="Executive" title="Approval center" subtitle="Collection plans, tech packs, purchase orders and stock adjustments in one queue. Each request carries an immutable snapshot; if the record changes after submission the request is invalidated and must be resubmitted." actions={<Segmented active={view === "pending" ? "Pending" : "History"} items={[{ href: "/approvals", label: "Pending" }, { href: "/approvals?view=history", label: "History" }]} />} />
      {reqs.length === 0 && <Empty title={view === "pending" ? "Nothing waiting for approval" : "No decisions yet"} />}
      <div className="space-y-4">
        {reqs.map((r) => {
          const canDecide = actor.permissions.has(r.requiredPermission as PermissionKey);
          const self = r.requestedById === actor.userId && HIGH_RISK.includes(r.type);
          return (
            <Card key={r.id} className={sp.focus === r.id ? "ring-2 ring-ink" : ""}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><Badge tone={tone(r.status)}>{humanize(r.status)}</Badge><span className="eyebrow">{humanize(r.type)}</span></div>
                  <h3 className="mt-2 text-[18px] font-semibold tracking-[-0.01em]">{r.title}</h3>
                  <p className="mt-1 text-[13px] text-mute">Requested by {users.get(r.requestedById) ?? "—"} · {dateTime(r.createdAt)} · policy: requires <code className="text-[12px]">{r.requiredPermission}</code>{HIGH_RISK.includes(r.type) ? " · no self-approval" : ""}</p>
                </div>
                {r.amount && <div className="text-right"><div className="text-[24px] font-semibold tracking-[-0.02em] tabular">{money(r.amount, r.currency ?? actor.baseCurrency)}</div><div className="text-[12px] text-mute">Decision impact</div></div>}
              </div>
              <details className="mt-4 rounded-xl bg-stone px-4 py-3">
                <summary className="text-[12.5px] font-medium text-ink">Submitted snapshot (v{r.targetVersion})</summary>
                <pre className="mt-2 max-h-64 overflow-auto text-[11.5px] leading-relaxed text-ink-2">{JSON.stringify(r.snapshot, null, 2)}</pre>
              </details>
              {r.events.length > 0 && (
                <ol className="mt-4 space-y-1 text-[12.5px] text-mute">
                  {r.events.map((e) => <li key={e.id}>● {humanize(e.action)} by {users.get(e.actorId) ?? "—"} · {dateTime(e.createdAt)}{e.reason ? ` — “${e.reason}”` : ""}</li>)}
                </ol>
              )}
              {r.status === "PENDING" && (canDecide && !self ? (
                <ActionForm action={decideAction} className="mt-5 border-t border-line pt-5">
                  <input type="hidden" name="id" value={r.id} />
                  <label className="block"><span className="mb-1.5 block text-[12.5px] font-medium">Reason (required to reject or request revision)</span><input name="reason" className={inputCls} placeholder="e.g. Within season budget" /></label>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button name="decision" value="approve" className="inline-flex h-9 items-center rounded-full bg-ink px-4 text-[13px] font-medium text-paper hover:bg-ink-2">Approve</button>
                    <button name="decision" value="revise" className="inline-flex h-9 items-center rounded-full bg-stone px-4 text-[13px] font-medium hover:bg-[#ebebeb]">Request revision</button>
                    <button name="decision" value="reject" className="inline-flex h-9 items-center rounded-full bg-bad-bg px-4 text-[13px] font-medium text-bad">Reject</button>
                  </div>
                </ActionForm>
              ) : (
                <p className="mt-5 border-t border-line pt-4 text-[12.5px] text-mute">{self ? "You submitted this high-risk request, so another approver must decide it." : `Waiting for someone with ${r.requiredPermission}. You can view but not decide.`}</p>
              ))}
            </Card>
          );
        })}
      </div>
    </>
  );
}
