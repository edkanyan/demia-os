import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Card, Field, PageHeader, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createCollectionAction, createSeasonAction } from "@/app/actions";

export const metadata = { title: "New collection" };
export default async function NewCollection() {
  const actor = await requireActor();
  if (!actor.permissions.has("collection:create")) return <Restricted what="Creating collections" />;
  const seasons = await prisma.season.findMany({ where: { organizationId: actor.organizationId }, orderBy: { startDate: "desc" } });
  return (
    <>
      <PageHeader eyebrow="Collections" title="New collection" subtitle="Creating a collection also creates its milestone plan (design freeze → launch) back-scheduled from the launch date." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Collection" className="lg:col-span-2">
          <ActionForm action={createCollectionAction} className="grid gap-4 sm:grid-cols-2">
            <Field label="Season"><select name="seasonId" required className={inputCls}>{seasons.map((s) => <option key={s.id} value={s.id}>{s.label} ({s.code})</option>)}</select></Field>
            <Field label="Type"><select name="type" className={inputCls}><option value="main">Main</option><option value="capsule">Capsule</option><option value="drop">Drop</option><option value="collaboration">Collaboration</option></select></Field>
            <Field label="Code" hint="Letters, digits, dashes. e.g. SS27-CAP"><input name="code" required className={inputCls} /></Field>
            <Field label="Name"><input name="name" required className={inputCls} /></Field>
            <Field label="Target launch date"><input type="date" name="targetLaunchDate" required className={inputCls} /></Field>
            <Field label={`Budget (${actor.baseCurrency})`}><input name="budget" inputMode="decimal" className={inputCls} /></Field>
            <Field label={`Target revenue (${actor.baseCurrency})`}><input name="targetRevenue" inputMode="decimal" className={inputCls} /></Field>
            <Field label="Target gross margin %"><input name="targetMarginPct" inputMode="decimal" placeholder="65" className={inputCls} /></Field>
            <div className="sm:col-span-2"><Field label="Narrative"><textarea name="narrative" rows={4} className={inputCls + " h-auto py-2"} /></Field></div>
            <div className="sm:col-span-2"><Submit>Create collection</Submit></div>
          </ActionForm>
        </Card>
        <Card title="New season">
          <ActionForm action={createSeasonAction} className="space-y-3" resetOnSuccess>
            <Field label="Code"><input name="code" required placeholder="FW27" className={inputCls} /></Field>
            <Field label="Label"><input name="label" required placeholder="Autumn–Winter 2027" className={inputCls} /></Field>
            <Field label="Start"><input type="date" name="startDate" required className={inputCls} /></Field>
            <Field label="End"><input type="date" name="endDate" required className={inputCls} /></Field>
            <Submit variant="secondary">Create season</Submit>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
