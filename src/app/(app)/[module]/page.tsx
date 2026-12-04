import { notFound } from "next/navigation";
import { requireActor } from "@/server/session";
import { NAV } from "@/lib/nav";
import { Badge, Card, PageHeader } from "@/components/ui";

const SCOPE: Record<string, { phase: string; scope: string[] }> = {
  intelligence: { phase: "Phase 5", scope: ["AI briefings grounded in DEMIA OS records with source links", "Anomaly detection on sales, margin and cash", "Scenario planning (price, markdown, buy depth)"] },
  merchandising: { phase: "Phase 4", scope: ["Open-to-buy by category and month", "Size-curve and depth planning from sell-through", "Markdown and replenishment recommendations"] },
  marketing: { phase: "Phase 4", scope: ["Campaign calendar linked to collections and launches", "Spend, ROAS and MER from ad connectors", "Content and asset approvals"] },
  customers: { phase: "Phase 4", scope: ["Customer profiles with consent tracking", "Segments, lifetime value and repeat rate", "Clienteling for the Yerevan atelier"] },
  influencers: { phase: "Phase 4", scope: ["Creator roster, contracts and gifting", "Gift stock issued through the inventory ledger", "Attributed sales and cost per outcome"] },
  team: { phase: "Phase 4", scope: ["Org chart, roles and responsibilities", "Workload across projects", "Onboarding checklists"] },
};
export default async function Planned({ params }: { params: Promise<{ module: string }> }) {
  await requireActor();
  const { module } = await params;
  const item = NAV.flatMap((g) => g.items).find((i) => i.href === `/${module}` && i.planned);
  const s = SCOPE[module];
  if (!item || !s) notFound();
  return (
    <>
      <PageHeader eyebrow={<Badge tone="info" dot={false}>Planned · {s.phase}</Badge>} title={item.label} subtitle="This module is not built yet. Nothing on this page is simulated; it will appear here when its phase is delivered." />
      <Card title="Planned scope"><ul className="list-disc space-y-2 pl-5 text-[14px]">{s.scope.map((x) => <li key={x}>{x}</li>)}</ul></Card>
    </>
  );
}
