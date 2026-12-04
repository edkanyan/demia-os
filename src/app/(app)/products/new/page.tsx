import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Card, Field, PageHeader, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createStyleAction } from "@/app/actions";

export const metadata = { title: "New style" };
export default async function NewStyle({ searchParams }: { searchParams: Promise<{ collectionId?: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("style:create")) return <Restricted what="Creating styles" />;
  const sp = await searchParams;
  const [cats, scales, cols] = await Promise.all([
    prisma.category.findMany({ where: { organizationId: actor.organizationId }, orderBy: { name: "asc" } }),
    prisma.sizeScale.findMany({ where: { organizationId: actor.organizationId }, include: { sizes: { orderBy: { sortOrder: "asc" } } } }),
    prisma.collection.findMany({ where: { organizationId: actor.organizationId, status: { notIn: ["CLOSED", "ARCHIVED"] } }, orderBy: { code: "asc" } }),
  ]);
  return (
    <>
      <PageHeader eyebrow="Products & design" title="New style" subtitle="SKUs are generated from colorways × sizes with unique codes. Duplicate codes are rejected." />
      <Card>
        <ActionForm action={createStyleAction} className="grid gap-4 sm:grid-cols-2">
          <Field label="Style code" hint="e.g. DM-TP-120"><input name="code" required className={inputCls} /></Field>
          <Field label="Name"><input name="name" required className={inputCls} /></Field>
          <Field label="Category"><select name="categoryId" className={inputCls}><option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Size scale"><select name="sizeScaleId" required className={inputCls}>{scales.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.sizes.map((z) => z.code).join(" · ")})</option>)}</select></Field>
          <fieldset className="sm:col-span-2"><legend className="mb-1.5 text-[12.5px] font-medium text-ink-2">Sizes to generate</legend>
            <div className="flex flex-wrap gap-2">{[...new Set(scales.flatMap((s) => s.sizes.map((z) => z.code)))].map((code) => <label key={code} className="flex items-center gap-1.5 rounded-full bg-stone px-3 py-1.5 text-[13px]"><input type="checkbox" name="sizes" value={code} defaultChecked /> {code}</label>)}</div>
            <p className="mt-1 text-[11.5px] text-mute">Only sizes in the chosen scale are used.</p>
          </fieldset>
          <div className="sm:col-span-2"><Field label="Colorways" hint="Comma separated CODE:Name, e.g. BLK:Black, IVR:Ivory"><input name="colorways" required placeholder="BLK:Black, IVR:Ivory" className={inputCls} /></Field></div>
          <Field label={`Retail price (${actor.baseCurrency})`}><input name="price" inputMode="decimal" className={inputCls} /></Field>
          <Field label="Add to collection"><select name="collectionId" defaultValue={sp.collectionId ?? ""} className={inputCls}><option value="">—</option>{cols.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Planned units"><input name="plannedUnits" type="number" min={0} defaultValue={0} className={inputCls} /></Field>
          <div className="sm:col-span-2"><Field label="Description"><textarea name="description" rows={3} className={inputCls + " h-auto py-2"} /></Field></div>
          <div className="sm:col-span-2"><Submit>Create style & SKUs</Submit></div>
        </ActionForm>
      </Card>
    </>
  );
}
