import { withBase } from "@/lib/base";
import Link from "next/link";
import { requireActor } from "@/server/session";
import { prisma } from "@/server/db";
import { Sidebar, MobileNav } from "@/components/sidebar";
import { NAV_PERM } from "@/lib/nav";
import { DemiaLogo } from "@/components/logo";
import { logoutAction, readNotificationsAction } from "@/app/actions";
import { dateTime } from "@/lib/format";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  const [approvals, alerts, notes] = await Promise.all([
    prisma.approvalRequest.count({ where: { organizationId: actor.organizationId, status: "PENDING" } }),
    prisma.alert.count({ where: { organizationId: actor.organizationId, status: "open" } }),
    prisma.notification.findMany({ where: { userId: actor.userId, organizationId: actor.organizationId }, orderBy: { createdAt: "desc" }, take: 8 }),
  ]);
  const unread = notes.filter((n) => !n.readAt).length;
  return (
    <div className="min-h-screen">
      <Sidebar approvals={approvals} alerts={alerts} hidden={Object.entries(NAV_PERM).filter(([, k]) => !actor.permissions.has(k as never)).map(([h]) => h)} />
      <div className="lg:pl-[248px]">
        <header className="glass sticky top-0 z-20 flex h-16 items-center gap-4 border-b border-black/[0.06] px-5 lg:px-10">
          <Link href="/" className="text-ink lg:hidden" aria-label="Home"><DemiaLogo className="h-4 w-auto" /></Link>
          <form action={withBase("/search")} className="relative max-w-md flex-1" role="search">
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-mute" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>
            <input name="q" placeholder="Search SKU, style, PO, order, document…" aria-label="Global search" className="h-9 w-full rounded-full bg-black/[0.05] pr-4 pl-9 text-[13.5px] outline-none placeholder:text-mute focus:bg-paper focus:ring-2 focus:ring-black/10" />
          </form>
          <div className="ml-auto flex items-center gap-3">
            {actor.isDemoOrg && <span className="hidden rounded-full border border-dashed border-faint px-2.5 py-1 text-[11px] font-semibold tracking-[.12em] text-mute sm:inline">DEMO DATA</span>}
            <details className="relative">
              <summary className="relative grid h-9 w-9 place-items-center rounded-full hover:bg-black/[0.05]" aria-label={`Notifications, ${unread} unread`}>
                <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden><path d="M6 8a6 6 0 1112 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 004 0" /></svg>
                {unread > 0 && <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-bad" />}
              </summary>
              <div className="absolute right-0 mt-2 w-[340px] rounded-2xl bg-paper p-2 shadow-[var(--shadow-pop)] ring-1 ring-black/5">
                <div className="flex items-center justify-between px-3 py-2"><span className="text-[13px] font-semibold">Notifications</span>{unread > 0 && <form action={readNotificationsAction}><button className="text-[12px] text-mute hover:text-ink">Mark all read</button></form>}</div>
                {notes.length === 0 && <p className="px-3 py-4 text-[13px] text-mute">You’re all caught up.</p>}
                {notes.map((n) => (
                  <Link key={n.id} href={n.href ?? "/"} className="block rounded-xl px-3 py-2 hover:bg-stone">
                    <div className="flex items-start gap-2"><span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-ink"}`} /><div><div className="text-[13px] text-ink">{n.title}</div><div className="text-[11.5px] text-mute">{dateTime(n.createdAt)}</div></div></div>
                  </Link>
                ))}
              </div>
            </details>
            <details className="relative">
              <summary className="flex items-center gap-2 rounded-full py-1 pr-2 pl-1 hover:bg-black/[0.05]">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-[11px] font-semibold text-paper">{actor.name.split(" ").map((p) => p[0]).join("").slice(0, 2)}</span>
                <span className="hidden text-[13px] font-medium sm:inline">{actor.name.split(" ")[0]}</span>
              </summary>
              <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-paper p-3 shadow-[var(--shadow-pop)] ring-1 ring-black/5">
                <div className="px-2 pb-2"><div className="text-[13.5px] font-semibold">{actor.name}</div><div className="text-[12px] text-mute">{actor.email}</div><div className="mt-1 text-[12px] text-mute">{actor.roles.join(", ").replace(/_/g, " ")} · {actor.organizationName}</div></div>
                <form action={logoutAction}><button className="w-full rounded-xl px-2 py-2 text-left text-[13px] hover:bg-stone">Sign out</button></form>
              </div>
            </details>
          </div>
        </header>
        <main className="mx-auto max-w-[1360px] px-5 pt-8 pb-28 lg:px-10">{children}</main>
      </div>
      <MobileNav />
    </div>
  );
}
