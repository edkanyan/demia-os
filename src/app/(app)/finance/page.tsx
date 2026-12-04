import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { cashForecast, cashPosition, managementPnl, openCommitments } from "@/server/services/finance";
import { Badge, Card, Kpi, PageHeader, Segmented, Table } from "@/components/ui";
import { BarChart } from "@/components/charts";
import * as K from "@/domain/kpi";
import { D, sum } from "@/lib/money";
import { money, date, humanize, pct } from "@/lib/format";

export const metadata = { title: "Finance & cash" };
export default async function Finance({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const actor = await requireActor();
  if (!actor.permissions.has("finance:read")) return <PageHeader eyebrow="Finance" title="Restricted" subtitle="Your role does not include finance access. Ask an administrator if you need it." />;
  const p = (await searchParams).p;
  const days = p === "90" ? 90 : p === "365" ? 365 : 30;
  const to = new Date(), from = new Date(to.getTime() - days * 86400000);
  const cur = actor.baseCurrency;
  const [pnl, cash, fc, commit, budget, accounts, txs] = await Promise.all([
    managementPnl(actor, { from, to }),
    cashPosition(actor.organizationId),
    actor.permissions.has("cash:read") ? cashForecast(actor) : null,
    openCommitments(actor.organizationId),
    prisma.budgetVersion.findFirst({ where: { organizationId: actor.organizationId, status: "approved" }, orderBy: { createdAt: "desc" }, include: { lines: true } }),
    prisma.cashAccount.findMany({ where: { organizationId: actor.organizationId } }),
    prisma.cashTransaction.findMany({ where: { organizationId: actor.organizationId }, orderBy: { postedDate: "desc" }, take: 12 }),
  ]);
  const bActual = budget ? await prisma.expense.findMany({ where: { organizationId: actor.organizationId, date: { gte: budget.periodStart, lte: budget.periodEnd } } }) : [];
  const rows: [string, D, boolean?][] = [
    ["Gross sales", pnl.grossSales], ["Discounts", pnl.discounts.neg()], ["Returns", pnl.returns.neg()], ["Net sales", pnl.netSales, true],
    ["Cost of goods sold", pnl.cogs.neg()], ["Gross profit", pnl.grossProfit, true], ["Channel fees", pnl.channelFees.neg()], ["Variable selling expenses", pnl.variableExpenses.neg()],
    ["Contribution", pnl.contribution, true], ["Operating expenses", pnl.operatingExpenses.neg()], ["Operating profit", pnl.operatingProfit, true],
  ];
  type D = ReturnType<typeof sum>;
  return (
    <>
      <PageHeader eyebrow="Commerce & finance" title="Finance & cash" subtitle={<>Management accounts — not statutory. Calculation version {pnl.calcVersion}. Every line traces to orders, receipts, expenses or cash records.</>} actions={<Segmented active={`${days}D`} items={[{ href: "/finance", label: "30D" }, { href: "/finance?p=90", label: "90D" }, { href: "/finance?p=365", label: "365D" }]} />} />
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label="Cash today" value={money(cash, cur, { compact: true })} sub={`${accounts.length} account${accounts.length === 1 ? "" : "s"}`} />
        <Kpi label="13-week trough" value={fc ? money(fc.trough.closing, cur, { compact: true }) : "Restricted"} sub={fc ? `Week ${fc.trough.week + 1} · forecast` : undefined} tone={fc && fc.trough.closing.lt(0) ? "bad" : "neutral"} status={<Badge tone="info" dot={false}>Forecast</Badge>} />
        <Kpi label="Open PO commitments" value={money(commit, cur, { compact: true })} sub="Not yet received" />
        <Kpi label={`Gross margin · ${days}d`} value={pct(pnl.grossMargin)} sub={`AOV ${money(pnl.aov, cur)} · ${pnl.orders} orders`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[420px_1fr]">
        <Card title="Management P&L" action={<span className="text-[12px] text-mute">{date(from)} – {date(to)}</span>}>
          <dl className="text-[13.5px] tabular">
            {rows.map(([l, v, strong]) => <div key={l} className={`flex justify-between py-1.5 ${strong ? "border-t border-line font-semibold" : "text-ink-2"}`}><dt>{l}</dt><dd className={v.lt(0) && strong ? "text-bad" : ""}>{money(v, cur)}</dd></div>)}
          </dl>
          <p className="mt-3 text-[11.5px] text-mute">Tax collected ({money(pnl.taxCollected, cur)}) is excluded from sales. Variable costs are counted once, in contribution. {pnl.salesLines} sales lines · {pnl.expenseLines} expense records.</p>
        </Card>
        {fc && (
          <Card title="13-week cash projection" action={<Badge tone="info" dot={false}>Forecast</Badge>}>
            <BarChart title="Projected closing cash by week" zeroLine data={fc.weeks.map((w) => ({ label: `W${w.week + 1}`, value: w.closing.toNumber(), display: money(w.closing, cur) }))} format={(n) => money(n, cur, { compact: true })} />
            <Table className="mt-4" head={["Week", "Opening", "Receipts", "Payments", "Closing"]}>
              {fc.weeks.map((w) => <tr key={w.week}><td>W{w.week + 1} · {date(new Date(fc.asOf.getTime() + w.week * 7 * 86400000))}</td><td>{money(w.opening, cur)}</td><td className="text-ok">{money(w.receipts, cur)}</td><td>{money(w.payments.neg(), cur)}</td><td className={w.closing.lt(0) ? "font-semibold text-bad" : "font-medium"}>{money(w.closing, cur)}</td></tr>)}
            </Table>
            <ul className="mt-3 list-disc pl-5 text-[12px] text-mute">{fc.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
            <details className="mt-3 text-[12.5px]"><summary className="cursor-pointer text-mute">Committed payments ({fc.flows.filter((f) => f.kind === "committed").length})</summary><ul className="mt-2 space-y-1">{fc.flows.filter((f) => f.kind === "committed").map((f, i) => <li key={i}>W{f.week + 1} · {f.label} · {money(f.amount, cur)}</li>)}</ul></details>
          </Card>
        )}
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-[3fr_2fr]">
        <Card title={budget ? `Budget vs actual · ${budget.name}` : "Budget vs actual"} action={budget && <span className="text-[12px] text-mute">{date(budget.periodStart)} – {date(budget.periodEnd)}</span>}>
          {!budget ? <p className="text-[13px] text-mute">No approved budget.</p> : (
            <Table head={["Department", "Category", "Budget", "Actual", "Variance", ""]}>
              {budget.lines.map((l) => {
                const act = sum(bActual.filter((e) => e.department === l.department && e.category === l.category).map((e) => e.amount));
                const v = K.budgetVariance(act, l.amount);
                const used = K.safeDiv(act, l.amount);
                return <tr key={l.id}><td>{l.department}</td><td>{humanize(l.category)}</td><td>{money(l.amount, budget.currency)}</td><td>{money(act, budget.currency)}</td><td className={v.gt(0) ? "text-bad" : "text-ok"}>{v.gt(0) ? "+" : ""}{money(v, budget.currency)}</td><td>{used && used.gt(1) ? <Badge tone="bad">Over</Badge> : used && used.gt(0.9) ? <Badge tone="warn">{pct(used, 0)}</Badge> : <span className="text-[12px] text-mute">{pct(used, 0)}</span>}</td></tr>;
              })}
            </Table>
          )}
        </Card>
        <Card title="Recent cash movements">
          <Table head={["Date", "Category", "Counterparty", "Amount"]}>
            {txs.map((t) => <tr key={t.id}><td>{date(t.postedDate)}</td><td>{humanize(t.category)}</td><td className="text-[12.5px]">{t.counterparty ?? "—"}</td><td className={D(t.amount).lt(0) ? "" : "text-ok"}>{money(t.amount, t.currency)}</td></tr>)}
          </Table>
        </Card>
      </div>
    </>
  );
}
