'use client';
// A Groww-style line chart: range tabs, a coloured area and a crosshair with
// the value under the pointer. Prices only move when an admin posts a
// valuation, so the line is a STEP line - it holds a price until the next
// update, which is what actually happened.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { stocksAPI, formatEur } from '@/lib/api';

export const RANGES = ['1D', '1W', '1M', '3M', '6M', '1Y', '5Y', 'ALL'] as const;
export type Range = typeof RANGES[number];

interface Point { t: number; price: number; valuation: number }
interface ChartData { points: Point[]; high: number; low: number; change: number; changePct: number }

const W = 760; const H = 280; const PAD = { l: 8, r: 8, t: 14, b: 22 };

export const fmtPct = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
export const dir = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
export const arrow = (n: number) => (n > 0 ? '▲' : n < 0 ? '▼' : '–');

function when(t: number, range: Range) {
  const d = new Date(t);
  return range === '1D' || range === '1W'
    ? d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function PriceChart({ listingId, field = 'price', title, onLoaded }: {
  listingId: string; field?: 'price' | 'valuation'; title?: string;
  onLoaded?: (d: ChartData & { range: Range }) => void;
}) {
  const [range, setRange] = useState<Range>('1M');
  const [data, setData] = useState<ChartData | null>(null);
  const [err, setErr] = useState('');
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const cb = useRef(onLoaded); cb.current = onLoaded;

  useEffect(() => {
    let live = true;
    setErr('');
    stocksAPI.chart(listingId, range)
      .then((r) => { if (live) { setData(r.data); cb.current?.({ ...r.data, range }); } })
      .catch(() => { if (live) setErr('Could not load the chart.'); });
    return () => { live = false; };
  }, [listingId, range]);

  const geo = useMemo(() => {
    if (!data) return null;
    const pts = data.points;
    const vals = pts.map((p) => p[field]);
    const lo = Math.min(...vals); const hi = Math.max(...vals);
    const span = hi - lo || Math.abs(hi) * 0.1 || 1;
    const t0 = pts[0].t; const t1 = pts[pts.length - 1].t || t0 + 1;
    const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0 || 1)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + (1 - (v - (lo - span * 0.1)) / (span * 1.2)) * (H - PAD.t - PAD.b);
    // step path: hold the old value until the instant of the next one
    let d = `M${x(pts[0].t)},${y(vals[0])}`;
    for (let i = 1; i < pts.length; i++) d += ` H${x(pts[i].t)} V${y(vals[i])}`;
    const area = `${d} V${H - PAD.b} H${x(pts[0].t)} Z`;
    return { pts, vals, x, y, d, area, lo, hi };
  }, [data, field]);

  const first = geo?.vals[0] ?? 0; const last = geo ? geo.vals[geo.vals.length - 1] : 0;
  const trend = dir(last - first);

  const onMove = (e: React.PointerEvent) => {
    if (!geo || !svg.current) return;
    const r = svg.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0; let bd = Infinity;
    geo.pts.forEach((p, i) => { const dd = Math.abs(geo.x(p.t) - px); if (dd < bd) { bd = dd; best = i; } });
    setHover(best);
  };

  const shown = geo && hover != null ? geo.pts[hover] : null;

  return (
    <div className="sm-chart">
      <div className="sm-chart-head">
        {title && <span className="sm-chart-title">{title}</span>}
        {geo && (
          <span className="sm-chart-read">
            <strong>{formatEur(shown ? shown[field] : last)}</strong>
            <span className="sm-chart-when">{shown ? when(shown.t, range) : 'Now'}</span>
          </span>
        )}
      </div>

      {err ? <p className="sm-empty">{err}</p> : !geo ? <div className="sm-chart-skel" /> : (
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className={`sm-svg is-${trend}`} role="img"
          aria-label={`${title || 'Price'} over ${range}`}
          onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          {[0.25, 0.5, 0.75].map((g) => (
            <line key={g} x1={PAD.l} x2={W - PAD.r} y1={PAD.t + g * (H - PAD.t - PAD.b)} y2={PAD.t + g * (H - PAD.t - PAD.b)} className="sm-grid" />
          ))}
          <path d={geo.area} className="sm-area" />
          <path d={geo.d} className="sm-line" />
          {geo.pts.length <= 40 && geo.pts.map((p, i) => <circle key={i} cx={geo.x(p.t)} cy={geo.y(p[field])} r="2.5" className="sm-dot" />)}
          {shown && <>
            <line x1={geo.x(shown.t)} x2={geo.x(shown.t)} y1={PAD.t} y2={H - PAD.b} className="sm-cross" />
            <circle cx={geo.x(shown.t)} cy={geo.y(shown[field])} r="5" className="sm-focus" />
          </>}
          <text x={PAD.l} y={H - 5} className="sm-axis">{when(geo.pts[0].t, range)}</text>
          <text x={W - PAD.r} y={H - 5} textAnchor="end" className="sm-axis">{when(geo.pts[geo.pts.length - 1].t, range)}</text>
        </svg>
      )}

      <div className="sm-ranges" role="tablist" aria-label="Chart range">
        {RANGES.map((r) => (
          <button key={r} type="button" role="tab" aria-selected={r === range}
            className={r === range ? 'is-on' : ''} onClick={() => { setRange(r); setHover(null); }}>{r}</button>
        ))}
      </div>
    </div>
  );
}
