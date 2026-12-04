import { withBase } from "@/lib/base";
import Link from "next/link";
import Image from "next/image";
import type { Prisma } from "@prisma/client";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Badge, ButtonLink, DemoBadge, Empty, PageHeader, inputCls, Restricted } from "@/components/ui";
import { money, humanize } from "@/lib/format";

export const metadata = { title: "Products & design" };
export default async function Products({ searchParams }: { searchParams: Promise<{ q?: string; cat?: string; stage?: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("style:read")) return <Restricted what="Products" />;
  const sp = await searchParams;
  const where: Prisma.StyleWhereInput = { organizationId: actor.organizationId, status: { not: "ARCHIVED" } };
  if (sp.q) where.OR = [{ code: { contains: sp.q, mode: "insensitive" } }, { name: { contains: sp.q, mode: "insensitive" } }, { colorways: { some: { skus: { some: { code: { contains: sp.q, mode: "insensitive" } } } } } }];
  if (sp.cat) where.categoryId = sp.cat;
  if (sp.stage) where.designStage = sp.stage as never;
  const [styles, cats, stock] = await Promise.all([
    prisma.style.findMany({ where, orderBy: { code: "asc" }, include: { category: true, collections: { include: { collection: true } }, colorways: { include: { skus: { include: { prices: { where: { effectiveTo: null } } } } } } } }),
    prisma.category.findMany({ where: { organizationId: actor.organizationId }, orderBy: { name: "asc" } }),
    prisma.$queryRaw<{ styleId: string; qty: number }[]>`SELECT c."styleId", SUM(m.quantity)::int AS qty FROM "InventoryMovement" m JOIN "Sku" s ON s.id = m."skuId" JOIN "Colorway" c ON c.id = s."colorwayId" WHERE m."organizationId" = ${actor.organizationId}::uuid AND m.condition = 'SELLABLE' GROUP BY 1`,
  ]);
  const onHand = new Map(stock.map((s) => [s.styleId, s.qty]));
  return (
    <>
      <PageHeader eyebrow="Creative & product" title="Products & design" subtitle="One record per style from concept to sale. Colorway × size generates SKUs; price, cost and stage history are kept, never overwritten." actions={actor.permissions.has("style:create") && <ButtonLink variant="primary" href="/products/new">New style</ButtonLink>} />
      <form className="mb-6 flex flex-wrap gap-3">
        <input name="q" defaultValue={sp.q} placeholder="Search style, name or SKU" className={inputCls + " max-w-xs"} />
        <select name="cat" defaultValue={sp.cat ?? ""} className={inputCls + " max-w-48"}><option value="">All categories</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select name="stage" defaultValue={sp.stage ?? ""} className={inputCls + " max-w-52"}><option value="">All design stages</option>{["RESEARCH", "CONCEPT", "SKETCH", "MOCKUP", "DESIGN_REVIEW", "TECH_PACK", "FIRST_SAMPLE", "FITTING", "APPROVED_SAMPLE", "PRODUCTION_RELEASE"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select>
        <button className="h-10 rounded-xl bg-stone px-4 text-[13px] font-medium">Filter</button>
      </form>
      {styles.length === 0 ? <Empty title="No styles match">Clear filters or create a new style.</Empty> : (
        <div className="grid grid-cols-2 gap-5 md:grid-cols-3 xl:grid-cols-4">
          {styles.map((s) => {
            const skus = s.colorways.flatMap((c) => c.skus);
            const prices = skus.flatMap((k) => k.prices.map((p) => Number(p.amount)));
            return (
              <Link key={s.id} href={`/products/${s.id}`} className="group">
                <div className="relative aspect-[3/4] overflow-hidden rounded-[var(--radius-card)] bg-stone">
                  {s.imageUrl ? <Image src={withBase(s.imageUrl)} alt={s.name} fill sizes="(min-width:1280px) 25vw, 50vw" className="object-cover object-top transition duration-700 group-hover:scale-[1.03]" /> : <div className="flex h-full items-center justify-center text-[12px] text-faint">No image</div>}
                  <div className="absolute top-3 left-3 flex gap-1.5"><Badge tone="ink" dot={false}>{humanize(s.designStage)}</Badge>{s.isDemo && <span className="rounded bg-paper/80 px-1"><DemoBadge /></span>}</div>
                </div>
                <div className="mt-3 flex items-start justify-between gap-2 px-1">
                  <div className="min-w-0"><div className="truncate text-[14px] font-medium">{s.name}</div><div className="text-[12px] text-mute">{s.code} · {s.colorways.length} colour{s.colorways.length === 1 ? "" : "s"} · {skus.length} SKUs</div></div>
                  <div className="text-right"><div className="text-[14px] tabular">{prices.length ? money(Math.max(...prices), actor.baseCurrency) : "No price"}</div><div className="text-[12px] text-mute tabular">{onHand.get(s.id) ?? 0} on hand</div></div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
