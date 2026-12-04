import { withBase } from "@/lib/base";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { readableLevels } from "@/server/services/records";
import { Badge, Card, DemoBadge, Empty, Field, PageHeader, Table, inputCls, Restricted } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { uploadDocumentAction } from "@/app/actions";
import { date, humanize } from "@/lib/format";

export const metadata = { title: "Contracts & documents" };
const kb = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);
export default async function Documents() {
  const actor = await requireActor();
  if (!actor.permissions.has("document:read")) return <Restricted what="Documents" />;
  const levels = readableLevels(actor);
  const docs = await prisma.document.findMany({ where: { organizationId: actor.organizationId, confidentiality: { in: levels } }, orderBy: [{ expiryDate: { sort: "asc", nulls: "last" } }], include: { versions: { orderBy: { version: "desc" } } } });
  const now = Date.now();
  const status = (d: (typeof docs)[number]) => {
    if (!d.expiryDate) return null;
    const days = Math.ceil((+d.expiryDate - now) / 86400000);
    if (days < 0) return <Badge tone="bad">Expired {-days}d ago</Badge>;
    if (days <= (d.renewalNoticeDays ?? 30)) return <Badge tone="warn">Expires in {days}d</Badge>;
    return <span className="text-[12px] text-mute">Expires {date(d.expiryDate)}</span>;
  };
  const can = actor.permissions.has("document:create");
  return (
    <>
      <PageHeader eyebrow="Company" title="Contracts & documents" subtitle="Versioned files with SHA-256 checksums, expiry reminders and confidentiality levels. Files are stored privately and every download is audited. Expired contracts are flagged, never renewed automatically." />
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <Card>
          {docs.length === 0 ? <Empty title="No documents" /> : (
            <Table head={["Document", "Type", "Counterparty", "Access", "Term", "Files"]}>
              {docs.map((d) => (
                <tr key={d.id}>
                  <td className="font-medium">{d.name} {d.isDemo && <DemoBadge />}</td><td>{humanize(d.type)}</td><td className="text-[12.5px]">{d.counterparty ?? "—"}</td>
                  <td><Badge tone={d.confidentiality === "internal" ? "neutral" : "warn"} dot={false}>{humanize(d.confidentiality)}</Badge></td>
                  <td>{status(d) ?? <span className="text-faint">—</span>}</td>
                  <td className="text-[12.5px]">{d.versions.length === 0 ? <span className="text-faint">No file yet</span> : d.versions.slice(0, 2).map((v) => <div key={v.id}><a className="underline" href={withBase(`/api/documents/${v.id}`)}>v{v.version} {v.fileName}</a> <span className="text-mute">{kb(v.sizeBytes)}</span></div>)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        {can && (
          <Card title="Upload">
            <ActionForm action={uploadDocumentAction} className="space-y-3" resetOnSuccess>
              <input type="file" name="file" required className="block w-full text-[13px] file:mr-3 file:rounded-full file:border-0 file:bg-stone file:px-3 file:py-1.5" />
              <Field label="Add as new version of"><select name="documentId" className={inputCls}><option value="">— New document —</option>{docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
              <Field label="Name (new document)"><input name="name" className={inputCls} /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Type"><select name="type" className={inputCls}>{["contract", "certificate", "tech_pack", "invoice", "brand", "other"].map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</select></Field>
                <Field label="Access"><select name="confidentiality" className={inputCls}>{levels.map((l) => <option key={l} value={l}>{humanize(l)}</option>)}</select></Field>
              </div>
              <Field label="Counterparty"><input name="counterparty" className={inputCls} /></Field>
              <div className="grid grid-cols-2 gap-2"><Field label="Effective"><input type="date" name="effectiveDate" className={inputCls} /></Field><Field label="Expires"><input type="date" name="expiryDate" className={inputCls} /></Field></div>
              <Field label="Remind days before expiry"><input type="number" name="renewalNoticeDays" min={0} defaultValue={30} className={inputCls} /></Field>
              <Submit>Upload</Submit>
              <p className="text-[11.5px] text-mute">PDF, images, Word, Excel, CSV or text · up to 20 MB.</p>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
