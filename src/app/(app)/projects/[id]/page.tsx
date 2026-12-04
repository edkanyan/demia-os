import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Card, PageHeader, Progress, Restricted } from "@/components/ui";
import { TaskRow } from "@/components/task-row";
import { weightedProgress } from "@/domain/schedule";
import { date } from "@/lib/format";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("project:read")) return <Restricted what="Projects" />;
  const { id } = await params;
  const p = await prisma.project.findFirst({ where: { id, organizationId: actor.organizationId }, include: { collection: true, tasks: { orderBy: { forecastStart: "asc" }, include: { predecessors: true } } } });
  if (!p) notFound();
  const all = p.tasks.flatMap((t) => [t.baselineStart, t.baselineEnd, t.forecastStart, t.forecastEnd].filter(Boolean) as Date[]);
  const min = Math.min(...all.map(Number)), max = Math.max(...all.map(Number)) + 86400000;
  const x = (d: Date) => ((+d - min) / (max - min)) * 100;
  const today = x(new Date());
  return (
    <>
      <PageHeader eyebrow={<><Link href="/projects" className="hover:text-ink">Projects</Link> · {p.code}</>} title={p.name} subtitle={p.collection ? <>Collection: <Link className="underline" href={`/collections/${p.collection.id}`}>{p.collection.name}</Link>{p.baselineApprovedAt ? ` · baseline approved ${date(p.baselineApprovedAt)}` : ""}</> : undefined} />
      <Card title="Timeline" action={<span className="text-[12px] text-mute">Grey = baseline · black = forecast · red line = today</span>}>
        <div className="mb-3 w-72"><Progress value={weightedProgress(p.tasks)} label="Weighted progress" /></div>
        <div className="relative space-y-2">
          {today >= 0 && today <= 100 && <div className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-bad" style={{ left: `calc(220px + (100% - 220px) * ${today / 100})` }} aria-hidden />}
          {p.tasks.map((t) => (
            <div key={t.id} className="flex items-center gap-3 text-[12.5px]">
              <div className="w-[208px] shrink-0 truncate" title={t.title}>{t.isMilestone ? "◆ " : ""}{t.title}</div>
              <div className="relative h-5 flex-1 rounded bg-stone/60">
                {t.baselineStart && t.baselineEnd && <div className="absolute top-0 h-2 rounded-sm bg-[#d2d2d7]" style={{ left: `${x(t.baselineStart)}%`, width: `${Math.max(0.6, x(t.baselineEnd) - x(t.baselineStart))}%` }} title={`Baseline ${date(t.baselineStart)} – ${date(t.baselineEnd)}`} />}
                <div className={`absolute bottom-0 h-2.5 rounded-sm ${t.status === "done" ? "bg-ok" : t.forecastEnd < new Date() ? "bg-bad" : "bg-ink"}`} style={{ left: `${x(t.forecastStart)}%`, width: `${Math.max(0.6, x(t.forecastEnd) - x(t.forecastStart))}%` }} title={`Forecast ${date(t.forecastStart)} – ${date(t.forecastEnd)}`} />
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between pl-[220px] text-[11px] text-mute"><span>{date(new Date(min))}</span><span>{date(new Date(max))}</span></div>
      </Card>
      <Card title="Tasks" className="mt-6">
        <ul className="divide-y divide-line">{p.tasks.map((t) => <TaskRow key={t.id} t={t} canEdit={actor.permissions.has("project:edit")} />)}</ul>
      </Card>
    </>
  );
}
