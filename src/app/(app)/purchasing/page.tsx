import Link from "next/link";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { poScope } from "@/server/services/procurement";
import { Badge, ButtonLink, Card, DemoBadge, Empty, Kpi, PageHeader, Segmented, Table, Restricted } from "@/components/ui";
import { D, sum } from "@/lib/money";
import { money, date, humanize, num } from "@/lib/format";
import { SupplierForm } from "@/components/master-forms";

export const metadata = { title: "Purchasing & production" };
const poTone = (s: string) => (["RECEIVED", "CLOSED"].includes(s) ? "ok" : s === "CANCELLED" ? "bad" : ["SUBMITTED", "DRAFT"].includes(s) ? "warn" : "info") as "ok";

export default async function Purchasing({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("purchase_order:read")) return <Restricted what="Purchasing" />;
  const view = (await searchParams).view === "production" ? "Production" : (await searchParams).view === "suppliers" ? "Suppliers" : "Purchase orders";
  const pos = await prisma.purchaseOrder.findMany({ where: poScope(actor), orderBy: { createdAt: "desc" }, include: { supplier: true, lines: true, payments: true } });
  const prods = await prisma.productionOrder.findMany({ where: { organizationId: actor.organizationId, ...(actor.supplierScope ? { purchaseOrderId: { in: pos.map((p) => p.id) } } : {}) }, orderBy: { forecastShipDate: "asc" } });
  const suppliers = await prisma.supplier.findMany({ where: { organizationId: actor.organizationId, ...(actor.supplierScope ? { id: { in: actor.supplierScope } } : {}) }, orderBy: { legalName: "asc" }, include: { purchaseOrders: { include: { lines: true } } } });
  const open = (l: { quantity: number; receivedQty: number; rejectedQty: number; cancelledQty: number }) => l.quantity - l.receivedQty - l.rejectedQty - l.cancelledQty;
  const active = pos.filter((p) => ["APPROVED", "SENT", "ACKNOWLEDGED", "PARTIALLY_RECEIVED"].includes(p.status));
  const commitments = sum(active.flatMap((p) => p.lines.map((l) => D(l.unitPrice).times(open(l)))));
  const unpaid = sum(pos.flatMap((p) => p.payments.filter((x) => !x.paidAt && p.status !== "CANCELLED" && !["DRAFT", "SUBMITTED"].includes(p.status)).map((x) => D(x.amount))));
  const late = prods.filter((p) => p.forecastShipDate > p.plannedShipDate && !["RECEIVED", "CANCELLED"].includes(p.stage));
  const poById = new Map(pos.map((p) => [p.id, p]));
  return (
    <>
      <PageHeader eyebrow="Operations" title="Purchasing & production" subtitle="Approved POs become commitments, payment schedules and production orders. Receipts update stock, landed cost and the PO in one transaction." actions={<>{actor.permissions.has("purchase_order:create") && <ButtonLink variant="primary" href="/purchasing/new">New purchase order</ButtonLink>}</>} />
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label="Open commitments" value={money(commitments, actor.baseCurrency, { compact: true })} sub={`${active.length} active POs`} />
        <Kpi label="Unpaid scheduled payments" value={money(unpaid, actor.baseCurrency, { compact: true })} sub="Deposits and balances not yet paid" />
        <Kpi label="Open units inbound" value={num(active.reduce((a, p) => a + p.lines.reduce((b, l) => b + open(l), 0), 0))} sub="Ordered − received − rejected − cancelled" />
        <Kpi label="Delayed production" value={String(late.length)} sub={late.length ? `Worst: ${Math.max(...late.map((p) => Math.round((+p.forecastShipDate - +p.plannedShipDate) / 86400000)))} days` : "Nothing delayed"} tone={late.length ? "bad" : "ok"} />
      </div>
      <div className="mb-4"><Segmented active={view} items={[{ href: "/purchasing", label: "Purchase orders" }, { href: "/purchasing?view=production", label: "Production" }, { href: "/purchasing?view=suppliers", label: "Suppliers" }]} /></div>
      {view === "Purchase orders" && (pos.length === 0 ? <Empty title="No purchase orders" /> : (
        <Card>
          <Table head={["PO", "Supplier", "Status", "Ordered", "Due", "Units", "Received", "Value"]}>
            {pos.map((p) => {
              const units = p.lines.reduce((a, l) => a + l.quantity, 0);
              return (
                <tr key={p.id}>
                  <td><Link href={`/purchasing/${p.id}`} className="font-medium hover:underline">{p.number}</Link> {p.isDemo && <DemoBadge />}</td>
                  <td>{p.supplier.legalName}</td>
                  <td><Badge tone={poTone(p.status)}>{humanize(p.status)}</Badge></td>
                  <td>{date(p.orderDate)}</td><td>{date(p.dueDate)}</td>
                  <td>{num(units)}</td><td>{num(p.lines.reduce((a, l) => a + l.receivedQty, 0))}</td>
                  <td>{money(sum(p.lines.map((l) => D(l.unitPrice).times(l.quantity))), p.currency)}</td>
                </tr>
              );
            })}
          </Table>
        </Card>
      ))}
      {view === "Production" && (prods.length === 0 ? <Empty title="No production orders" /> : (
        <Card>
          <Table head={["Order", "PO", "Stage", "Planned ship", "Forecast ship", "Delay"]}>
            {prods.map((m) => { const d = Math.round((+m.forecastShipDate - +m.plannedShipDate) / 86400000); return (
              <tr key={m.id}><td className="font-medium">{m.number}</td><td><Link href={`/purchasing/${m.purchaseOrderId}`} className="hover:underline">{poById.get(m.purchaseOrderId)?.number}</Link></td><td><Badge tone={m.stage === "RECEIVED" ? "ok" : "info"}>{humanize(m.stage)}</Badge></td><td>{date(m.plannedShipDate)}</td><td>{date(m.forecastShipDate)}</td><td>{d > 0 ? <Badge tone="bad">+{d} days</Badge> : <span className="text-mute">On time</span>}</td></tr>
            ); })}
          </Table>
        </Card>
      ))}
      {view === "Suppliers" && actor.permissions.has("supplier:create") && <Card title="New supplier" className="mb-6"><SupplierForm currency={actor.baseCurrency} /></Card>}
      {view === "Suppliers" && (
        <Card>
          <Table head={["Supplier", "Country", "Capabilities", "MOQ", "Lead time", "Terms", "On-time lines"]}>
            {suppliers.map((s) => {
              const due = s.purchaseOrders.filter((p) => p.dueDate < new Date()).flatMap((p) => p.lines);
              const onTime = due.filter((l) => open(l) === 0).length;
              return <tr key={s.id}><td className="font-medium">{s.legalName} {s.isDemo && <DemoBadge />}<div className="text-[12px] font-normal text-mute">{s.code}{!s.isActive && " · inactive"}</div>{actor.permissions.has("supplier:edit") && <details className="mt-2 text-[12.5px] font-normal"><summary className="cursor-pointer text-mute underline">Edit</summary><div className="mt-3 w-[min(80vw,900px)]"><SupplierForm s={s} currency={actor.baseCurrency} /></div></details>}</td><td>{s.country ?? "—"}</td><td className="text-[12.5px]">{s.capabilities.join(", ")}</td><td>{s.moqUnits ?? "—"}</td><td>{s.leadTimeDays ? `${s.leadTimeDays}d` : "—"}</td><td className="text-[12.5px]">{s.paymentTerms ?? "—"}</td><td>{due.length ? `${onTime}/${due.length}` : "N/A"}</td></tr>;
            })}
          </Table>
        </Card>
      )}
    </>
  );
}
