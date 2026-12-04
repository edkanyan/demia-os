import Link from "next/link";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { poScope } from "@/server/services/procurement";
import { readableLevels } from "@/server/services/records";
import { Card, Empty, PageHeader } from "@/components/ui";
import { humanize } from "@/lib/format";

export const metadata = { title: "Search" };
export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const actor = await requireActor();
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const ci = { contains: q, mode: "insensitive" as const };
  const org = actor.organizationId;
  const [styles, skus, cols, pos, orders, docs, mats] = q.length < 2 ? [[], [], [], [], [], [], []] : await Promise.all([
    prisma.style.findMany({ where: { organizationId: org, OR: [{ code: ci }, { name: ci }] }, take: 10 }),
    prisma.sku.findMany({ where: { organizationId: org, OR: [{ code: ci }, { barcode: ci }] }, take: 10, include: { colorway: true } }),
    prisma.collection.findMany({ where: { organizationId: org, OR: [{ code: ci }, { name: ci }] }, take: 10 }),
    prisma.purchaseOrder.findMany({ where: { ...poScope(actor), OR: [{ number: ci }, { supplier: { legalName: ci } }] }, take: 10, include: { supplier: true } }),
    prisma.salesOrder.findMany({ where: { organizationId: org, externalId: ci, ...(actor.locationScope ? { locationId: { in: actor.locationScope } } : {}) }, take: 10 }),
    prisma.document.findMany({ where: { organizationId: org, confidentiality: { in: readableLevels(actor) }, OR: [{ name: ci }, { counterparty: ci }] }, take: 10 }),
    prisma.material.findMany({ where: { organizationId: org, OR: [{ code: ci }, { name: ci }] }, take: 10 }),
  ]);
  const groups: [string, { href: string; title: string; sub: string }[]][] = [
    ["Styles", styles.map((s) => ({ href: `/products/${s.id}`, title: s.name, sub: s.code }))],
    ["SKUs", skus.map((s) => ({ href: `/products/${s.colorway.styleId}`, title: s.code, sub: s.barcode ?? "" }))],
    ["Collections", cols.map((c) => ({ href: `/collections/${c.id}`, title: c.name, sub: c.code }))],
    ["Purchase orders", pos.map((p) => ({ href: `/purchasing/${p.id}`, title: p.number, sub: `${p.supplier.legalName} · ${humanize(p.status)}` }))],
    ["Orders", orders.map((o) => ({ href: `/sales/${o.id}`, title: o.externalId, sub: humanize(o.status) }))],
    ["Documents", docs.map((d) => ({ href: "/documents", title: d.name, sub: d.counterparty ?? humanize(d.type) }))],
    ["Materials", mats.map((m) => ({ href: "/materials", title: m.name, sub: m.code }))],
  ];
  const hits = groups.filter(([, r]) => r.length);
  return (
    <>
      <PageHeader eyebrow="Search" title={q ? `Results for “${q}”` : "Search"} subtitle="Styles, SKUs and barcodes, collections, POs, orders, documents and materials — only what your role can see." />
      {q.length < 2 ? <Empty title="Type at least two characters" /> : hits.length === 0 ? <Empty title="Nothing found" /> : (
        <div className="grid gap-6 md:grid-cols-2">
          {hits.map(([g, rows]) => <Card key={g} title={g}><ul className="divide-y divide-line">{rows.map((r) => <li key={r.href + r.title}><Link href={r.href} className="flex justify-between gap-3 py-2.5 hover:underline"><span className="font-medium">{r.title}</span><span className="text-[12.5px] text-mute">{r.sub}</span></Link></li>)}</ul></Card>)}
        </div>
      )}
    </>
  );
}
