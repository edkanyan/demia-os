"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { NAV } from "@/lib/nav";
import { DemiaLogo } from "./logo";

export function Sidebar({ approvals, alerts, hidden = [] }: { approvals: number; alerts: number; hidden?: string[] }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <aside className="glass fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-black/[0.06] lg:flex">
      <div className="flex h-16 items-center px-6"><Link href="/" aria-label="DEMIA OS home" className="flex items-baseline gap-2 text-ink"><DemiaLogo className="h-[18px] w-auto" /><span className="text-[11px] font-semibold tracking-[.2em] text-mute">OS</span></Link></div>
      <nav className="flex-1 overflow-y-auto px-3 pb-6" aria-label="Main">
        {NAV.filter((g) => g.items.some((i) => !hidden.includes(i.href))).map((g) => (
          <div key={g.group} className="mt-5 first:mt-1">
            <div className="px-3 pb-1.5 text-[10.5px] font-semibold tracking-[.14em] text-faint uppercase">{g.group}</div>
            <ul className="space-y-px">
              {g.items.filter((i) => !hidden.includes(i.href)).map((i) => (
                <li key={i.href}>
                  <Link href={i.href} aria-current={active(i.href) ? "page" : undefined} className={clsx("group flex items-center gap-3 rounded-[10px] px-3 py-[7px] text-[13.5px] transition", active(i.href) ? "bg-ink text-paper" : i.planned ? "text-faint hover:bg-black/[0.04]" : "text-ink-2 hover:bg-black/[0.04]")}>
                    <svg viewBox="0 0 24 24" className="h-[17px] w-[17px] shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={i.icon} /></svg>
                    <span className="flex-1 truncate">{i.label}</span>
                    {i.href === "/approvals" && approvals > 0 && <span className={clsx("rounded-full px-1.5 text-[11px] font-semibold tabular", active(i.href) ? "bg-paper text-ink" : "bg-ink text-paper")}>{approvals}</span>}
                    {i.href === "/alerts" && alerts > 0 && <span className={clsx("rounded-full px-1.5 text-[11px] font-semibold tabular", active(i.href) ? "bg-paper text-ink" : "bg-bad-bg text-bad")}>{alerts}</span>}
                    {i.planned && <span className="text-[9.5px] font-semibold tracking-[.1em] uppercase">Planned</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}

export function MobileNav() {
  const path = usePathname();
  const items = [{ href: "/", label: "Brief" }, { href: "/approvals", label: "Approvals" }, { href: "/alerts", label: "Alerts" }, { href: "/finance", label: "Finance" }];
  return (
    <nav className="glass fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-black/[0.06] pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Mobile">
      {items.map((i) => <Link key={i.href} href={i.href} className={clsx("flex-1 py-3 text-center text-[12px] font-medium", (i.href === "/" ? path === "/" : path.startsWith(i.href)) ? "text-ink" : "text-mute")}>{i.label}</Link>)}
    </nav>
  );
}
