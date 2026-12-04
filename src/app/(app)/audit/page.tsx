import { withBase } from "@/lib/base";
import type { Prisma } from "@prisma/client";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Card, PageHeader, Table, inputCls } from "@/components/ui";
import { dateTime, humanize } from "@/lib/format";

export const metadata = { title: "Audit log" };
export default async function Audit({ searchParams }: { searchParams: Promise<{ type?: string; user?: string; page?: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("audit:read")) return <PageHeader eyebrow="Company" title="Restricted" subtitle="The audit log is visible to administrators, the CEO and finance." />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.AuditEventWhereInput = { organizationId: actor.organizationId, ...(sp.type ? { resourceType: sp.type } : {}), ...(sp.user ? { actorUserId: sp.user } : {}) };
  const [events, total, types, users] = await Promise.all([
    prisma.auditEvent.findMany({ where, orderBy: { createdAt: "desc" }, take: 50, skip: (page - 1) * 50 }),
    prisma.auditEvent.count({ where }),
    prisma.auditEvent.findMany({ where: { organizationId: actor.organizationId }, distinct: ["resourceType"], select: { resourceType: true } }),
    prisma.user.findMany({ where: { memberships: { some: { organizationId: actor.organizationId } } }, select: { id: true, name: true } }),
  ]);
  const name = new Map(users.map((u) => [u.id, u.name]));
  const q = (p: number) => `/audit?${new URLSearchParams({ ...(sp.type ? { type: sp.type } : {}), ...(sp.user ? { user: sp.user } : {}), page: String(p) })}`;
  return (
    <>
      <PageHeader eyebrow="Company" title="Audit log" subtitle="Append-only. The database rejects updates and deletes on this table. Each entry stores who, what, before/after and the reason." />
      <Card>
        <form className="mb-4 flex flex-wrap gap-2">
          <select name="type" defaultValue={sp.type ?? ""} className={inputCls + " w-52"}><option value="">All records</option>{types.map((t) => <option key={t.resourceType} value={t.resourceType}>{humanize(t.resourceType)}</option>)}</select>
          <select name="user" defaultValue={sp.user ?? ""} className={inputCls + " w-52"}><option value="">All people</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
          <button className="h-10 rounded-xl bg-stone px-4 text-[13px] font-medium">Filter</button>
        </form>
        <Table head={["When", "Who", "Action", "Record", "Reason", "Change"]}>
          {events.map((e) => (
            <tr key={e.id} className="align-top"><td className="whitespace-nowrap">{dateTime(e.createdAt)}</td><td>{e.actorUserId ? name.get(e.actorUserId) ?? "—" : "System"}</td><td className="font-mono text-[12px]">{e.action}</td><td>{humanize(e.resourceType)}</td><td className="text-[12.5px]">{e.reason ?? "—"}</td>
              <td>{(e.before || e.after) ? <details><summary className="cursor-pointer text-[12px] text-mute">View</summary><pre className="mt-1 max-h-48 max-w-md overflow-auto rounded-lg bg-stone p-2 text-[11px]">{JSON.stringify({ before: e.before, after: e.after }, null, 1)}</pre></details> : "—"}</td></tr>
          ))}
        </Table>
        <div className="mt-4 flex items-center justify-between text-[13px] text-mute"><span>{total.toLocaleString()} events</span><span className="space-x-3">{page > 1 && <a href={withBase(q(page - 1))} className="underline">Newer</a>}{page * 50 < total && <a href={withBase(q(page + 1))} className="underline">Older</a>}</span></div>
      </Card>
    </>
  );
}
