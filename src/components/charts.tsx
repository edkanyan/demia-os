// Single-series charts in brand ink (no categorical palette needed). Thin marks, 4px rounded data-ends
// anchored to the baseline, 2px gaps, recessive grid, per-mark hover tooltip (SVG <title>), and a table view.
import type { ReactNode } from "react";

type Pt = { label: string; value: number; display: string; muted?: boolean };

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  return Math.ceil(v / p) * p;
}

export function BarChart({ data, title, height = 180, format, zeroLine = false }: { data: Pt[]; title: string; height?: number; format: (n: number) => string; zeroLine?: boolean }) {
  const W = 640, H = height, padL = 52, padB = 24, padT = 8;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const min = Math.min(0, ...data.map((d) => d.value));
  const range = max - min || 1;
  const y = (v: number) => padT + (H - padT - padB) * (1 - (v - min) / range);
  const bw = (W - padL) / data.length;
  const ticks = [min, min + range / 2, max];
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={title}>
        {ticks.map((t) => (
          <g key={t}><line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="#e5e5e5" strokeWidth={1} /><text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize={10.5} fill="#6b6b6b">{format(t)}</text></g>
        ))}
        {zeroLine && min < 0 && <line x1={padL} x2={W} y1={y(0)} y2={y(0)} stroke="#1d1d1f" strokeWidth={1} />}
        {data.map((d, i) => {
          const x = padL + i * bw + 1, w = Math.max(2, bw - 2);
          const top = Math.min(y(d.value), y(0)), h = Math.max(1, Math.abs(y(d.value) - y(0)));
          const r = Math.min(4, w / 2, h);
          const up = d.value >= 0;
          const path = up
            ? `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${top + h} Z`
            : `M${x},${top} V${top + h - r} Q${x},${top + h} ${x + r},${top + h} H${x + w - r} Q${x + w},${top + h} ${x + w},${top + h - r} V${top} Z`;
          return (
            <g key={i} className="group">
              <rect x={padL + i * bw} y={padT} width={bw} height={H - padT - padB} fill="transparent" />
              <path d={path} fill={d.muted ? "#c7c7cc" : d.value < 0 ? "#b42318" : "#1d1d1f"} className="transition-opacity group-hover:opacity-70" />
              <title>{`${d.label}: ${d.display}`}</title>
              {(i % Math.ceil(data.length / 7) === 0 || i === data.length - 1) && <text x={padL + i * bw + bw / 2} y={H - 6} textAnchor="middle" fontSize={10.5} fill="#6b6b6b">{d.label}</text>}
            </g>
          );
        })}
      </svg>
      <TableView rows={data.map((d) => [d.label, d.display])} head={["Period", "Value"]} />
    </figure>
  );
}

export function HBar({ rows, format }: { rows: { label: string; value: number; note?: ReactNode }[]; format: (n: number) => string }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${format(r.value)}`}>
          <div className="mb-1 flex justify-between text-[13px]"><span className="text-ink">{r.label}</span><span className="tabular text-ink">{format(r.value)} {r.note && <span className="ml-1 text-mute">{r.note}</span>}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-stone"><div className="h-full rounded-full bg-ink" style={{ width: `${(r.value / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

export function TableView({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-2 text-[12px] text-mute">
      <summary className="inline-block rounded-full px-2 py-0.5 hover:bg-stone">Show data table</summary>
      <table className="mt-2 w-full tabular">
        <thead><tr>{head.map((h) => <th key={h} className="py-1 text-left font-medium">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="py-1 text-ink-2">{c}</td>)}</tr>)}</tbody>
      </table>
    </details>
  );
}
