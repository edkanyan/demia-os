import Link from "next/link";
import { notFound } from "next/navigation";
import { randomUUID } from "node:crypto";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { poScope } from "@/server/services/procurement";
import { Badge, Card, DemoBadge, Field, Kpi, PageHeader, Table, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import * as A from "@/app/actions";
import { D, sum } from "@/lib/money";
import { money, date, dateTime, humanize, num } from "@/lib/format";

const STAGES = ["CONFIRMED", "DEPOSIT_PAID", "MATERIALS_READY", "CUTTING", "SEWING", "FINISHING", "INSPECTION", "PACKAGING", "READY_TO_SHIP", "DISPATCHED", "RECEIVED"];

export default async function PoPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("purchase_order:read")) return <Restricted what="Purchasing" />;
  const { id } = await params;
  const po = await prisma.purchaseOrder.findFirst({ where: { id, ...poScope(actor) }, include: { supplier: true, payments: { orderBy: { dueDate: "asc" } }, invoices: true, lines: { include: { receiptLines: { include: { receipt: true } } } } } });
  if (!po) notFound();
  const skus = await prisma.sku.findMany({ where: { id: { in: po.lines.map((l) => l.skuId) } }, include: { colorway: { include: { style: true } }, size: true } });
  const sku = new Map(skus.map((s) => [s.id, s]));
  const prod = await prisma.productionOrder.findFirst({ where: { purchaseOrderId: po.id }, include: { events: { orderBy: { occurredAt: "desc" } } } });
  const [locations, accounts, approval] = await Promise.all([
    prisma.location.findMany({ where: { organizationId: actor.organizationId, type: { in: ["WAREHOUSE", "STORE"] } } }),
    prisma.cashAccount.findMany({ where: { organizationId: actor.organizationId } }),
    prisma.approvalRequest.findFirst({ where: { organizationId: actor.organizationId, targetId: po.id }, orderBy: { createdAt: "desc" } }),
  ]);
  const open = (l: (typeof po.lines)[number]) => l.quantity - l.receivedQty - l.rejectedQty - l.cancelledQty;
  const total = sum(po.lines.map((l) => D(l.unitPrice).times(l.quantity)));
  const openValue = sum(po.lines.map((l) => D(l.unitPrice).times(open(l))));
  const receivable = ["APPROVED", "SENT", "ACKNOWLEDGED", "PARTIALLY_RECEIVED"].includes(po.status);
  const receipts = [...new Map(po.lines.flatMap((l) => l.receiptLines.map((r) => [r.receiptId, r.receipt]))).values()];
  const can = (k: string) => actor.permissions.has(k as never);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader eyebrow={<><Link href="/purchasing" className="hover:text-ink">Purchasing</Link> · v{po.version} {po.isDemo && <DemoBadge />}</>} title={po.number} subtitle={<>{po.supplier.legalName} · ordered {date(po.orderDate)} · due {date(po.dueDate)}{po.supplier.incoterm ? ` · ${po.supplier.incoterm}` : ""}{po.moqExceptionReason ? ` · MOQ exception: ${po.moqExceptionReason}` : ""}</>}
        actions={<>
          <Badge tone={po.status === "CANCELLED" ? "bad" : ["RECEIVED", "CLOSED"].includes(po.status) ? "ok" : "info"}>{humanize(po.status)}</Badge>
          {po.status === "DRAFT" && can("purchase_order:submit") && <ActionForm action={A.submitPoAction}><input type="hidden" name="id" value={po.id} /><Submit>Submit for approval</Submit></ActionForm>}
          {approval?.status === "PENDING" && <Link href={`/approvals?focus=${approval.id}`} className="text-[13px] underline">Awaiting approval</Link>}
        </>} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label="PO value" value={money(total, po.currency)} sub={`${num(po.lines.reduce((a, l) => a + l.quantity, 0))} units`} />
        <Kpi label="Open commitment" value={money(openValue, po.currency)} sub={`${num(po.lines.reduce((a, l) => a + open(l), 0))} units open`} />
        <Kpi label="Received" value={num(po.lines.reduce((a, l) => a + l.receivedQty, 0))} sub={`${num(po.lines.reduce((a, l) => a + l.rejectedQty, 0))} rejected to quarantine`} />
        <Kpi label="Paid" value={money(sum(po.payments.map((p) => D(p.paidAmount ?? 0))), po.currency)} sub={`of ${money(sum(po.payments.map((p) => D(p.amount))), po.currency)} scheduled`} />
      </div>

      <Card title="Lines" className="mt-6">
        <Table head={["SKU", "Style", "Ordered", "Received", "Rejected", "Cancelled", "Open", "Unit price", "Line value"]}>
          {po.lines.map((l) => { const s = sku.get(l.skuId); return (
            <tr key={l.id}><td className="font-mono text-[12px]">{s?.code}</td><td>{s && <Link href={`/products/${s.colorway.styleId}`} className="hover:underline">{s.colorway.style.name}</Link>} <span className="text-mute">{s?.colorway.name} / {s?.size.code}</span></td><td>{l.quantity}</td><td>{l.receivedQty}</td><td>{l.rejectedQty}</td><td>{l.cancelledQty}</td><td className="font-medium">{open(l)}</td><td>{money(l.unitPrice, po.currency)}</td><td>{money(D(l.unitPrice).times(l.quantity), po.currency)}</td></tr>
          ); })}
        </Table>
      </Card>

      {receivable && can("receipt:create") && (
        <Card title="Receive goods" className="mt-6" action={<span className="text-[12px] text-mute">Accepted → sellable · rejected → quarantine · freight & duty allocated to landed cost</span>}>
          <ActionForm action={A.receivePoAction}>
            <input type="hidden" name="id" value={po.id} /><input type="hidden" name="idempotencyKey" value={randomUUID()} />
            <div className="mb-4 grid gap-3 sm:grid-cols-4">
              <Field label="Location"><select name="locationId" className={inputCls}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
              <Field label="Freight"><input name="freight" defaultValue="0" inputMode="decimal" className={inputCls} /></Field>
              <Field label="Duty"><input name="duty" defaultValue="0" inputMode="decimal" className={inputCls} /></Field>
              <Field label="Allocate by"><select name="basis" className={inputCls}><option value="units">Units</option><option value="value">Value</option></select></Field>
            </div>
            <Table head={["SKU", "Open", "Accepted", "Rejected"]}>
              {po.lines.filter((l) => open(l) > 0).map((l) => (
                <tr key={l.id}><td className="font-mono text-[12px]">{sku.get(l.skuId)?.code}<input type="hidden" name="poLineId" value={l.id} /></td><td>{open(l)}</td><td className="w-32"><input name="accepted" type="number" min={0} max={open(l)} defaultValue={0} className={inputCls} aria-label="Accepted" /></td><td className="w-32"><input name="rejected" type="number" min={0} max={open(l)} defaultValue={0} className={inputCls} aria-label="Rejected" /></td></tr>
              ))}
            </Table>
            <div className="mt-4"><Submit>Post receipt</Submit></div>
          </ActionForm>
        </Card>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card title="Payment schedule">
          {po.payments.length === 0 ? <p className="text-[13px] text-mute">Created on approval (30% deposit / 70% balance).</p> : (
            <ul className="divide-y divide-line">{po.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-[13.5px]">
                <div><div className="font-medium capitalize">{p.label} · {money(p.amount, p.currency)}</div><div className="text-[12px] text-mute">Due {date(p.dueDate)}{p.paidAt ? ` · paid ${date(p.paidAt)}` : ""}</div></div>
                {p.paidAt ? <Badge tone="ok">Paid</Badge> : can("cash:create") ? (
                  <ActionForm action={A.payScheduleAction} className="flex items-center gap-2"><input type="hidden" name="id" value={p.id} /><select name="cashAccountId" className={inputCls + " w-44"}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select><input type="date" name="date" defaultValue={today} className={inputCls + " w-40"} /><Submit variant="secondary">Mark paid</Submit></ActionForm>
                ) : <Badge tone={p.dueDate < new Date() ? "bad" : "warn"}>{p.dueDate < new Date() ? "Overdue" : "Unpaid"}</Badge>}
              </li>))}</ul>
          )}
          <div className="mt-4 border-t border-line pt-4">
            <div className="mb-2 text-[13px] font-medium">Supplier invoices</div>
            {po.invoices.map((i) => <div key={i.id} className="text-[13px]">{i.invoiceNumber} · {money(i.amount, i.currency)} · {date(i.invoiceDate)}</div>)}
            {can("finance:create") && <ActionForm action={A.invoiceAction} className="mt-2 flex flex-wrap gap-2" resetOnSuccess><input type="hidden" name="id" value={po.id} /><input name="invoiceNumber" required placeholder="Invoice no." className={inputCls + " w-32"} /><input name="amount" required placeholder="Amount" inputMode="decimal" className={inputCls + " w-28"} /><input type="date" name="date" defaultValue={today} className={inputCls + " w-40"} /><Submit variant="secondary">Record</Submit></ActionForm>}
          </div>
        </Card>
        <Card title="Production" action={prod && <span className="text-[12px] text-mute">{prod.number}</span>}>
          {!prod ? <p className="text-[13px] text-mute">A production order is created when the PO is approved.</p> : (
            <>
              <ol className="mb-4 flex flex-wrap gap-1.5">{STAGES.map((s, i) => { const cur = STAGES.indexOf(prod.stage); return <li key={s} className={`rounded-full px-2.5 py-1 text-[11.5px] ${i < cur ? "bg-stone text-mute" : i === cur ? "bg-ink text-paper" : "border border-line text-faint"}`}>{humanize(s)}</li>; })}</ol>
              <p className="text-[13px]">Planned ship {date(prod.plannedShipDate)} · forecast <span className={prod.forecastShipDate > prod.plannedShipDate ? "font-medium text-bad" : ""}>{date(prod.forecastShipDate)}</span></p>
              {can("production:edit") && !["RECEIVED", "CANCELLED"].includes(prod.stage) && (
                <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
                  <ActionForm action={A.advanceProductionAction} className="space-y-2"><input type="hidden" name="id" value={prod.id} /><select name="stage" defaultValue={STAGES[Math.min(STAGES.length - 2, STAGES.indexOf(prod.stage) + 1)]} className={inputCls}>{STAGES.slice(0, -1).map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select><input name="reason" placeholder="Reason (required to go back)" className={inputCls} /><Submit variant="secondary">Update stage</Submit></ActionForm>
                  <ActionForm action={A.productionForecastAction} className="space-y-2"><input type="hidden" name="id" value={prod.id} /><input type="date" name="date" required className={inputCls} /><input name="reason" required placeholder="Reason for new date" className={inputCls} /><Submit variant="secondary">Update ship forecast</Submit></ActionForm>
                </div>
              )}
              {prod.events.length > 0 && <ul className="mt-4 space-y-1 text-[12px] text-mute">{prod.events.slice(0, 6).map((e) => <li key={e.id}>{dateTime(e.occurredAt)} · {humanize(e.fromStage)} → {humanize(e.toStage)}{e.reason ? ` · ${e.reason}` : ""}</li>)}</ul>}
            </>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card title="Receipts">{receipts.length === 0 ? <p className="text-[13px] text-mute">Nothing received yet.</p> : <ul className="space-y-1 text-[13px]">{receipts.map((r) => <li key={r.id}>{r.number} · {dateTime(r.receivedAt)} · freight {money(r.freightCost, r.currency)} · duty {money(r.dutyCost, r.currency)}</li>)}</ul>}</Card>
        {receivable && can("purchase_order:edit") && (
          <Card title="Cancel open quantity">
            <ActionForm action={A.cancelPoAction} className="flex gap-2"><input type="hidden" name="id" value={po.id} /><input name="reason" required placeholder="Reason" className={inputCls} /><Submit variant="danger" confirm="Cancel all open quantity on this PO? Received stock is kept.">Cancel open</Submit></ActionForm>
            <p className="mt-2 text-[12px] text-mute">Releases the open commitment. Received lines and their stock are untouched.</p>
          </Card>
        )}
      </div>
    </>
  );
}
