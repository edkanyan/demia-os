import { Badge, inputCls } from "./ui";
import { ActionForm, Submit } from "./action-form";
import { completeTaskAction, rescheduleAction } from "@/app/actions";
import { date } from "@/lib/format";

type T = { id: string; title: string; status: string; isMilestone: boolean; isExternalCommitment: boolean; baselineEnd: Date | null; forecastEnd: Date; actualEnd: Date | null; blockerReason: string | null };
export function TaskRow({ t, canEdit }: { t: T; canEdit: boolean }) {
  const late = t.status !== "done" && t.forecastEnd < new Date();
  const slip = t.baselineEnd ? Math.round((t.forecastEnd.getTime() - t.baselineEnd.getTime()) / 86400000) : 0;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[14px] font-medium">{t.isMilestone && <span aria-hidden>◆</span>}{t.title}{t.isExternalCommitment && <Badge tone="info" dot={false}>External date</Badge>}</div>
          <div className="text-[12px] text-mute">Baseline {date(t.baselineEnd)} · forecast {date(t.forecastEnd)}{slip ? ` (${slip > 0 ? "+" : ""}${slip}d)` : ""}{t.actualEnd ? ` · done ${date(t.actualEnd)}` : ""}{t.blockerReason ? ` · ${t.blockerReason}` : ""}</div>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={t.status === "done" ? "ok" : late ? "bad" : t.status === "blocked" ? "warn" : "neutral"}>{t.status === "done" ? "Done" : late ? "Overdue" : t.status === "blocked" ? "Blocked" : t.status === "in_progress" ? "In progress" : "To do"}</Badge>
          {canEdit && t.status !== "done" && (
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-full px-2 text-[13px] text-mute hover:bg-stone">•••</summary>
              <div className="absolute right-0 z-20 mt-2 w-72 rounded-2xl bg-paper p-4 shadow-[var(--shadow-pop)] ring-1 ring-black/5">
                <ActionForm action={rescheduleAction} className="space-y-2">
                  <input type="hidden" name="id" value={t.id} />
                  <input type="date" name="date" required className={inputCls} aria-label="New forecast end" />
                  <input name="reason" placeholder="Reason" className={inputCls} />
                  <Submit variant="secondary">Reschedule & propagate</Submit>
                </ActionForm>
                <ActionForm action={completeTaskAction} className="mt-3 border-t border-line pt-3"><input type="hidden" name="id" value={t.id} /><Submit>Mark done</Submit></ActionForm>
              </div>
            </details>
          )}
        </div>
      </div>
    </li>
  );
}
