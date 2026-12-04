import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Badge, Card, Empty, Field, PageHeader, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createDecisionAction, decisionOutcomeAction } from "@/app/actions";
import { date } from "@/lib/format";

export const metadata = { title: "Decision journal" };
export default async function Decisions() {
  const actor = await requireActor();
  if (!actor.permissions.has("decision:read")) return <Restricted what="The decision journal" />;
  const list = await prisma.decision.findMany({ where: { organizationId: actor.organizationId }, orderBy: { createdAt: "desc" } });
  const users = new Map((await prisma.user.findMany({ where: { id: { in: list.map((d) => d.ownerId) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const today = new Date();
  return (
    <>
      <PageHeader eyebrow="Executive" title="Decision journal" subtitle="Record what was decided, why, the expected result and when to check. On the review date, record what actually happened — so the next decision is better informed." />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          {list.length === 0 && <Empty title="No decisions recorded yet" />}
          {list.map((d) => {
            const due = d.reviewDate && d.reviewDate <= today && !d.actualOutcome;
            return (
              <Card key={d.id}>
                <div className="flex flex-wrap items-center gap-2">{d.actualOutcome ? <Badge tone="ok">Reviewed</Badge> : due ? <Badge tone="warn">Review due</Badge> : <Badge>Open</Badge>}<span className="text-[12px] text-mute">{users.get(d.ownerId)} · {date(d.createdAt)}{d.reviewDate ? ` · review ${date(d.reviewDate)}` : ""}</span></div>
                <h3 className="mt-2 text-[17px] font-semibold tracking-[-0.01em]">{d.title}</h3>
                <dl className="mt-3 grid gap-3 text-[13px] sm:grid-cols-2">
                  <div><dt className="text-mute">Hypothesis</dt><dd>{d.hypothesis}</dd></div>
                  <div><dt className="text-mute">Action</dt><dd>{d.selectedAction}</dd></div>
                  {d.alternatives && <div><dt className="text-mute">Alternatives considered</dt><dd>{d.alternatives}</dd></div>}
                  {(d.baseline || d.target) && <div><dt className="text-mute">Baseline → target</dt><dd>{d.baseline ?? "—"} → {d.target ?? "—"}</dd></div>}
                  {d.actualOutcome && <div><dt className="text-mute">Actual outcome</dt><dd>{d.actualOutcome}</dd></div>}
                  {d.retrospective && <div><dt className="text-mute">What we learned</dt><dd>{d.retrospective}</dd></div>}
                </dl>
                {!d.actualOutcome && actor.permissions.has("decision:edit") && (
                  <details className="mt-4"><summary className="cursor-pointer text-[13px] text-mute">Record outcome</summary>
                    <ActionForm action={decisionOutcomeAction} className="mt-3 space-y-2"><input type="hidden" name="id" value={d.id} /><textarea name="actualOutcome" required rows={2} placeholder="What actually happened (with numbers)" className={inputCls + " h-auto py-2"} /><textarea name="retrospective" rows={2} placeholder="What we would do differently" className={inputCls + " h-auto py-2"} /><Submit variant="secondary">Save outcome</Submit></ActionForm>
                  </details>
                )}
              </Card>
            );
          })}
        </div>
        {actor.permissions.has("decision:create") && (
          <Card title="New decision">
            <ActionForm action={createDecisionAction} className="space-y-3" resetOnSuccess>
              <Field label="Decision"><input name="title" required className={inputCls} /></Field>
              <Field label="Hypothesis — why we expect it to work"><textarea name="hypothesis" required rows={3} className={inputCls + " h-auto py-2"} /></Field>
              <Field label="Action taken"><textarea name="selectedAction" required rows={2} className={inputCls + " h-auto py-2"} /></Field>
              <Field label="Alternatives considered"><textarea name="alternatives" rows={2} className={inputCls + " h-auto py-2"} /></Field>
              <div className="grid grid-cols-2 gap-2"><Field label="Baseline"><input name="baseline" className={inputCls} /></Field><Field label="Target"><input name="target" className={inputCls} /></Field></div>
              <Field label="Review on"><input type="date" name="reviewDate" className={inputCls} /></Field>
              <Submit>Record decision</Submit>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
