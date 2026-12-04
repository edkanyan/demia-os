import Link from "next/link";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { resolveAlertAction } from "@/app/actions";
import { dateTime, humanize } from "@/lib/format";
import { evaluateAlerts } from "@/server/services/alerts";

export const metadata = { title: "Alerts" };
export default async function Alerts() {
  const actor = await requireActor();
  await evaluateAlerts(actor.organizationId);
  const alerts = await prisma.alert.findMany({ where: { organizationId: actor.organizationId }, orderBy: [{ status: "asc" }, { lastSeenAt: "desc" }], take: 100 });
  return (
    <>
      <PageHeader eyebrow="Executive" title="Alerts" subtitle="Rule-based alerts. The same unresolved condition keeps one active alert and updates its last-seen time instead of creating a new one." />
      {alerts.length === 0 ? <Empty title="No alerts" /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {alerts.map((a) => (
            <Card key={a.id} className={a.status !== "open" ? "opacity-60" : ""}>
              <div className="flex items-center gap-2"><Badge tone={a.severity === "critical" ? "bad" : a.severity === "warning" ? "warn" : "info"}>{humanize(a.severity)}</Badge><span className="eyebrow">{humanize(a.ruleKey)}</span>{a.status !== "open" && <Badge>{humanize(a.status)}</Badge>}</div>
              <h3 className="mt-2 text-[16px] font-semibold">{a.title}</h3>
              {a.detail && <p className="mt-1 text-[13px] text-mute">{a.detail}</p>}
              <p className="mt-2 text-[12px] text-faint">First seen {dateTime(a.firstSeenAt)} · last seen {dateTime(a.lastSeenAt)}</p>
              <div className="mt-4 flex items-center gap-2">
                {a.href && <Link href={a.href} className="inline-flex h-9 items-center rounded-full bg-stone px-4 text-[13px] font-medium">Open source</Link>}
                {a.status === "open" && <ActionForm action={resolveAlertAction}><input type="hidden" name="id" value={a.id} /><Submit variant="ghost">Mark resolved</Submit></ActionForm>}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
