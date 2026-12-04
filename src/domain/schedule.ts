// Project scheduling (PRD p.10): cycle prevention, FS dependency forecast propagation,
// baseline preserved, external commitments never auto-shifted.
export interface SchedTask {
  id: string;
  forecastStart: Date;
  forecastEnd: Date;
  durationDays: number;
  isExternalCommitment?: boolean;
}
export interface SchedDep { predecessorId: string; successorId: string; lagDays: number }

const DAY = 86_400_000;
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);

export function wouldCreateCycle(deps: SchedDep[], predecessorId: string, successorId: string) {
  if (predecessorId === successorId) return true;
  // Adding pred→succ creates a cycle if succ can already reach pred.
  const adj = new Map<string, string[]>();
  for (const d of deps) adj.set(d.predecessorId, [...(adj.get(d.predecessorId) ?? []), d.successorId]);
  const stack = [successorId];
  const seen = new Set<string>();
  while (stack.length) {
    const n = stack.pop()!;
    if (n === predecessorId) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    stack.push(...(adj.get(n) ?? []));
  }
  return false;
}

/** Push successors forward when predecessors finish later. Returns changed tasks and blocked external commitments. */
export function propagateForecast(tasks: SchedTask[], deps: SchedDep[]) {
  const byId = new Map(tasks.map((t) => [t.id, { ...t }]));
  const changed = new Set<string>();
  const conflicts: { taskId: string; requiredStart: Date }[] = [];
  // topological order
  const indeg = new Map(tasks.map((t) => [t.id, 0]));
  for (const d of deps) indeg.set(d.successorId, (indeg.get(d.successorId) ?? 0) + 1);
  const q = tasks.filter((t) => (indeg.get(t.id) ?? 0) === 0).map((t) => t.id);
  const order: string[] = [];
  while (q.length) {
    const id = q.shift()!;
    order.push(id);
    for (const d of deps.filter((x) => x.predecessorId === id)) {
      indeg.set(d.successorId, indeg.get(d.successorId)! - 1);
      if (indeg.get(d.successorId) === 0) q.push(d.successorId);
    }
  }
  if (order.length !== tasks.length) throw new Error("Dependency cycle detected");
  for (const id of order) {
    const t = byId.get(id)!;
    const preds = deps.filter((d) => d.successorId === id);
    if (!preds.length) continue;
    const earliest = new Date(Math.max(...preds.map((p) => addDays(byId.get(p.predecessorId)!.forecastEnd, 1 + p.lagDays).getTime())));
    if (earliest > t.forecastStart) {
      if (t.isExternalCommitment) {
        conflicts.push({ taskId: id, requiredStart: earliest });
        continue;
      }
      t.forecastStart = earliest;
      t.forecastEnd = addDays(earliest, Math.max(0, t.durationDays - 1));
      changed.add(id);
    }
  }
  return { tasks: [...byId.values()], changed: [...changed], conflicts };
}

/** Weighted progress by task weight (not arbitrary percentages). */
export function weightedProgress(tasks: { weight: number; status: string }[]) {
  const total = tasks.reduce((a, t) => a + t.weight, 0);
  if (!total) return null;
  return tasks.filter((t) => t.status === "done").reduce((a, t) => a + t.weight, 0) / total;
}
