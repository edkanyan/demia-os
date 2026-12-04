import Link from "next/link";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Badge, Card, Empty, PageHeader, Progress, Restricted } from "@/components/ui";
import { weightedProgress } from "@/domain/schedule";
import { date } from "@/lib/format";

export const metadata = { title: "Projects" };
export default async function Projects() {
  const actor = await requireActor();
  if (!actor.permissions.has("project:read")) return <Restricted what="Projects" />;
  const projects = await prisma.project.findMany({ where: { organizationId: actor.organizationId }, orderBy: { createdAt: "desc" }, include: { tasks: true, collection: true } });
  const now = new Date();
  return (
    <>
      <PageHeader eyebrow="Operations" title="Projects" subtitle="Milestone plans with baseline vs forecast. Moving a task re-forecasts its dependents; baselines change only through re-approval." />
      {projects.length === 0 ? <Empty title="No projects" /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => {
            const overdue = p.tasks.filter((t) => t.status !== "done" && t.forecastEnd < now).length;
            const next = p.tasks.filter((t) => t.status !== "done").sort((a, b) => +a.forecastEnd - +b.forecastEnd)[0];
            return (
              <Link key={p.id} href={`/projects/${p.id}`}><Card className="h-full transition hover:shadow-[var(--shadow-pop)]">
                <div className="flex items-start justify-between gap-2"><div><div className="text-[16px] font-semibold">{p.name}</div><div className="text-[12px] text-mute">{p.code}{p.collection ? ` · ${p.collection.name}` : ""}</div></div>{overdue ? <Badge tone="bad">{overdue} overdue</Badge> : <Badge tone="ok">On plan</Badge>}</div>
                <div className="my-4"><Progress value={weightedProgress(p.tasks)} label="Weighted progress" /></div>
                <div className="text-[12.5px] text-mute">{next ? <>Next: <span className="text-ink">{next.title}</span> · {date(next.forecastEnd)}</> : "All tasks complete"}</div>
              </Card></Link>
            );
          })}
        </div>
      )}
    </>
  );
}
