import { randomUUID } from "node:crypto";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { stockMatrix } from "@/server/services/inventory";
import { stockAging } from "@/server/services/dashboard";
import { inventoryAtCost } from "@/server/services/finance";
import { Badge, Card, Empty, Field, Kpi, PageHeader, Segmented, Table, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import * as A from "@/app/actions";
import { money, dateTime, humanize, num } from "@/lib/format";

export const metadata = { title: "Inventory" };
export default async function Inventory({ searchParams }: { searchParams: Promise<{ loc?: string; q?: string; view?: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("inventory:read")) return <Restricted what="Inventory" />;
  const sp = await searchParams;
  const view = sp.view === "ledger" ? "Ledger" : sp.view === "transfers" ? "Transfers" : "Stock";
  const locations = await prisma.location.findMany({ where: { organizationId: actor.organizationId, ...(actor.locationScope ? { id: { in: actor.locationScope } } : {}) }, orderBy: { code: "asc" } });
  const allLocs = await prisma.location.findMany({ where: { organizationId: actor.organizationId, type: { in: ["WAREHOUSE", "STORE"] } }, orderBy: { code: "asc" } });
  const { balances, inboundBySku } = await stockMatrix(actor, { locationId: sp.loc || undefined });
  const skus = await prisma.sku.findMany({ where: { organizationId: actor.organizationId, ...(sp.q ? { OR: [{ code: { contains: sp.q, mode: "insensitive" } }, { colorway: { style: { name: { contains: sp.q, mode: "insensitive" } } } }] } : {}) }, include: { colorway: { include: { style: true } }, size: true }, orderBy: { code: "asc" } });
  const skuMap = new Map(skus.map((s) => [s.id, s]));
  const locMap = new Map(locations.map((l) => [l.id, l]));
  const rows = balances.filter((b) => skuMap.has(b.skuId) && (b.sellable || b.quarantine || b.damaged || b.reserved)).sort((a, b) => skuMap.get(a.skuId)!.code.localeCompare(skuMap.get(b.skuId)!.code));
  const [inv, aging] = await Promise.all([inventoryAtCost(actor.organizationId), stockAging(actor.organizationId)]);
  const transfers = await prisma.transfer.findMany({ where: { organizationId: actor.organizationId }, orderBy: { createdAt: "desc" }, take: 50 });
  const ledger = view === "Ledger" ? await prisma.inventoryMovement.findMany({ where: { organizationId: actor.organizationId, ...(actor.locationScope ? { locationId: { in: actor.locationScope } } : {}) }, orderBy: { postedAt: "desc" }, take: 100, include: { sku: true, location: true } }) : [];
  const can = (k: string) => actor.permissions.has(k as never);
  const totals = rows.reduce((a, r) => ({ sellable: a.sellable + r.sellable, reserved: a.reserved + r.reserved, quarantine: a.quarantine + r.quarantine + r.damaged }), { sellable: 0, reserved: 0, quarantine: 0 });
  const qs = (v: string) => `/inventory?${new URLSearchParams({ ...(sp.loc ? { loc: sp.loc } : {}), ...(sp.q ? { q: sp.q } : {}), ...(v ? { view: v } : {}) })}`;
  return (
    <>
      <PageHeader eyebrow="Operations" title="Inventory" subtitle="Balances are derived from an append-only movement ledger. Corrections are reversals or approved adjustments — never edits." actions={<Segmented active={view} items={[{ href: qs(""), label: "Stock" }, { href: qs("transfers"), label: "Transfers" }, { href: qs("ledger"), label: "Ledger" }]} />} />
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label="Sellable on hand" value={num(totals.sellable)} sub={sp.loc ? locMap.get(sp.loc)?.name : "All locations in your scope"} />
        <Kpi label="Available to sell" value={num(totals.sellable - totals.reserved)} sub={`${num(totals.reserved)} reserved for open orders`} />
        <Kpi label="Quarantine & damaged" value={num(totals.quarantine)} sub="Not sellable until inspected" tone={totals.quarantine ? "bad" : "neutral"} />
        <Kpi label="Inventory at cost" value={money(inv.value, actor.baseCurrency, { compact: true })} sub={aging.map((a) => `${a.bucket}: ${num(a.units)}`).join(" · ") || "No aging data"} />
      </div>

      {view === "Stock" && (
        <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
          <Card>
            <form className="mb-4 flex flex-wrap gap-2">
              <select name="loc" defaultValue={sp.loc ?? ""} className={inputCls + " w-52"}><option value="">All locations</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
              <input name="q" defaultValue={sp.q} placeholder="SKU or style" className={inputCls + " w-56"} />
              <button className="h-10 rounded-xl bg-stone px-4 text-[13px] font-medium">Filter</button>
            </form>
            {rows.length === 0 ? <Empty title="No stock matches" /> : (
              <Table head={["SKU", "Location", "Sellable", "Reserved", "Available", "Quarantine", "Inbound (all)"]}>
                {rows.map((r) => { const s = skuMap.get(r.skuId)!; return (
                  <tr key={`${r.skuId}${r.locationId}`}><td><div className="font-mono text-[12px]">{s.code}</div><div className="text-[12px] text-mute">{s.colorway.style.name} · {s.colorway.name} / {s.size.code}</div></td><td>{locMap.get(r.locationId)?.name ?? "—"}</td><td>{r.sellable}</td><td>{r.reserved || "—"}</td><td className={r.available <= 0 ? "font-medium text-bad" : r.available < 3 ? "font-medium text-warn" : "font-medium"}>{r.available}</td><td>{r.quarantine + r.damaged || "—"}</td><td>{inboundBySku.get(r.skuId) || "—"}</td></tr>
                ); })}
              </Table>
            )}
          </Card>
          <div className="space-y-6">
            {can("inventory:create") && (
              <Card title="Transfer stock">
                <ActionForm action={A.transferAction} className="space-y-3" resetOnSuccess>
                  <input type="hidden" name="idempotencyKey" value={randomUUID()} />
                  <Field label="SKU"><select name="skuId" className={inputCls}>{skus.map((s) => <option key={s.id} value={s.id}>{s.code}</option>)}</select></Field>
                  <div className="grid grid-cols-2 gap-2"><Field label="From"><select name="from" className={inputCls}>{allLocs.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}</select></Field><Field label="To"><select name="to" defaultValue={allLocs[1]?.id} className={inputCls}>{allLocs.map((l) => <option key={l.id} value={l.id}>{l.code}</option>)}</select></Field></div>
                  <Field label="Quantity"><input name="quantity" type="number" min={1} required className={inputCls} /></Field>
                  <Submit variant="secondary">Dispatch transfer</Submit>
                </ActionForm>
              </Card>
            )}
            {can("inventory_adjustment:create") && (
              <Card title="Request adjustment">
                <ActionForm action={A.adjustmentAction} className="space-y-3" resetOnSuccess>
                  <Field label="SKU"><select name="skuId" className={inputCls}>{skus.map((s) => <option key={s.id} value={s.id}>{s.code}</option>)}</select></Field>
                  <Field label="Location"><select name="locationId" className={inputCls}>{allLocs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
                  <Field label="Quantity (+/−)"><input name="quantity" type="number" required className={inputCls} /></Field>
                  <Field label="Reason"><input name="reason" required placeholder="Cycle count, damage…" className={inputCls} /></Field>
                  <Submit variant="secondary">Send for approval</Submit>
                  <p className="text-[11.5px] text-mute">Posts to the ledger only after someone else approves it.</p>
                </ActionForm>
              </Card>
            )}
          </div>
        </div>
      )}

      {view === "Transfers" && (
        <Card>{transfers.length === 0 ? <Empty title="No transfers" /> : (
          <Table head={["Transfer", "SKU", "From", "To", "Qty", "Status", "Dispatched", ""]}>
            {transfers.map((t) => (
              <tr key={t.id}><td className="font-medium">{t.number}</td><td className="font-mono text-[12px]">{skuMap.get(t.skuId)?.code ?? "—"}</td><td>{allLocs.find((l) => l.id === t.fromLocationId)?.code}</td><td>{allLocs.find((l) => l.id === t.toLocationId)?.code}</td><td>{t.quantity}</td><td><Badge tone={t.status === "received" ? "ok" : "info"}>{humanize(t.status)}</Badge></td><td>{dateTime(t.createdAt)}</td>
                <td>{t.status === "in_transit" && can("inventory:edit") && <ActionForm action={A.receiveTransferAction}><input type="hidden" name="id" value={t.id} /><Submit variant="ghost">Receive</Submit></ActionForm>}</td></tr>
            ))}
          </Table>
        )}</Card>
      )}

      {view === "Ledger" && (
        <Card title="Latest 100 movements">
          <Table head={["Posted", "Type", "SKU", "Location", "Condition", "Qty", "Unit cost", "Source"]}>
            {ledger.map((m) => <tr key={m.id}><td>{dateTime(m.postedAt)}</td><td>{humanize(m.type)}</td><td className="font-mono text-[12px]">{m.sku.code}</td><td>{m.location.code}</td><td>{humanize(m.condition)}</td><td className={m.quantity < 0 ? "text-bad" : "text-ok"}>{m.quantity > 0 ? "+" : ""}{m.quantity}</td><td>{money(m.unitCost, m.currency)}</td><td className="text-[12px] text-mute">{m.sourceType ? humanize(m.sourceType) : "—"}{m.reason ? ` · ${m.reason}` : ""}</td></tr>)}
          </Table>
        </Card>
      )}
    </>
  );
}
