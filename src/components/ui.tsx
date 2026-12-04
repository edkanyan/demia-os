import Link from "next/link";
import type { ReactNode } from "react";
import clsx from "clsx";

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow?: ReactNode; title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4 rise">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h1 className="text-[34px] leading-[1.05] font-semibold tracking-[-0.025em] text-ink">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-[15px] text-mute">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ children, className, title, action, padded = true }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode; padded?: boolean }) {
  return (
    <section className={clsx("rounded-[var(--radius-card)] bg-paper shadow-[var(--shadow-card)] ring-1 ring-black/[0.04] rise", className)}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 px-6 pt-5">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
          {action}
        </div>
      )}
      <div className={clsx(padded && "p-6", padded && (title || action) && "pt-4")}>{children}</div>
    </section>
  );
}

type Tone = "neutral" | "ok" | "warn" | "bad" | "info" | "ink";
const toneCls: Record<Tone, string> = {
  neutral: "bg-stone text-ink-2",
  ok: "bg-ok-bg text-ok",
  warn: "bg-warn-bg text-warn",
  bad: "bg-bad-bg text-bad",
  info: "bg-info-bg text-info",
  ink: "bg-ink text-paper",
};
const toneDot: Record<Tone, string> = { neutral: "○", ok: "●", warn: "◐", bad: "▲", info: "◆", ink: "●" };
/** Semantic status: always has a text label and a shape, never colour alone. */
export function Badge({ tone = "neutral", children, dot = true }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium whitespace-nowrap", toneCls[tone])}>
      {dot && <span aria-hidden className="text-[8px] leading-none">{toneDot[tone]}</span>}
      {children}
    </span>
  );
}
export function DemoBadge() {
  return <span title="Synthetic demo record — not real Demia data" className="rounded-[5px] border border-dashed border-faint px-1.5 py-px text-[10px] font-semibold tracking-[.12em] text-mute">DEMO</span>;
}

export const btn = {
  primary: "inline-flex h-9 items-center justify-center gap-2 rounded-full bg-ink px-4 text-[13px] font-medium text-paper transition hover:bg-ink-2 active:scale-[.98] disabled:opacity-40 disabled:pointer-events-none",
  secondary: "inline-flex h-9 items-center justify-center gap-2 rounded-full bg-stone px-4 text-[13px] font-medium text-ink transition hover:bg-[#ebebeb] active:scale-[.98] disabled:opacity-40",
  ghost: "inline-flex h-9 items-center justify-center gap-2 rounded-full px-3 text-[13px] font-medium text-ink transition hover:bg-stone",
  danger: "inline-flex h-9 items-center justify-center gap-2 rounded-full bg-bad-bg px-4 text-[13px] font-medium text-bad transition hover:brightness-95",
};
export function ButtonLink({ href, children, variant = "secondary" }: { href: string; children: ReactNode; variant?: keyof typeof btn }) {
  return <Link href={href} className={btn[variant]}>{children}</Link>;
}

export function Kpi({ label, value, sub, href, tone, status }: { label: string; value: ReactNode; sub?: ReactNode; href?: string; tone?: "ok" | "bad" | "neutral"; status?: ReactNode }) {
  const body = (
    <div className="flex h-full flex-col justify-between gap-3 rounded-[var(--radius-card)] bg-paper p-5 shadow-[var(--shadow-card)] ring-1 ring-black/[0.04] transition hover:shadow-[var(--shadow-pop)] rise">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[12.5px] font-medium text-mute">{label}</span>
        {status}
      </div>
      <div className="text-[28px] leading-none font-semibold tracking-[-0.03em] text-ink tabular">{value}</div>
      {sub && <div className={clsx("text-[12.5px] tabular", tone === "ok" ? "text-ok" : tone === "bad" ? "text-bad" : "text-mute")}>{sub}</div>}
    </div>
  );
  return href ? <Link href={href} className="block h-full focus-visible:rounded-[var(--radius-card)]">{body}</Link> : body;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-12 text-center">
      <div className="text-[15px] font-medium text-ink">{title}</div>
      {children && <div className="mt-1 max-w-md text-[13px] text-mute">{children}</div>}
    </div>
  );
}

export function Table({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={clsx("overflow-x-auto", className)}>
      <table className="w-full border-collapse text-[13.5px] tabular">
        <thead>
          <tr>{head.map((h, i) => <th key={i} scope="col" className="border-b border-line px-3 py-2.5 text-left text-[11px] font-medium tracking-[.08em] text-mute uppercase whitespace-nowrap first:pl-0 last:pr-0">{h}</th>)}</tr>
        </thead>
        <tbody className="[&_td]:border-b [&_td]:border-line/70 [&_td]:px-3 [&_td]:py-3 [&_td:first-child]:pl-0 [&_td:last-child]:pr-0 [&_tr:last-child_td]:border-0">{children}</tbody>
      </table>
    </div>
  );
}

export function Segmented({ items, active }: { items: { href: string; label: string }[]; active: string }) {
  return (
    <nav className="inline-flex rounded-full bg-[#e8e8ed] p-0.5 text-[13px]" aria-label="Views">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={active === i.label ? "page" : undefined} className={clsx("rounded-full px-3.5 py-1.5 font-medium transition", active === i.label ? "bg-paper text-ink shadow-sm" : "text-mute hover:text-ink")}>{i.label}</Link>
      ))}
    </nav>
  );
}

export function Progress({ value, label }: { value: number | null; label?: string }) {
  const v = value === null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <div className="flex items-center gap-3" aria-label={label}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone"><div className="h-full rounded-full bg-ink transition-[width] duration-700" style={{ width: `${v * 100}%` }} /></div>
      <span className="w-10 text-right text-[12px] text-mute tabular">{value === null ? "N/A" : `${Math.round(v * 100)}%`}</span>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12.5px] font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] text-mute">{hint}</span>}
    </label>
  );
}
export const inputCls = "h-10 w-full rounded-xl border border-line bg-paper px-3 text-[14px] text-ink outline-none transition focus:border-ink focus:ring-4 focus:ring-black/5";

export function Restricted({ what }: { what: string }) {
  return (
    <div className="mx-auto mt-16 max-w-md text-center">
      <div className="eyebrow mb-2">Access</div>
      <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{what} is restricted</h1>
      <p className="mt-2 text-[14px] text-mute">Your role does not include this area. Access is granted by role and, where relevant, by location or supplier. Ask an administrator if you need it.</p>
    </div>
  );
}
