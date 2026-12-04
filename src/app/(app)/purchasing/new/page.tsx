import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Card, Empty, Field, PageHeader, Table, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createPoAction } from "@/app/actions";

export const metadata = { title: "New purchase order" };
export default async function NewPo() {
  const actor = await requireActor();
  if (!actor.permissions.has("purchase_order:create")) return <Restricted what="Creating purchase orders" />;
  const [suppliers, styles] = await Promise.all([
    prisma.supplier.findMany({ where: { organizationId: actor.organizationId, isActive: true }, orderBy: { legalName: "asc" } }),
    prisma.style.findMany({ where: { organizationId: actor.organizationId, techPacks: { some: { status: "APPROVED" } } }, orderBy: { code: "asc" }, include: { costVersions: { where: { isLocked: true }, orderBy: { version: "desc" }, take: 1 }, colorways: { include: { skus: { include: { size: true }, orderBy: { code: "asc" } } } } } }),
  ]);
  const due = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  return (
    <>
      <PageHeader eyebrow="Purchasing" title="New purchase order" subtitle="Only styles with an approved tech pack can be ordered. Enter quantities for the SKUs you need; rows left at 0 are ignored. MOQ is checked on submission." />
      {styles.length === 0 ? <Empty title="No orderable styles">Approve a tech pack first.</Empty> : (
        <ActionForm action={createPoAction} className="space-y-6">
          <Card className="grid gap-4 sm:grid-cols-3">
            <Field label="Supplier"><select name="supplierId" required className={inputCls}>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.legalName}{s.moqUnits ? ` · MOQ ${s.moqUnits}` : ""}</option>)}</select></Field>
            <Field label="Due date"><input type="date" name="dueDate" defaultValue={due} required className={inputCls} /></Field>
            <Field label="MOQ exception reason" hint="Only if total units fall below MOQ"><input name="moqExceptionReason" className={inputCls} /></Field>
          </Card>
          {styles.map((s) => (
            <Card key={s.id} title={`${s.code} — ${s.name}`} action={<span className="text-[12px] text-mute">{s.costVersions[0] ? `Locked factory price ${s.costVersions[0].factoryPrice.toString()}` : "No locked cost — enter price"}</span>}>
              <Table head={["SKU", "Size", "Quantity", `Unit price (${actor.baseCurrency})`]}>
                {s.colorways.flatMap((cw) => cw.skus.map((k) => (
                  <tr key={k.id}><td className="font-mono text-[12px]">{k.code}<input type="hidden" name="skuId" value={k.id} /></td><td>{cw.name} / {k.size.code}</td>
                    <td className="w-32"><input name="qty" type="number" min={0} defaultValue={0} className={inputCls} aria-label={`Quantity ${k.code}`} /></td>
                    <td className="w-40"><input name="unitPrice" inputMode="decimal" defaultValue={s.costVersions[0]?.factoryPrice.toString() ?? "0"} className={inputCls} aria-label={`Unit price ${k.code}`} /></td></tr>
                )))}
              </Table>
            </Card>
          ))}
          <Field label="Notes"><textarea name="notes" rows={2} className={inputCls + " h-auto py-2"} /></Field>
          <Submit>Create draft PO</Submit>
        </ActionForm>
      )}
    </>
  );
}
