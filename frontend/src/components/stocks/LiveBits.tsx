'use client';
// Small pieces shared by the market screens: the sparkline, the flashing price
// and the up / down pill. Direction is carried by the arrow as well as colour.
import React from 'react';
import { formatEur } from '@/lib/api';
import type { LiveView } from '@/lib/liveMarket';
import { arrow, fmtPct } from './PriceChart';

export function Sparkline({ values, dir, height = 44, id }: { values: number[]; dir: string; height?: number; id: string }) {
  const W = 200;
  const pts = values.length > 1 ? values : [values[0] ?? 0, values[0] ?? 0];
  const lo = Math.min(...pts); const hi = Math.max(...pts); const span = hi - lo || 1;
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const y = (v: number) => 3 + (1 - (v - lo) / span) * (height - 6);
  const line = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const gid = `spk-${id}`;
  return (
    <svg className={`sm-spark sm-${dir}`} viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" aria-hidden="true" style={{ height }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity=".32" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${W},${height} L0,${height} Z`} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** The price, re-keyed each tick so it flashes green or red. */
export function FlashPrice({ v, className = '' }: { v: LiveView; className?: string }) {
  return <span key={v.price} className={`sm-flash ${v.tick} ${className}`}>{formatEur(v.price)}</span>;
}

/** "▲ +1.23%" against the set price. */
export function Pill({ v }: { v: LiveView }) {
  return <span className={`sm-pill ${v.dir}`}>{arrow(v.change)} {fmtPct(v.pct)}</span>;
}
