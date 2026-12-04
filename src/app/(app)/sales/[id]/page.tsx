import Link from "next/link";
import { notFound } from "next/navigation";
import { randomUUID } from "node:crypto";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Badge, Card, DemoBadge, PageHeader, Table, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import * as A from "@/app/actions";
import { D, sum } from "@/lib/money";
import { money, dateTime, humanize } from "@/lib/format";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("sales:read")) return <Restricted what="Sales" />;
  const { id } = await params;
  const o = await prisma.salesOrder.findFirst({ where: { id, organizationId: actor.organizationId, ...(actor.locationScope ? { locationId: { in: actor.locationScope } } : {}) }, include: { channel: true, customer: true, lines: { include: { returns: true } } } });
  if (!o) notFound();
  const skus = new Map((await prisma.sku.findMany({ where: { id: { in: o.lines.map((l) => l.skuId) } }, include: { colorway: { include: { style: true } }, size: true } })).map((s) => [s.id, s]));
  const net = sum(o.lines.map((l) => D(l.netAmount))), tax = sum(o.lines.map((l) => D(l.taxAmount)));
  const refunds = sum(o.lines.flatMap((l) => l.returns.map((r) => D(r.refundAmount))));
  const can = (k: string) => actor.permissions.has(k as never);
  return (
    <>
      <PageHeader eyebrow={<><Link href="/sales" className="hover:text-ink">Sales</Link> · {o.channel.name} {o.isDemo && <DemoBadge />}</>} title={`Order ${o.externalId}`} subtitle={<>{o.customer?.name ?? "Guest"} · ordered {dateTime(o.orderedAt)}{o.fulfilledAt ? ` · fulfilled ${dateTime(o.fulfilledAt)}` : ""} · {o.currency}{o.currency !== actor.baseCurrency ? ` @ ${o.fxRateToBase.toString()}` : ""}</>}
        actions={<>
          <Badge tone={o.status === "FULFILLED" ? "ok" : o.status === "CANCELLED" ? "bad" : "info"}>{humanize(o.status)}</Badge>
          {o.status === "OPEN" && can("sales:edit") && <ActionForm action={A.fulfillAction}><input type="hidden" name="id" value={o.id} /><Submit>Fulfil order</Submit></ActionForm>}
        </>} />
      <Card title="Lines">
        <Table head={["SKU", "Item", "Qty", "Unit price", "Discount", "Net", "Tax", "Unit cost", "Returned"]}>
          {o.lines.map((l) => { const s = skus.get(l.skuId); return (
            <tr key={l.id}><td className="font-mono text-[12px]">{s?.code}</td><td>{s && <Link href={`/products/${s.colorway.styleId}`} className="hover:underline">{s.colorway.style.name}</Link>} <span className="text-mute">{s?.colorway.name} / {s?.size.code}</span></td><td>{l.quantity}</td><td>{money(l.unitPrice, o.currency)}</td><td>{money(l.discount, o.currency)}</td><td>{money(l.netAmount, o.currency)}</td><td>{money(l.taxAmount, o.currency)}</td><td>{l.unitCost ? money(l.unitCost, actor.baseCurrency) : "At fulfilment"}</td><td>{l.returnedQty}</td></tr>
          ); })}
        </Table>
        <dl className="mt-4 ml-auto w-64 space-y-1 text-[13.5px]"><div className="flex justify-between"><dt className="text-mute">Net</dt><dd>{money(net, o.currency)}</dd></div><div className="flex justify-between"><dt className="text-mute">Tax</dt><dd>{money(tax, o.currency)}</dd></div><div className="flex justify-between"><dt className="text-mute">Refunded</dt><dd>−{money(refunds, o.currency)}</dd></div><div className="flex justify-between border-t border-line pt-1 font-semibold"><dt>Source total</dt><dd>{money(o.sourceTotal, o.currency)}</dd></div></dl>
      </Card>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {o.fulfilledAt && can("sales:edit") && o.lines.some((l) => l.returnedQty < l.quantity) && (
          <Card title="Process a return">
            <ActionForm action={A.returnAction} className="grid grid-cols-2 gap-3">
              <input type="hidden" name="idempotencyKey" value={randomUUID()} />
              <select name="lineId" className={inputCls + " col-span-2"}>{o.lines.filter((l) => l.returnedQty < l.quantity).map((l) => <option key={l.id} value={l.id}>{skus.get(l.skuId)?.code} · up to {l.quantity - l.returnedQty}</option>)}</select>
              <input name="quantity" type="number" min={1} defaultValue={1} className={inputCls} aria-label="Quantity" />
              <select name="restock" className={inputCls}><option value="yes">Restock as sellable</option><option value="no">Damaged — do not restock</option></select>
              <input name="reason" placeholder="Reason" className={inputCls + " col-span-2"} />
              <div className="col-span-2"><Submit>Post return & refund</Submit></div>
            </ActionForm>
          </Card>
        )}
        {o.status === "OPEN" && can("sales:edit") && (
          <Card title="Cancel order">
            <ActionForm action={A.cancelOrderAction} className="flex gap-2"><input type="hidden" name="id" value={o.id} /><input name="reason" required placeholder="Reason" className={inputCls} /><Submit variant="danger" confirm="Cancel this order and release its reservations?">Cancel</Submit></ActionForm>
          </Card>
        )}
        {o.lines.some((l) => l.returns.length) && (
          <Card title="Returns">
            <ul className="space-y-1 text-[13px]">{o.lines.flatMap((l) => l.returns.map((r) => <li key={r.id}>{dateTime(r.createdAt)} · {skus.get(l.skuId)?.code} × {r.quantity} · refund {money(r.refundAmount, o.currency)} + tax {money(r.refundTax, o.currency)} · {r.restock ? "restocked" : "not restocked"}{r.reason ? ` · ${r.reason}` : ""}</li>))}</ul>
          </Card>
        )}
      </div>
    </>
  );
}
