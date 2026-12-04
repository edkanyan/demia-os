import { withBase } from "@/lib/base";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { collectionReadiness } from "@/server/services/collections";
import { Badge, Card, DemoBadge, Field, Kpi, PageHeader, Progress, Table, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { addStyleToCollectionAction, launchDateAction, submitPlanAction, updateCollectionAction } from "@/app/actions";
import { TaskRow } from "@/components/task-row";
import { D, sum } from "@/lib/money";
import { money, date, humanize, num, pct } from "@/lib/format";

const Check = ({ ok, label }: { ok: boolean; label: string }) => <span title={label} className={ok ? "text-ok" : "text-faint"}>{ok ? "●" : "○"}<span className="sr-only">{label} {ok ? "done" : "missing"}</span></span>;

export default async function CollectionPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("collection:read")) return <Restricted what="Collections" />;
  const { id } = await params;
  const c = await prisma.collection.findFirst({ where: { id, organizationId: actor.organizationId }, include: { season: true, planSnapshots: { orderBy: { version: "desc" } }, projects: { include: { tasks: { orderBy: { forecastEnd: "asc" } } } }, styles: { include: { style: { include: { colorways: { include: { skus: { include: { prices: { where: { effectiveTo: null } } } } } }, costVersions: { where: { isLocked: true }, orderBy: { version: "desc" }, take: 1 } } } } } } });
  if (!c) notFound();
  const r = await collectionReadiness(actor.organizationId, c.id);
  const others = await prisma.style.findMany({ where: { organizationId: actor.organizationId, collections: { none: { collectionId: c.id } }, status: { not: "ARCHIVED" } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
  const plan = c.styles.map(({ style, plannedUnits }) => {
    const prices = style.colorways.flatMap((cw) => cw.skus.flatMap((s) => s.prices.map((p) => D(p.amount))));
    const price = prices.length ? prices.reduce((a, b) => (a.gt(b) ? a : b)) : null;
    const cost = style.costVersions[0] ? D(style.costVersions[0].landedCost) : null;
    return { style, plannedUnits, price, cost, revenue: price ? price.times(plannedUnits) : D(0), cogs: cost ? cost.times(plannedUnits) : null };
  });
  const plannedRevenue = sum(plan.map((p) => p.revenue));
  const plannedCogs = plan.every((p) => p.cogs) ? sum(plan.map((p) => p.cogs!)) : null;
  const plannedMargin = plannedCogs && plannedRevenue.gt(0) ? plannedRevenue.minus(plannedCogs).div(plannedRevenue) : null;
  const tasks = c.projects.flatMap((p) => p.tasks);
  const pendingPlan = await prisma.approvalRequest.findFirst({ where: { organizationId: actor.organizationId, targetId: c.id, status: "PENDING" } });
  const canEdit = actor.permissions.has("collection:edit");
  return (
    <>
      <PageHeader eyebrow={<>{c.season.label} · {c.code} {c.isDemo && <DemoBadge />}</>} title={c.name} subtitle={c.narrative ?? undefined}
        actions={<>
          <Badge tone="ink" dot={false}>{humanize(c.status)} · v{c.version}</Badge>
          <Badge tone={r.scheduleRisk === "at_risk" ? "bad" : r.scheduleRisk === "watch" ? "warn" : "ok"}>{r.scheduleRisk === "at_risk" ? "Launch at risk" : r.scheduleRisk === "watch" ? "Watch" : "On track"}</Badge>
          {actor.permissions.has("collection:submit") && !pendingPlan && c.status === "DRAFT" && <ActionForm action={submitPlanAction}><input type="hidden" name="id" value={c.id} /><Submit>Submit plan for approval</Submit></ActionForm>}
          {pendingPlan && <Link href={`/approvals?focus=${pendingPlan.id}`} className="text-[13px] text-mute underline">Plan approval pending</Link>}
        </>} />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label="Readiness" value={pct(r.overall, 0)} sub={`${r.styles.filter((s) => s.score === 1).length} of ${r.styles.length} styles fully ready`} />
        <Kpi label="Planned revenue" value={money(plannedRevenue, c.currency, { compact: true })} sub={c.targetRevenue ? `Target ${money(c.targetRevenue, c.currency, { compact: true })}` : "No target set"} tone={c.targetRevenue && plannedRevenue.lt(D(c.targetRevenue)) ? "bad" : "neutral"} />
        <Kpi label="Planned margin" value={pct(plannedMargin)} sub={plannedMargin === null ? "Needs locked costs on every style" : c.targetMarginPct ? `Target ${pct(D(c.targetMarginPct))}` : "Locked landed cost × planned units"} />
        <Kpi label="Launch" value={date(c.targetLaunchDate)} sub={r.slackDays === null ? "No milestone plan" : r.slackDays < 0 ? `${-r.slackDays} days short` : `${r.slackDays} days slack`} tone={r.slackDays !== null && r.slackDays < 0 ? "bad" : "neutral"} />
      </div>

      <Card title="Line plan" className="mt-6" action={<span className="text-[12px] text-mute">● done ○ missing — tech pack · sample · costing · SKUs · price</span>}>
        <Table head={["Style", "Readiness", "Checks", "Planned units", "Price", "Landed cost", "Planned revenue"]}>
          {plan.map(({ style, plannedUnits, price, cost, revenue }) => {
            const rr = r.styles.find((x) => x.styleId === style.id)!;
            return (
              <tr key={style.id}>
                <td><Link href={`/products/${style.id}`} className="flex items-center gap-3 hover:underline"><span className="relative h-11 w-9 shrink-0 overflow-hidden rounded-md bg-stone">{style.imageUrl && <Image src={withBase(style.imageUrl)} alt="" fill sizes="40px" className="object-cover object-top" />}</span><span><span className="block font-medium">{style.name}</span><span className="text-[12px] text-mute">{style.code}</span></span></Link></td>
                <td className="w-40"><Progress value={rr.score} /></td>
                <td className="space-x-1 tracking-widest"><Check ok={rr.checks.techPack} label="Tech pack" /><Check ok={rr.checks.sample} label="Sample" /><Check ok={rr.checks.costing} label="Costing" /><Check ok={rr.checks.skus} label="SKUs" /><Check ok={rr.checks.price} label="Price" /></td>
                <td>{num(plannedUnits)}</td>
                <td>{price ? money(price, c.currency) : "—"}</td>
                <td>{cost ? money(cost, c.currency) : "—"}</td>
                <td>{money(revenue, c.currency)}</td>
              </tr>
            );
          })}
        </Table>
        {canEdit && others.length > 0 && (
          <ActionForm action={addStyleToCollectionAction} className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-5">
            <input type="hidden" name="collectionId" value={c.id} />
            <div className="min-w-64 flex-1"><Field label="Add existing style (keeps its product ID)"><select name="styleId" className={inputCls}>{others.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}</select></Field></div>
            <div className="w-36"><Field label="Planned units"><input name="plannedUnits" type="number" min={0} defaultValue={100} className={inputCls} /></Field></div>
            <Submit variant="secondary">Add style</Submit>
            <Link href={`/products/new?collectionId=${c.id}`} className="h-9 self-end text-[13px] leading-9 text-mute underline">or create a new style</Link>
          </ActionForm>
        )}
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Milestones" className="xl:col-span-2" action={c.projects[0] && <Link href={`/projects/${c.projects[0].id}`} className="text-[12.5px] text-mute hover:text-ink">Open project →</Link>}>
          <ul className="divide-y divide-line">{tasks.map((t) => <TaskRow key={t.id} t={t} canEdit={actor.permissions.has("project:edit")} />)}</ul>
        </Card>
        <div className="space-y-6">
          {canEdit && !["CLOSED", "ARCHIVED"].includes(c.status) && (
            <Card title="Edit collection">
              <ActionForm action={updateCollectionAction} className="space-y-3">
                <input type="hidden" name="id" value={c.id} />
                <Field label="Name"><input name="name" required defaultValue={c.name} className={inputCls} /></Field>
                <Field label="Story"><textarea name="narrative" rows={3} defaultValue={c.narrative ?? ""} className={inputCls + " h-auto py-2"} /></Field>
                <Field label={`Budget (${c.currency})`}><input name="budget" inputMode="decimal" defaultValue={c.budget?.toString() ?? ""} className={inputCls} /></Field>
                <Field label={`Target revenue (${c.currency})`}><input name="targetRevenue" inputMode="decimal" defaultValue={c.targetRevenue?.toString() ?? ""} className={inputCls} /></Field>
                <Field label="Target margin (%)"><input name="targetMarginPct" inputMode="decimal" defaultValue={c.targetMarginPct ? D(c.targetMarginPct).times(100).toString() : ""} className={inputCls} /></Field>
                <p className="text-[11.5px] text-mute">Changing budget, revenue or margin creates a new plan version and withdraws pending plan approvals.</p>
                <Submit>Save changes</Submit>
              </ActionForm>
            </Card>
          )}
          {canEdit && (
            <Card title="Change launch date">
              <ActionForm action={launchDateAction} className="space-y-3">
                <input type="hidden" name="id" value={c.id} />
                <Field label="New launch date"><input type="date" name="date" required className={inputCls} /></Field>
                <Field label="Reason (audited)"><input name="reason" required className={inputCls} /></Field>
                <Submit variant="secondary">Move launch</Submit>
              </ActionForm>
            </Card>
          )}
          <Card title="Approved plan versions">
            {c.planSnapshots.length === 0 ? <p className="text-[13px] text-mute">No approved plan yet. Approving freezes a snapshot; later changes create a new version.</p> : (
              <ul className="space-y-2 text-[13px]">{c.planSnapshots.map((s) => <li key={s.id} className="flex justify-between"><span>Version {s.version}</span><span className="text-mute">{date(s.approvedAt)}</span></li>)}</ul>
            )}
          </Card>
          <Card title="Budget">
            <dl className="space-y-2 text-[13px]">
              <div className="flex justify-between"><dt className="text-mute">Collection budget</dt><dd>{money(c.budget, c.currency)}</dd></div>
              <div className="flex justify-between"><dt className="text-mute">Planned COGS</dt><dd>{plannedCogs ? money(plannedCogs, c.currency) : "N/A"}</dd></div>
              <div className="flex justify-between"><dt className="text-mute">Remaining</dt><dd>{c.budget && plannedCogs ? money(D(c.budget).minus(plannedCogs), c.currency) : "N/A"}</dd></div>
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
