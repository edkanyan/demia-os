import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Badge, Card, DemoBadge, Empty, PageHeader, Table, Restricted } from "@/components/ui";
import { money, date } from "@/lib/format";

export const metadata = { title: "Materials" };
export default async function Materials() {
  const actor = await requireActor();
  if (!actor.permissions.has("material:read")) return <Restricted what="Materials" />;
  const mats = await prisma.material.findMany({ where: { organizationId: actor.organizationId, isArchived: false }, orderBy: [{ type: "asc" }, { code: "asc" }], include: { offers: { include: { supplier: true }, orderBy: { price: "asc" } }, bomLines: { include: { techPack: { include: { style: true } } } } } });
  const soon = new Date(Date.now() + 60 * 86400000);
  return (
    <>
      <PageHeader eyebrow="Creative & product" title="Materials" subtitle="Fabrics, trims, labels and packaging with supplier offers, certifications and where each is used. A BOM line must use the material's unit of measure." />
      {mats.length === 0 ? <Empty title="No materials" /> : (
        <Card padded>
          <Table head={["Material", "Type", "Composition", "UoM", "Best offer", "Certification", "Used in"]}>
            {mats.map((m) => {
              const best = m.offers[0];
              const styles = [...new Map(m.bomLines.map((b) => [b.techPack.style.id, b.techPack.style])).values()];
              return (
                <tr key={m.id}>
                  <td><div className="flex items-center gap-3"><span className="h-8 w-8 shrink-0 rounded-lg ring-1 ring-black/10" style={{ background: m.swatchHex ?? "#eee" }} /><div><div className="font-medium">{m.name} {m.isDemo && <DemoBadge />}</div><div className="text-[12px] text-mute">{m.code}{m.gsm ? ` · ${m.gsm} gsm` : ""}{m.widthCm ? ` · ${m.widthCm} cm` : ""}</div></div></div></td>
                  <td className="capitalize">{m.type}</td>
                  <td>{m.composition ?? "—"}</td>
                  <td>{m.uom}</td>
                  <td>{best ? <>{money(best.price, best.currency)}/{m.uom}<div className="text-[12px] text-mute">{best.supplier.legalName}{best.leadTimeDays ? ` · ${best.leadTimeDays}d` : ""}</div></> : "—"}</td>
                  <td>{m.certifications.length ? <>{m.certifications.join(", ")}{m.certExpiry && <div>{m.certExpiry < new Date() ? <Badge tone="bad">Expired {date(m.certExpiry)}</Badge> : m.certExpiry < soon ? <Badge tone="warn">Expires {date(m.certExpiry)}</Badge> : <span className="text-[12px] text-mute">to {date(m.certExpiry)}</span>}</div>}</> : "—"}</td>
                  <td className="text-[12.5px]">{styles.length ? styles.map((s) => s.code).join(", ") : <span className="text-faint">Unused</span>}</td>
                </tr>
              );
            })}
          </Table>
        </Card>
      )}
    </>
  );
}
