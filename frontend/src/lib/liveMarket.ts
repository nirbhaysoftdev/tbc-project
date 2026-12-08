'use client';
// src/lib/liveMarket.ts
//
// The "live" price on the stock market screens.
//
// This is a DISPLAY simulation, held in the browser. Every two seconds each
// stock's shown price moves by a random EUR 1-5, up or down, around its real
// set price, so the market reads as alive. It is never sent to the server and
// never used to trade: buy and sell always execute at the set price
// (`stock.sharePrice`), which only a valuation update changes. The screens say
// so next to the order form.
//
// One store and one timer are shared by the ticker, the cards and the detail
// page, so the same stock shows the same number everywhere on screen.
import { useEffect, useSyncExternalStore } from 'react';

const TICK_MS = 2000;
const HISTORY = 45;

interface Live { base: number; price: number; prev: number; history: number[] }

const live = new Map<string, Live>();
const subs = new Set<() => void>();
let version = 0;
let timer: ReturnType<typeof setInterval> | null = null;

const round2 = (n: number) => Math.round(n * 100) / 100;

function step(l: Live) {
  // Each tick moves EUR 1-5, up or down at random, and the shown price never
  // strays more than EUR 5 from the set price. (A share worth under EUR 10 is
  // held to half its price, so it cannot be pushed to zero.)
  const limit = Math.max(0.01, Math.min(5, l.base * 0.5));
  const size = round2(Math.min(limit, 1 + Math.random() * 4));
  const offset = l.price - l.base;
  let move = Math.random() < 0.5 ? size : -size;
  // A move that would leave the band goes the other way instead; one of the
  // two always fits, because the band is at least as wide as a step.
  if (Math.abs(offset + move) > limit + 1e-9) move = -move;
  l.prev = l.price;
  l.price = Math.max(0.01, round2(l.base + offset + move));
  l.history = [...l.history.slice(-(HISTORY - 1)), l.price];
}

function tick() {
  if (typeof document !== 'undefined' && document.hidden) return;
  live.forEach(step);
  version++;
  subs.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  subs.add(fn);
  if (!timer) timer = setInterval(tick, TICK_MS);
  return () => {
    subs.delete(fn);
    if (!subs.size && timer) { clearInterval(timer); timer = null; }
  };
}

function register(id: string, base: number) {
  const cur = live.get(id);
  if (cur && cur.base === base) return;
  live.set(id, { base, price: base, prev: base, history: [base] });
}

export type Dir = 'up' | 'down' | 'flat';
export interface LiveView {
  /** The fluctuating display price. */
  price: number;
  /** The real, set price - what an order executes at. */
  base: number;
  change: number;
  pct: number;
  /** Direction against the set price. */
  dir: Dir;
  /** Direction of the last tick, for the flash. */
  tick: Dir;
  history: number[];
}

const sign = (n: number): Dir => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');

/**
 * Keeps the given stocks ticking and returns a reader for them. Re-renders the
 * caller on every tick.
 */
export function useLiveMarket(items: { id: string; price: number }[]) {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const key = items.map((i) => `${i.id}:${i.price}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { items.forEach((i) => register(i.id, i.price)); }, [key]);

  return (id: string, base: number): LiveView => {
    const l = live.get(id);
    if (!l || l.base !== base) return { price: base, base, change: 0, pct: 0, dir: 'flat', tick: 'flat', history: [base] };
    const change = round2(l.price - base);
    return { price: l.price, base, change, pct: base ? (change / base) * 100 : 0, dir: sign(change), tick: sign(l.price - l.prev), history: l.history };
  };
}
