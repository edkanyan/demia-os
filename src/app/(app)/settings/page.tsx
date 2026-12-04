import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Badge, Card, PageHeader, Table } from "@/components/ui";
import { CALC_VERSION } from "@/domain/kpi";
import { humanize } from "@/lib/format";

export const metadata = { title: "Settings & data" };
const CONNECTORS = [
  ["Shopify / e-commerce", "Orders, refunds, products", "Use CSV import in Sales until connected"],
  ["POS (Yerevan store)", "Store sales and stock", "Use CSV import"],
  ["Accounting (e.g. Xero / 1C)", "Ledger, invoices, payments", "Expenses and cash are recorded in DEMIA OS"],
  ["Bank feeds", "Cash balances", "Cash movements recorded manually"],
  ["Meta / Google Ads", "Spend, ROAS", "Marketing module planned"],
  ["Email & calendar", "Notifications", "In-app notifications only"],
];
export default async function Settings() {
  const actor = await requireActor();
  const [org, members, locations, channels] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: actor.organizationId }, include: { legalEntities: true } }),
    prisma.membership.findMany({ where: { organizationId: actor.organizationId }, include: { user: true, department: true, roleAssignments: { include: { role: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.location.findMany({ where: { organizationId: actor.organizationId }, orderBy: { code: "asc" } }),
    prisma.salesChannel.findMany({ where: { organizationId: actor.organizationId } }),
  ]);
  const locName = new Map(locations.map((l) => [l.id, l.code]));
  return (
    <>
      <PageHeader eyebrow="Company" title="Settings & data" subtitle="Organisation, people and roles, locations, channels and integrations." />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Organisation">
          <dl className="space-y-2 text-[13.5px]">
            {[["Name", org.name], ["Base currency", org.baseCurrency], ["Reporting timezone", org.reportingTimezone], ["Fiscal year starts", `Month ${org.fiscalYearStartMonth}`], ["Legal entities", org.legalEntities.map((l) => l.name).join(", ") || "—"], ["KPI calculation version", CALC_VERSION]].map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-mute">{k}</dt><dd className="text-right">{v}</dd></div>)}
          </dl>
          {org.isDemo && <p className="mt-4 rounded-xl bg-warn-bg px-3 py-2 text-[12.5px] text-warn">This is a demo organisation. All numbers are synthetic and marked DEMO.</p>}
        </Card>
        <Card title="Integrations" className="xl:col-span-2">
          <Table head={["Source", "Data", "Status", "Until connected"]}>
            {CONNECTORS.map(([n, d, f]) => <tr key={n}><td className="font-medium">{n}</td><td>{d}</td><td><Badge>Not connected</Badge></td><td className="text-[12.5px] text-mute">{f}</td></tr>)}
          </Table>
        </Card>
      </div>
      {(actor.permissions.has("settings:read") || actor.permissions.has("audit:read")) && <Card title="People & roles" className="mt-6">
        <Table head={["Person", "Title", "Department", "Roles", "Scope"]}>
          {members.map((m) => <tr key={m.id}><td><div className="font-medium">{m.user.name}</div><div className="text-[12px] text-mute">{m.user.email}</div></td><td>{m.title ?? "—"}</td><td>{m.department?.name ?? "—"}</td><td>{m.roleAssignments.map((r) => r.role.name).join(", ")}</td><td className="text-[12.5px]">{m.roleAssignments.some((r) => r.locationId) ? m.roleAssignments.filter((r) => r.locationId).map((r) => locName.get(r.locationId!)).join(", ") : "All"}</td></tr>)}
        </Table>
      </Card>}
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card title="Locations"><Table head={["Code", "Name", "Type", "Market"]}>{locations.map((l) => <tr key={l.id}><td className="font-mono text-[12px]">{l.code}</td><td>{l.name}</td><td>{humanize(l.type)}</td><td>{l.market ?? "—"}</td></tr>)}</Table></Card>
        <Card title="Sales channels"><Table head={["Code", "Name", "Type", "Variable cost"]}>{channels.map((c) => <tr key={c.id}><td className="font-mono text-[12px]">{c.code}</td><td>{c.name}</td><td>{humanize(c.type)}</td><td>{(Number(c.variableCostPct) * 100).toFixed(1)}%</td></tr>)}</Table></Card>
      </div>
    </>
  );
}
