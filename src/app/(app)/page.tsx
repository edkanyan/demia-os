import { withBase } from "@/lib/base";
import Link from "next/link";
import Image from "next/image";
import { requireActor } from "@/server/session";
import { commandCenter } from "@/server/services/dashboard";
import { evaluateAlerts } from "@/server/services/alerts";
import { Badge, Card, Kpi, PageHeader, Progress, Segmented, Empty } from "@/components/ui";
import { BarChart, HBar } from "@/components/charts";
import { money, pct, date, dateTime, humanize } from "@/lib/format";
import { D } from "@/lib/money";

export const metadata = { title: "Overview" };

export default async function Overview({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const actor = await requireActor();
  const days = Number((await searchParams).p) === 90 ? 90 : Number((await searchParams).p) === 7 ? 7 : 30;
  await evaluateAlerts(actor.organizationId);
  const d = await commandCenter(actor, days);
  const cur = actor.baseCurrency;
  const delta = d.pnl && d.prev ? (d.prev.netSales.isZero() ? null : d.pnl.netSales.minus(d.prev.netSales).div(d.prev.netSales)) : null;
  const hour = new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Yerevan" });
  const greet = Number(hour) < 12 ? "Good morning" : Number(hour) < 18 ? "Good afternoon" : "Good evening";
  return (
    <>
      <PageHeader
        eyebrow={new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Yerevan" }).format(new Date())}
        title={`${greet}, ${actor.name.split(" ")[0]}`}
        subtitle={<>Management basis · {cur} · last {days} days vs previous {days}. Sales data as of {dateTime(d.freshness.sales)} <Badge tone="warn">{d.freshness.source}</Badge></>}
        actions={<Segmented active={`${days}D`} items={[{ href: "/?p=7", label: "7D" }, { href: "/?p=30", label: "30D" }, { href: "/?p=90", label: "90D" }]} />}
      />

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Kpi label="Net sales" href="/sales" value={d.pnl ? money(d.pnl.netSales, cur, { compact: true }) : "Restricted"} sub={delta === null ? "No comparison period" : `${delta.gte(0) ? "▲" : "▼"} ${pct(delta.abs())} vs previous`} tone={delta && delta.gte(0) ? "ok" : delta ? "bad" : "neutral"} />
        <Kpi label="Gross margin" href="/finance" value={d.pnl ? pct(d.pnl.grossMargin) : "Restricted"} sub={d.pnl ? `Gross profit ${money(d.pnl.grossProfit, cur, { compact: true })}` : undefined} />
        <Kpi label="Contribution" href="/finance" value={d.pnl ? money(d.pnl.contribution, cur, { compact: true }) : "Restricted"} sub={d.pnl ? `After ${money(d.pnl.channelFees.plus(d.pnl.variableExpenses), cur, { compact: true })} variable selling costs` : undefined} />
        <Kpi label="Operating profit" href="/finance" value={d.pnl ? money(d.pnl.operatingProfit, cur, { compact: true }) : "Restricted"} sub="Management basis, not statutory" tone={d.pnl && d.pnl.operatingProfit.lt(0) ? "bad" : "neutral"} />
        <Kpi label="Available cash" href="/finance" value={d.cash ? money(d.cash, cur, { compact: true }) : "Restricted"} sub="Opening balance + recorded cash movements" />
        <Kpi label="Forecast cash trough" href="/finance" value={d.fc ? money(d.fc.trough.closing, cur, { compact: true }) : "Restricted"} sub={d.fc ? `Week ${d.fc.trough.week + 1} of 13 · forecast` : undefined} tone={d.fc && d.fc.trough.closing.lt(0) ? "bad" : "neutral"} status={<Badge tone="info" dot={false}>Forecast</Badge>} />
        <Kpi label="Inventory at cost" href="/inventory" value={money(d.inv.value, cur, { compact: true })} sub={`${d.inv.units.toLocaleString()} units on hand, all conditions`} />
        <Kpi label="Open PO commitments" href="/purchasing" value={d.commit ? money(d.commit, cur, { compact: true }) : "Restricted"} sub="Ordered, not yet received" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Net sales by week" className="xl:col-span-2" action={<span className="text-[12px] text-mute">Last 13 weeks · actuals only</span>}>
          <BarChart title="Weekly net sales, last 13 weeks" data={d.weeks.map((w) => ({ label: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(w.start), value: w.net.toNumber(), display: money(w.net, cur) }))} format={(n) => money(n, cur, { compact: true })} />
        </Card>
        <Card title="Needs your decision" action={<Link href="/approvals" className="text-[12.5px] text-mute hover:text-ink">All approvals →</Link>}>
          {d.approvals.length === 0 ? <Empty title="Queue is clear" /> : (
            <ul className="-my-2 divide-y divide-line">
              {d.approvals.map((a) => (
                <li key={a.id} className="py-3">
                  <Link href={`/approvals?focus=${a.id}`} className="group flex items-start justify-between gap-3">
                    <div className="min-w-0"><div className="truncate text-[13.5px] font-medium text-ink group-hover:underline">{a.title}</div><div className="text-[12px] text-mute">{humanize(a.type)} · requested {date(a.createdAt)}</div></div>
                    {a.amount && <span className="shrink-0 text-[13px] font-medium tabular">{money(a.amount, a.currency ?? cur, { compact: true })}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Collection readiness" className="xl:col-span-2" action={<Link href="/collections" className="text-[12.5px] text-mute hover:text-ink">Collections →</Link>}>
          <div className="grid gap-4 md:grid-cols-3">
            {d.readiness.map((r) => (
              <Link key={r.collection.id} href={`/collections/${r.collection.id}`} className="group overflow-hidden rounded-2xl bg-stone transition hover:shadow-[var(--shadow-pop)]">
                <div className="relative aspect-[4/3] overflow-hidden bg-[#e8e8e8]">
                  {r.styles[0]?.imageUrl && <Image src={withBase(r.styles[0].imageUrl)} alt="" fill sizes="300px" className="object-cover object-top transition duration-700 group-hover:scale-[1.03]" />}
                  <div className="absolute top-3 left-3"><Badge tone={r.scheduleRisk === "at_risk" ? "bad" : r.scheduleRisk === "watch" ? "warn" : "ok"}>{r.scheduleRisk === "at_risk" ? "Launch at risk" : r.scheduleRisk === "watch" ? "Watch" : "On track"}</Badge></div>
                </div>
                <div className="p-4">
                  <div className="text-[14px] font-semibold text-ink">{r.collection.name}</div>
                  <div className="mb-3 text-[12px] text-mute">{humanize(r.collection.status)} · launch {date(r.collection.targetLaunchDate)}</div>
                  <Progress value={r.overall} label="Readiness" />
                </div>
              </Link>
            ))}
          </div>
        </Card>
        <Card title="Alerts" action={<Link href="/alerts" className="text-[12.5px] text-mute hover:text-ink">All →</Link>}>
          {d.alerts.length === 0 ? <Empty title="No open alerts" /> : (
            <ul className="space-y-3">
              {d.alerts.map((a) => (
                <li key={a.id}>
                  <Link href={a.href ?? "/alerts"} className="block rounded-xl p-3 transition hover:bg-stone">
                    <div className="flex items-center gap-2"><Badge tone={a.severity === "critical" ? "bad" : a.severity === "warning" ? "warn" : "info"}>{humanize(a.severity)}</Badge></div>
                    <div className="mt-1.5 text-[13.5px] font-medium text-ink">{a.title}</div>
                    {a.detail && <div className="text-[12.5px] text-mute">{a.detail}</div>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Category contribution" action={<span className="text-[12px] text-mute">Net sales · gross margin</span>}>
          {d.categories.length ? <HBar format={(n) => money(n, cur, { compact: true })} rows={d.categories.map((c) => ({ label: c.name, value: c.netSales.toNumber(), note: pct(c.margin, 0) }))} /> : <Empty title="No sales in period" />}
        </Card>
        <Card title="13-week cash projection" action={<Badge tone="info" dot={false}>Forecast</Badge>}>
          {d.fc ? (
            <>
              <BarChart title="Projected weekly closing cash" height={150} zeroLine data={d.fc.weeks.map((w) => ({ label: `W${w.week + 1}`, value: w.closing.toNumber(), display: money(w.closing, cur) }))} format={(n) => money(n, cur, { compact: true })} />
              <p className="mt-2 text-[12px] text-mute">Opening {money(d.fc.opening, cur, { compact: true })} actual. Committed PO and expense payments plus estimated sales receipts. <Link href="/finance" className="underline">Assumptions</Link></p>
            </>
          ) : <Empty title="Restricted">Finance permission required.</Empty>}
        </Card>
        <Card title="Stock aging" action={<Link href="/inventory" className="text-[12.5px] text-mute hover:text-ink">Inventory →</Link>}>
          {d.aging.length ? <HBar format={(n) => money(n, cur, { compact: true })} rows={d.aging.map((a) => ({ label: a.bucket, value: a.value.toNumber(), note: `${a.units} u` }))} /> : <Empty title="No sellable stock" />}
          <p className="mt-3 text-[12px] text-mute">{d.overdueTasks} overdue project task(s).</p>
        </Card>
      </div>

      <Card title="Recent changes" className="mt-6" action={<Link href="/audit" className="text-[12.5px] text-mute hover:text-ink">Audit log →</Link>}>
        <ul className="divide-y divide-line">
          {d.recent.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-4 py-2.5 text-[13px]">
              <span className="min-w-0 truncate"><span className="font-medium text-ink">{r.actorName}</span> <span className="text-mute">{humanize(r.action.replace(".", " "))}</span>{r.reason ? <span className="text-mute"> — “{r.reason}”</span> : null}</span>
              <span className="shrink-0 text-[12px] text-mute">{dateTime(r.createdAt)}</span>
            </li>
          ))}
        </ul>
      </Card>
      <p className="mt-6 text-center text-[11.5px] text-faint">Calculation version {d.pnl?.calcVersion ?? "kpi-1.0.0"} · ratios with an empty denominator show N/A · {D(0).isZero() ? "all figures trace to ledger records" : ""}</p>
    </>
  );
}
