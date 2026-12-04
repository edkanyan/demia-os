import { withBase } from "@/lib/base";
import Link from "next/link";
import Image from "next/image";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { collectionReadiness } from "@/server/services/collections";
import { Badge, ButtonLink, DemoBadge, Empty, PageHeader, Progress, Restricted } from "@/components/ui";
import { money, date, humanize } from "@/lib/format";

export const metadata = { title: "Collections" };
export default async function Collections() {
  const actor = await requireActor();
  if (!actor.permissions.has("collection:read")) return <Restricted what="Collections" />;
  const seasons = await prisma.season.findMany({ where: { organizationId: actor.organizationId }, orderBy: { startDate: "desc" }, include: { collections: { orderBy: { targetLaunchDate: "asc" } } } });
  const all = seasons.flatMap((s) => s.collections);
  const ready = new Map((await Promise.all(all.map((c) => collectionReadiness(actor.organizationId, c.id)))).map((r) => [r.collection.id, r]));
  return (
    <>
      <PageHeader eyebrow="Creative & product" title="Collections" subtitle="Each collection links its styles, milestone plan, budget and approvals. Readiness is computed from tech packs, samples, costing, SKUs and prices — never typed in." actions={actor.permissions.has("collection:create") && <ButtonLink variant="primary" href="/collections/new">New collection</ButtonLink>} />
      {all.length === 0 && <Empty title="No collections yet">Create a season and your first collection to start planning.</Empty>}
      {seasons.map((s) => (
        <section key={s.id} className="mb-10">
          <div className="mb-4 flex items-baseline gap-3"><h2 className="text-[20px] font-semibold tracking-[-0.02em]">{s.label}</h2><span className="text-[13px] text-mute">{s.code} · {date(s.startDate)} – {date(s.endDate)} · {humanize(s.status)}</span>{s.isDemo && <DemoBadge />}</div>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {s.collections.map((c) => {
              const r = ready.get(c.id)!;
              return (
                <Link key={c.id} href={`/collections/${c.id}`} className="group overflow-hidden rounded-[var(--radius-card)] bg-paper shadow-[var(--shadow-card)] ring-1 ring-black/[0.04] transition hover:shadow-[var(--shadow-pop)]">
                  <div className="relative aspect-[16/10] bg-stone">
                    {(c.coverImage || r.styles[0]?.imageUrl) && <Image src={withBase((c.coverImage || r.styles[0]?.imageUrl)!)} alt="" fill sizes="420px" className="object-cover object-top transition duration-700 group-hover:scale-[1.03]" />}
                    <div className="absolute top-3 left-3 flex gap-2"><Badge tone="ink" dot={false}>{humanize(c.status)}</Badge><Badge tone={r.scheduleRisk === "at_risk" ? "bad" : r.scheduleRisk === "watch" ? "warn" : "ok"}>{r.scheduleRisk === "at_risk" ? "Launch at risk" : r.scheduleRisk === "watch" ? "Watch" : "On track"}</Badge></div>
                  </div>
                  <div className="p-5">
                    <div className="flex items-baseline justify-between gap-2"><h3 className="text-[17px] font-semibold tracking-[-0.01em]">{c.name}</h3><span className="text-[12px] text-mute">{c.code}</span></div>
                    <p className="mb-4 text-[12.5px] text-mute">{humanize(c.type)} · {r.styles.length} styles · launch {date(c.targetLaunchDate)}{c.budget ? ` · budget ${money(c.budget, c.currency, { compact: true })}` : ""}</p>
                    <Progress value={r.overall} label="Readiness" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}
