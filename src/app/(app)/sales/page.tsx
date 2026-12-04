import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Badge, Card, DemoBadge, Field, Kpi, PageHeader, Table, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { importOrdersAction } from "@/app/actions";
import * as K from "@/domain/kpi";
import { money, dateTime, humanize, num, pct } from "@/lib/format";

export const metadata = { title: "Sales & orders" };
const tone = (s: string) => (s === "FULFILLED" ? "ok" : s === "OPEN" ? "info" : s === "CANCELLED" ? "bad" : "warn") as "ok";

export default async function Sales({ searchParams }: { searchParams: Promise<{ channel?: string; status?: string; days?: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("sales:read")) return <Restricted what="Sales" />;
  const sp = await searchParams;
  const days = [7, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const from = new Date(Date.now() - days * 86400000);
  const channels = await prisma.salesChannel.findMany({ where: { organizationId: actor.organizationId }, orderBy: { name: "asc" } });
  const where: Prisma.SalesOrderWhereInput = { organizationId: actor.organizationId, orderedAt: { gte: from }, ...(sp.channel ? { channelId: sp.channel } : {}), ...(sp.status ? { status: sp.status as never } : {}), ...(actor.locationScope ? { locationId: { in: actor.locationScope } } : {}) };
  const orders = await prisma.salesOrder.findMany({ where, orderBy: { orderedAt: "desc" }, include: { channel: true, customer: true, lines: { include: { returns: true } } }, take: 500 });
  const fulfilled = orders.filter((o) => o.fulfilledAt);
  const sl = fulfilled.flatMap((o) => o.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, returnedQty: l.returnedQty, unitCost: l.unitCost ?? 0, restockedQty: l.returns.filter((r) => r.restock).reduce((a, r) => a + r.quantity, 0) })));
  const ns = K.netSales(sl);
  const sold = sl.reduce((a, l) => a + l.quantity, 0), returned = sl.reduce((a, l) => a + l.returnedQty, 0);
  return (
    <>
      <PageHeader eyebrow="Commerce & finance" title="Sales & orders" subtitle={<>Orders are idempotent per channel + external ID; imports never double-count. <Badge tone="warn">No live store connector — demo CSV data</Badge></>} />
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label={`Net sales · ${days}d`} value={money(ns, actor.baseCurrency, { compact: true })} sub="Fulfilled, after discounts and returns, excl. tax" />
        <Kpi label="Orders" value={num(orders.length)} sub={`${fulfilled.length} fulfilled · ${orders.filter((o) => o.status === "OPEN").length} open`} />
        <Kpi label="Average order value" value={money(K.aov(ns, fulfilled.length), actor.baseCurrency)} sub="Net sales ÷ fulfilled orders" />
        <Kpi label="Return rate" value={pct(K.returnRate(returned, sold))} sub={`${num(returned)} of ${num(sold)} units`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <Card>
          <form className="mb-4 flex flex-wrap gap-2">
            <select name="days" defaultValue={String(days)} className={inputCls + " w-32"}><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></select>
            <select name="channel" defaultValue={sp.channel ?? ""} className={inputCls + " w-44"}><option value="">All channels</option>{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <select name="status" defaultValue={sp.status ?? ""} className={inputCls + " w-44"}><option value="">All statuses</option>{["OPEN", "FULFILLED", "PARTIALLY_RETURNED", "RETURNED", "CANCELLED"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select>
            <button className="h-10 rounded-xl bg-stone px-4 text-[13px] font-medium">Filter</button>
          </form>
          <Table head={["Order", "Channel", "Customer", "Ordered", "Status", "Units", "Net"]}>
            {orders.slice(0, 150).map((o) => (
              <tr key={o.id}><td><Link href={`/sales/${o.id}`} className="font-medium hover:underline">{o.externalId}</Link> {o.isDemo && <DemoBadge />}</td><td>{o.channel.name}</td><td className="text-[12.5px]">{o.customer?.name ?? "Guest"}</td><td>{dateTime(o.orderedAt)}</td><td><Badge tone={tone(o.status)}>{humanize(o.status)}</Badge></td><td>{o.lines.reduce((a, l) => a + l.quantity, 0)}</td><td>{money(o.lines.reduce((a, l) => a + Number(l.netAmount), 0), o.currency)}</td></tr>
            ))}
          </Table>
          {orders.length > 150 && <p className="mt-3 text-[12px] text-mute">Showing 150 of {orders.length}. Narrow the filters to see more.</p>}
        </Card>
        {actor.permissions.has("sales:create") && (
          <Card title="Import orders (CSV)">
            <ActionForm action={importOrdersAction} className="space-y-3">
              <input type="file" name="file" accept=".csv,text/csv" className="block w-full text-[13px] file:mr-3 file:rounded-full file:border-0 file:bg-stone file:px-3 file:py-1.5" />
              <Field label="…or paste rows"><textarea name="csv" rows={6} className={inputCls + " h-auto py-2 font-mono text-[11.5px]"} placeholder={"external_id,channel,ordered_at,sku,quantity,unit_price,discount,tax_rate,customer_email\nWEB-9001,WEB,2026-12-01T10:00:00Z,DM-TP-101-BLK-S,1,180,0,0.2,"} /></Field>
              <Submit>Import</Submit>
              <p className="text-[11.5px] text-mute">Required columns: external_id, channel (code), ordered_at, sku, quantity, unit_price. Unknown SKUs go to review instead of being created. Channel codes: {channels.map((c) => c.code).join(", ")}.</p>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
