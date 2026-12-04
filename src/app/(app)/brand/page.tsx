import { withBase } from "@/lib/base";
import Image from "next/image";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Card, PageHeader } from "@/components/ui";
import { DemiaLogo } from "@/components/logo";

export const metadata = { title: "Brand library" };
const COLORS = [["Paper", "#FFFFFF", "Backgrounds, cards"], ["Ink", "#000000", "Wordmark, primary actions, data marks"], ["Ink 2", "#1D1D1F", "Body text"], ["Mute", "#6B6B6B", "Secondary text"], ["Line", "#E5E5E5", "Dividers, borders"], ["Stone", "#F4F4F4", "Image wells, quiet fills"]];
export default async function Brand() {
  const actor = await requireActor();
  const styles = await prisma.style.findMany({ where: { organizationId: actor.organizationId, imageUrl: { not: null } }, orderBy: { code: "asc" }, select: { id: true, name: true, code: true, imageUrl: true } });
  return (
    <>
      <PageHeader eyebrow="Company" title="Brand library" subtitle="The DEMIA identity as used on the storefront: monochrome, no accent colour, generous white space, editorial photography. Storefront photos are layout references until final campaign assets are approved." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Wordmark" className="lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex aspect-[2/1] items-center justify-center rounded-2xl bg-paper ring-1 ring-line"><DemiaLogo className="h-12 w-auto text-ink" /></div>
            <div className="flex aspect-[2/1] items-center justify-center rounded-2xl bg-ink"><DemiaLogo className="h-12 w-auto text-paper" /></div>
          </div>
          <p className="mt-3 text-[12.5px] text-mute">Lower-case wordmark. Use black on white or white on black only; keep clear space equal to the height of the “d”. <a className="underline" href={withBase("/brand/demia-logo.svg")} download>Download SVG</a></p>
        </Card>
        <Card title="Typography">
          <div className="text-[34px] font-semibold tracking-[-0.03em]">Inter Tight</div>
          <div className="text-[13px] text-mute">Headlines 600, −2.5% tracking · body 400</div>
          <div className="mt-4 text-[26px] font-medium">Noto Sans Armenian</div>
          <div className="text-[15px]">Դեմիա · Երևանյան ատելիե</div>
          <div className="mt-3 text-[12px] text-mute">Languages: EN · HY · RU. Prices shown in AMD on the storefront.</div>
        </Card>
      </div>
      <Card title="Colour" className="mt-6">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {COLORS.map(([n, hex, use]) => <div key={n}><div className="aspect-[4/3] rounded-2xl ring-1 ring-black/10" style={{ background: hex }} /><div className="mt-2 text-[13px] font-medium">{n}</div><div className="font-mono text-[11.5px] text-mute">{hex}</div><div className="text-[11.5px] text-mute">{use}</div></div>)}
        </div>
        <p className="mt-4 text-[12px] text-mute">Status colours (green, amber, red, blue) exist only inside DEMIA OS for operational states and always come with a label and shape. They are not brand colours.</p>
      </Card>
      <Card title="Product imagery" className="mt-6" action={<span className="text-[12px] text-mute">{styles.length} images · from storefront</span>}>
        <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
          {styles.map((s) => <figure key={s.id}><div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-stone"><Image src={withBase(s.imageUrl!)} alt={s.name} fill sizes="200px" className="object-cover object-top" /></div><figcaption className="mt-1 truncate text-[11.5px] text-mute">{s.name}</figcaption></figure>)}
        </div>
      </Card>
    </>
  );
}
