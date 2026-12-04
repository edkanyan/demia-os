import { withBase } from "@/lib/base";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Badge, Card, DemoBadge, Empty, Field, Kpi, PageHeader, Segmented, Table, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import * as A from "@/app/actions";
import * as K from "@/domain/kpi";
import { D } from "@/lib/money";
import { money, date, dateTime, humanize, num, pct } from "@/lib/format";

const STAGES = ["RESEARCH", "CONCEPT", "SKETCH", "MOCKUP", "DESIGN_REVIEW", "TECH_PACK", "FIRST_SAMPLE", "FITTING", "APPROVED_SAMPLE", "PRODUCTION_RELEASE"];
const TABS = ["Variants", "Design", "Tech pack", "Costing", "Sales"] as const;

export default async function StylePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("style:read")) return <Restricted what="Products" />;
  const { id } = await params;
  const tabParam = (await searchParams).tab;
  const tab = (TABS.find((t) => t.toLowerCase().replace(" ", "-") === tabParam) ?? "Variants") as (typeof TABS)[number];
  const s = await prisma.style.findFirst({
    where: { id, organizationId: actor.organizationId },
    include: {
      category: true, sizeScale: { include: { sizes: { orderBy: { sortOrder: "asc" } } } }, codeAliases: true,
      collections: { include: { collection: true } },
      colorways: { orderBy: { code: "asc" }, include: { skus: { include: { size: true, prices: { orderBy: { effectiveFrom: "desc" } } } } } },
      revisions: { orderBy: { revision: "desc" } }, samples: { orderBy: { createdAt: "desc" } },
      techPacks: { orderBy: { version: "desc" }, include: { bomLines: { include: { material: true } } } },
      costVersions: { orderBy: { version: "desc" } },
    },
  });
  if (!s) notFound();
  const skus = s.colorways.flatMap((c) => c.skus);
  const skuIds = skus.map((k) => k.id);
  const bal = await prisma.inventoryMovement.groupBy({ by: ["skuId", "condition"], where: { organizationId: actor.organizationId, skuId: { in: skuIds } }, _sum: { quantity: true } });
  const sellable = new Map(bal.filter((b) => b.condition === "SELLABLE").map((b) => [b.skuId, b._sum.quantity ?? 0]));
  const currentPrice = (skuId: string) => skus.find((k) => k.id === skuId)?.prices.find((p) => !p.effectiveTo);
  const price = skus.map((k) => currentPrice(k.id)).find(Boolean);
  const locked = s.costVersions.find((c) => c.isLocked);
  const channels = await prisma.salesChannel.findMany({ where: { organizationId: actor.organizationId }, select: { variableCostPct: true } });
  const chPct = channels.length ? channels.reduce((a, c) => a.plus(D(c.variableCostPct)), D(0)).div(channels.length) : D(0);
  const ue = price && locked ? K.unitEconomics({ price: price.amount, discountPct: 0, landedCost: locked.landedCost, variableSellingCost: D(price.amount).times(chPct) }) : null;
  const lines = await prisma.orderLine.findMany({ where: { skuId: { in: skuIds }, order: { organizationId: actor.organizationId, fulfilledAt: { not: null } } }, include: { returns: true, order: true } });
  const sl = lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, returnedQty: l.returnedQty, unitCost: l.unitCost ?? 0, restockedQty: l.returns.filter((r) => r.restock).reduce((a, r) => a + r.quantity, 0) }));
  const ns = K.netSales(sl), cg = K.cogs(sl);
  const unitsSold = sl.reduce((a, l) => a + l.quantity - l.returnedQty, 0);
  const received = await prisma.receiptLine.aggregate({ where: { poLine: { skuId: { in: skuIds } } }, _sum: { acceptedQty: true } });
  const st = K.sellThrough(unitsSold, 0, received._sum.acceptedQty ?? 0);
  const materials = await prisma.material.findMany({ where: { organizationId: actor.organizationId, isArchived: false }, orderBy: { code: "asc" } });
  const cats = await prisma.category.findMany({ where: { organizationId: actor.organizationId }, orderBy: { name: "asc" } });
  const draftTp = s.techPacks.find((t) => t.status === "DRAFT");
  const can = (k: string) => actor.permissions.has(k as never);
  const base = `/products/${s.id}`;
  return (
    <>
      <PageHeader eyebrow={<><Link href="/products" className="hover:text-ink">Products</Link> · {s.code} {s.isDemo && <DemoBadge />}</>} title={s.name}
        subtitle={<>{s.category?.name ?? "Uncategorised"} · {s.sizeScale.name} · {s.collections.map((c) => <Link key={c.id} href={`/collections/${c.collectionId}`} className="underline">{c.collection.name}</Link>)}{s.codeAliases.length > 0 && <> · formerly {s.codeAliases.map((a) => a.oldCode).join(", ")}</>}</>}
        actions={<><Badge tone="ink" dot={false}>{humanize(s.designStage)}</Badge><Badge>{humanize(s.status)}</Badge></>} />
      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="space-y-4">
          <div className="relative aspect-[3/4] overflow-hidden rounded-[var(--radius-card)] bg-stone">{s.imageUrl && (s.imageUrl.startsWith("/") ? <Image src={withBase(s.imageUrl)} alt={s.name} fill sizes="320px" className="object-cover object-top" priority /> : /* eslint-disable-next-line @next/next/no-img-element */ <img src={s.imageUrl} alt={s.name} className="absolute inset-0 h-full w-full object-cover object-top" />)}</div>
          {s.description && <p className="text-[13.5px] leading-relaxed text-ink-2">{s.description}</p>}
          <ol className="space-y-1.5 text-[12.5px]">{STAGES.map((st, i) => { const cur = STAGES.indexOf(s.designStage); return <li key={st} className={i < cur ? "text-mute" : i === cur ? "font-semibold text-ink" : "text-faint"}>{i < cur ? "✓" : i === cur ? "●" : "○"} {humanize(st)}</li>; })}</ol>
          {can("style:edit") && (
            <details className="rounded-[var(--radius-card)] bg-white p-4 ring-1 ring-line" open={tabParam === "edit"}>
              <summary className="cursor-pointer text-[13.5px] font-medium">Edit details</summary>
              <ActionForm action={A.updateStyleAction} className="mt-4 space-y-3">
                <input type="hidden" name="id" value={s.id} />
                <Field label="Name"><input name="name" required defaultValue={s.name} className={inputCls} /></Field>
                <Field label="Style code" hint="Old code is kept as an alias; SKU codes don't change"><input name="code" required defaultValue={s.code} className={inputCls} /></Field>
                <Field label="Category"><select name="categoryId" defaultValue={s.categoryId ?? ""} className={inputCls}><option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                <Field label="Status"><select name="status" defaultValue={s.status} className={inputCls}>{["DRAFT", "APPROVED", "ACTIVE", "DISCONTINUED", "ARCHIVED"].map((x) => <option key={x} value={x}>{humanize(x)}</option>)}</select></Field>
                <Field label="Silhouette"><input name="silhouette" defaultValue={s.silhouette ?? ""} className={inputCls} /></Field>
                <Field label="Fit"><input name="fit" defaultValue={s.fit ?? ""} className={inputCls} /></Field>
                <Field label="Image" hint="https:// link to a product photo"><input name="imageUrl" defaultValue={s.imageUrl ?? ""} className={inputCls} /></Field>
                <Field label="Description"><textarea name="description" rows={3} defaultValue={s.description ?? ""} className={inputCls + " h-auto py-2"} /></Field>
                <Field label="Care instructions"><textarea name="careInstructions" rows={2} defaultValue={s.careInstructions ?? ""} className={inputCls + " h-auto py-2"} /></Field>
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="isCore" defaultChecked={s.isCore} /> Core (carry-over) style</label>
                <Submit>Save changes</Submit>
              </ActionForm>
            </details>
          )}
        </div>
        <div className="min-w-0 space-y-6">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Kpi label="Retail price" value={price ? money(price.amount, price.currency) : "Not set"} sub={`${skus.length} SKUs`} />
            <Kpi label="Landed cost (locked)" value={locked ? money(locked.landedCost, locked.currency) : "Not locked"} sub={locked ? `Cost v${locked.version}` : "Estimate then lock"} />
            <Kpi label="Gross margin / unit" value={ue ? pct(ue.grossMargin) : "N/A"} sub={ue ? `Contribution ${money(ue.contribution, actor.baseCurrency)} after ${pct(chPct)} avg channel cost` : "Needs price and locked cost"} />
            <Kpi label="Sell-through" value={pct(st)} sub={`${num(unitsSold)} net sold of ${num(received._sum.acceptedQty ?? 0)} received`} />
          </div>
          <Segmented active={tab} items={TABS.map((t) => ({ href: `${base}?tab=${t.toLowerCase().replace(" ", "-")}`, label: t }))} />

          {tab === "Variants" && (
            <Card title="Variant matrix" action={<span className="text-[12px] text-mute">Sellable units on hand, all locations</span>}>
              <Table head={["Colorway", ...s.sizeScale.sizes.map((z) => z.code), "Price"]}>
                {s.colorways.map((cw) => (
                  <tr key={cw.id}>
                    <td><span className="mr-2 inline-block h-3 w-3 rounded-full ring-1 ring-black/10 align-middle" style={{ background: cw.hex ?? "#ddd" }} />{cw.name} <span className="text-mute">{cw.code}</span></td>
                    {s.sizeScale.sizes.map((z) => { const k = cw.skus.find((x) => x.sizeId === z.id); return <td key={z.id} title={k?.code}>{k ? num(sellable.get(k.id) ?? 0) : <span className="text-faint">—</span>}</td>; })}
                    <td>{cw.skus[0] && currentPrice(cw.skus[0].id) ? money(currentPrice(cw.skus[0].id)!.amount, actor.baseCurrency) : "—"}</td>
                  </tr>
                ))}
              </Table>
              <div className="mt-5 grid gap-4 border-t border-line pt-5 md:grid-cols-2">
                {can("style:edit") && <ActionForm action={A.addColorwayAction} className="flex flex-wrap items-end gap-2" resetOnSuccess><input type="hidden" name="styleId" value={s.id} /><div className="w-24"><Field label="Code"><input name="code" required className={inputCls} /></Field></div><div className="flex-1"><Field label="New colorway"><input name="name" required className={inputCls} /></Field></div><input type="color" name="hex" defaultValue="#cccccc" className="h-10 w-10 rounded-xl" aria-label="Colour" /><Submit variant="secondary">Add</Submit></ActionForm>}
                {can("style:edit") && <ActionForm action={A.setPriceAction} className="flex items-end gap-2"><input type="hidden" name="styleId" value={s.id} /><div className="flex-1"><Field label={`Retail price, all SKUs (${actor.baseCurrency})`}><input name="amount" required inputMode="decimal" className={inputCls} /></Field></div><Submit variant="secondary">Set price</Submit></ActionForm>}
              </div>
              <details className="mt-4 text-[12.5px]"><summary className="cursor-pointer text-mute">SKU codes & barcodes</summary><div className="mt-2 grid gap-1 sm:grid-cols-2">{skus.map((k) => <div key={k.id} className="font-mono text-[11.5px]">{k.code} <span className="text-mute">{k.barcode ?? "no barcode"}</span></div>)}</div></details>
            </Card>
          )}

          {tab === "Design" && (
            <div className="grid gap-6 xl:grid-cols-2">
              <Card title="Revisions">
                {s.revisions.length === 0 ? <Empty title="No revisions" /> : <ul className="space-y-3">{s.revisions.map((r) => <li key={r.id} className="text-[13px]"><div className="font-medium">Rev {r.revision} · {humanize(r.stage)} {r.isConceptAI && <Badge tone="info" dot={false}>AI concept — not approved design</Badge>}</div><div className="text-mute">{r.notes} · {dateTime(r.createdAt)}</div></li>)}</ul>}
                {can("design:create") && <ActionForm action={A.addRevisionAction} className="mt-4 space-y-2 border-t border-line pt-4" resetOnSuccess><input type="hidden" name="styleId" value={s.id} /><select name="stage" defaultValue={s.designStage} className={inputCls}>{STAGES.map((x) => <option key={x} value={x}>{humanize(x)}</option>)}</select><textarea name="notes" rows={2} placeholder="What changed" className={inputCls + " h-auto py-2"} /><Submit variant="secondary">Save revision</Submit></ActionForm>}
              </Card>
              <Card title="Samples">
                {s.samples.length === 0 ? <Empty title="No samples" /> : <ul className="divide-y divide-line">{s.samples.map((x) => (
                  <li key={x.id} className="py-3 text-[13px]">
                    <div className="flex items-center justify-between"><span className="font-medium">{x.code} · rev {x.revision}</span><Badge tone={x.status === "APPROVED" ? "ok" : x.status === "REJECTED" ? "bad" : "warn"}>{humanize(x.status)}</Badge></div>
                    {x.fitComments && <p className="mt-1 text-mute">{x.fitComments}</p>}
                    {can("sample:approve") && !["APPROVED", "REJECTED"].includes(x.status) && (
                      <ActionForm action={A.reviewSampleAction} className="mt-2 flex flex-wrap gap-2"><input type="hidden" name="sampleId" value={x.id} /><input name="comments" required placeholder="Fit comments" className={inputCls + " flex-1"} /><select name="decision" className={inputCls + " w-32"}><option value="approve">Approve</option><option value="reject">Reject</option></select><Submit variant="secondary">Review</Submit></ActionForm>
                    )}
                  </li>))}</ul>}
                {can("sample:create") && <ActionForm action={A.requestSampleAction} className="mt-4 border-t border-line pt-4"><input type="hidden" name="styleId" value={s.id} /><Submit variant="secondary">Request sample</Submit></ActionForm>}
              </Card>
            </div>
          )}

          {tab === "Tech pack" && (
            <Card title="Tech pack versions" action={can("tech_pack:create") && <ActionForm action={A.newTechPackAction}><input type="hidden" name="styleId" value={s.id} /><Submit variant="secondary">New version</Submit></ActionForm>}>
              {s.techPacks.length === 0 ? <Empty title="No tech pack yet">A PO cannot be placed until a tech pack version is approved.</Empty> : s.techPacks.map((tp) => (
                <div key={tp.id} className="mb-6 last:mb-0">
                  <div className="mb-2 flex flex-wrap items-center gap-2"><h3 className="text-[15px] font-semibold">Version {tp.version}</h3><Badge tone={tp.status === "APPROVED" ? "ok" : tp.status === "REJECTED" ? "bad" : tp.status === "SUBMITTED" ? "warn" : "neutral"}>{humanize(tp.status)}</Badge>{tp.approvedAt && <span className="text-[12px] text-mute">approved {date(tp.approvedAt)}</span>}</div>
                  {tp.constructionNotes && <p className="mb-2 text-[13px] text-mute">{tp.constructionNotes}</p>}
                  <Table head={["Material", "Placement", "Qty", "UoM"]}>{tp.bomLines.map((b) => <tr key={b.id}><td><Link href="/materials" className="hover:underline">{b.material.code} — {b.material.name}</Link></td><td>{b.placement ?? "—"}</td><td>{D(b.quantity).toString()}</td><td>{b.uom}</td></tr>)}</Table>
                  {tp.status === "DRAFT" && tp.id === draftTp?.id && (
                    <div className="mt-3 flex flex-wrap items-end gap-3">
                      {can("tech_pack:edit") && <ActionForm action={A.addBomAction} className="flex flex-wrap items-end gap-2"><input type="hidden" name="techPackId" value={tp.id} /><select name="materialId" className={inputCls + " w-56"}>{materials.map((m) => <option key={m.id} value={m.id}>{m.code} — {m.name} ({m.uom})</option>)}</select><input name="quantity" required placeholder="Qty" className={inputCls + " w-20"} /><input name="uom" required placeholder="UoM" className={inputCls + " w-20"} /><input name="placement" placeholder="Placement" className={inputCls + " w-32"} /><Submit variant="secondary">Add BOM line</Submit></ActionForm>}
                      {can("tech_pack:submit") && <ActionForm action={A.submitTechPackAction}><input type="hidden" name="techPackId" value={tp.id} /><Submit>Submit for approval</Submit></ActionForm>}
                    </div>
                  )}
                </div>
              ))}
            </Card>
          )}

          {tab === "Costing" && (
            <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
              <Card title="Cost versions">
                <Table head={["Version", "Material", "Labour", "Factory", "Freight & duty", "Pack", "QC", "Landed", ""]}>
                  {s.costVersions.map((c) => (
                    <tr key={c.id}><td>v{c.version} {c.isLocked ? <Badge tone="ok">Locked</Badge> : <Badge>{humanize(c.kind)}</Badge>}</td>{[c.materialCost, c.labourCost, c.factoryPrice, c.freightDuty, c.packaging, c.qualityCost].map((v, i) => <td key={i}>{money(v, c.currency)}</td>)}<td className="font-semibold">{money(c.landedCost, c.currency)}</td>
                      <td>{!c.isLocked && can("finance:approve") && <ActionForm action={A.approveCostAction}><input type="hidden" name="id" value={c.id} /><Submit variant="ghost">Lock</Submit></ActionForm>}</td></tr>
                  ))}
                </Table>
                {s.costVersions.length === 0 && <p className="mt-3 text-[13px] text-mute">No cost estimate yet.</p>}
                <p className="mt-3 text-[12px] text-mute">Landed cost = factory price + freight & duty + packaging + quality. Material and labour are the factory price breakdown, not added twice.</p>
              </Card>
              {can("style:edit") && (
                <Card title="New estimate">
                  <ActionForm action={A.costEstimateAction} className="grid grid-cols-2 gap-3"><input type="hidden" name="styleId" value={s.id} />
                    {[["materialCost", "Material"], ["labourCost", "Labour"], ["factoryPrice", "Factory price"], ["freightDuty", "Freight & duty"], ["packaging", "Packaging"], ["qualityCost", "Quality"]].map(([n, l]) => <Field key={n} label={l}><input name={n} required inputMode="decimal" defaultValue="0" className={inputCls} /></Field>)}
                    <div className="col-span-2"><Submit>Save estimate</Submit></div>
                  </ActionForm>
                </Card>
              )}
            </div>
          )}

          {tab === "Sales" && (
            <Card title="Sales to date" action={<span className="text-[12px] text-mute">Fulfilled orders, net of returns</span>}>
              <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
                {[["Net sales", money(ns, actor.baseCurrency)], ["COGS", money(cg, actor.baseCurrency)], ["Gross margin", pct(K.grossMargin(ns.minus(cg), ns))], ["Return rate", pct(K.returnRate(sl.reduce((a, l) => a + l.returnedQty, 0), sl.reduce((a, l) => a + l.quantity, 0)))]].map(([l, v]) => <div key={l}><div className="text-[12px] text-mute">{l}</div><div className="text-[22px] font-semibold tabular">{v}</div></div>)}
              </div>
              <Table className="mt-6" head={["Order", "Date", "Qty", "Returned", "Net"]}>{lines.slice(0, 20).map((l) => <tr key={l.id}><td><Link href={`/sales/${l.orderId}`} className="hover:underline">{l.order.externalId}</Link></td><td>{date(l.order.fulfilledAt)}</td><td>{l.quantity}</td><td>{l.returnedQty}</td><td>{money(K.lineNet(l), l.order.currency)}</td></tr>)}</Table>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
