'use client';
// src/app/stocks/detail/page.tsx
//
// One stock. The id arrives as `?id=` for the same reason as the project page:
// the export is static and cannot pre-render a path segment per listing.
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import ProtectedLayout from '@/components/layout/ProtectedLayout';
import PriceChart, { arrow, dir, fmtPct } from '@/components/stocks/PriceChart';
import StockPosts from '@/components/stocks/StockPosts';
import { FlashPrice, Pill, Sparkline } from '@/components/stocks/LiveBits';
import { useLiveMarket } from '@/lib/liveMarket';
import { stocksAPI, formatEur } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isAdminRole } from '@/lib/roles';
import '@/styles/stocks.css';

const TABS = [['overview', 'Overview'], ['performance', 'Performance'], ['news', 'News'], ['events', 'Events'], ['about', 'About']] as const;
type Tab = typeof TABS[number][0];
const pretty = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w|\s\w/g, (m) => m.toUpperCase());
const num = (n: number | null | undefined, suffix = '') => (n == null ? '—' : `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}${suffix}`);
const errOf = (e: any, fallback: string) => e?.response?.data?.error || fallback;

function TradePanel({ d, reload }: { d: any; reload: () => void }) {
  const { user } = useAuth();
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [shares, setShares] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const s = d.stock; const n = Math.floor(Number(shares)) || 0; const total = Math.round(n * s.sharePrice * 100) / 100;
  const held = d.position?.shares || 0;

  if (isAdminRole(user?.role)) return <aside className="sm-card sm-trade"><h3>Trading</h3><p className="sm-note" style={{ margin: 0 }}>Members trade this stock with their profit. Admins can manage it from <Link href="/admin/stocks">Stock admin</Link>.</p></aside>;

  const over = side === 'buy' ? (n > d.requestable ? (d.myPending > 0 ? `You already requested ${d.myPending}; you can request ${d.requestable} more.` : `Only ${d.requestable} left on the market.`) : '')
    : (n > held ? `You hold ${held}.` : '');

  const submit = async () => {
    setBusy(true); setMsg(null);
    try {
      await (side === 'buy' ? stocksAPI.buy(s.id, n, note) : stocksAPI.sell(s.id, n));
      setMsg({ ok: true, text: side === 'buy'
        ? `Request sent for ${n} share${n === 1 ? '' : 's'} of ${s.symbol}. It is now with a super admin for approval (about ${formatEur(total)}).`
        : `Sold ${n} share${n === 1 ? '' : 's'} of ${s.symbol}. ${formatEur(total)} was added to your stock wallet.` });
      setShares(''); setNote(''); reload();
    } catch (e) { setMsg({ ok: false, text: errOf(e, 'The order failed.') }); } finally { setBusy(false); }
  };

  return (
    <aside className="sm-card sm-trade">
      <div className="sm-side">
        {(['buy', 'sell'] as const).map((k) => <button key={k} type="button" className={`${k} ${side === k ? 'is-on' : ''}`} onClick={() => { setSide(k); setMsg(null); }}>{k === 'buy' ? 'Buy' : 'Sell'}</button>)}
      </div>
      {s.status === 'HALTED' ? <p className="sm-msg err">Trading in {s.symbol} is halted.</p> : <>
        <label className="sm-row" style={{ alignItems: 'center' }}><span>Shares</span>
          <input className="sm-input" style={{ width: 120, textAlign: 'end' }} type="number" min="1" step="1" inputMode="numeric" value={shares} onChange={(e) => setShares(e.target.value)} /></label>
        <div className="sm-row"><span>Order price per share</span><strong>{formatEur(s.sharePrice)}</strong></div>
        <div className="sm-row"><span>{side === 'buy' ? 'Estimated cost' : 'To your stock wallet'}</span><strong>{formatEur(total)}</strong></div>
        {side === 'buy' && <>
          <div className="sm-row"><span>Left on the market</span><strong>{s.availableShares.toLocaleString()}</strong></div>
          {d.myPending > 0 && <div className="sm-row"><span>You requested (awaiting approval)</span><strong>{d.myPending.toLocaleString()}</strong></div>}
          <div className="sm-row"><span>Left for you to request</span><strong>{d.requestable.toLocaleString()}</strong></div>
        </>}
        {side === 'sell' && <div className="sm-row"><span>You hold</span><strong>{held} share{held === 1 ? '' : 's'}</strong></div>}
        {side === 'buy' && <label className="sm-row" style={{ alignItems: 'center' }}><span>Note</span>
          <input className="sm-input" style={{ width: 180 }} placeholder="Optional" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>}
        {over && n > 0 && <p className="sm-msg err">{over}</p>}
        <button type="button" className="sm-btn" disabled={busy || n < 1 || Boolean(over)} onClick={submit}>{busy ? 'Sending…' : side === 'buy' ? `Request to buy ${n || ''} ${s.symbol}` : `Sell ${n || ''} ${s.symbol}`}</button>
        <p className="sm-note">The live price on this page moves every 2 seconds for display only. Sales execute at the order price above.</p>
        <p className="sm-note">{side === 'buy' ? 'Shares only leave the market once a super admin approves your request. It is priced at the share price when it is approved.' : 'Proceeds go to your separate stock wallet, from where you can request a withdrawal.'}</p>
      </>}
      {msg && <p className={`sm-msg ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</p>}
      {d.position && (
        <div style={{ marginTop: 16, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
          <div className="sm-row"><span>Your shares</span><strong>{d.position.shares}</strong></div>
          <div className="sm-row"><span>Average price</span><strong>{formatEur(d.position.avgPrice)}</strong></div>
          <div className="sm-row"><span>Current value</span><strong>{formatEur(d.position.value)}</strong></div>
          <div className={`sm-row sm-${dir(d.position.returns)}`}><span>Returns</span><strong className="sm-mv">{arrow(d.position.returns)} {formatEur(Math.abs(d.position.returns))} ({fmtPct(d.position.returnsPct)})</strong></div>
        </div>)}
    </aside>
  );
}

function Detail({ id }: { id: string }) {
  const [d, setD] = useState<any>(null); const [err, setErr] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [rangeMove, setRangeMove] = useState<{ range: string; change: number; changePct: number } | null>(null);

  const get = useLiveMarket(d ? [{ id: d.stock.id, price: d.stock.sharePrice }] : []);
  const load = useCallback(() => {
    stocksAPI.detail(id).then((r) => setD(r.data)).catch((e) => setErr(errOf(e, 'Could not load this stock.')));
  }, [id]);
  useEffect(() => { load(); }, [load]);

  if (err) return <div className="sm-page"><p className="sm-empty">{err}</p><p style={{ textAlign: 'center' }}><Link href="/stocks">← Back to the market</Link></p></div>;
  if (!d) return <div className="sm-page"><p className="sm-empty">Loading…</p></div>;

  const s = d.stock; const st = d.stats; const m = rangeMove || { range: '1D', change: s.dayChange, changePct: s.dayChangePct };
  const hi = st.high52; const lo = st.low52; const pos = hi > lo ? ((s.sharePrice - lo) / (hi - lo)) * 100 : 50;
  const posts = d.posts as any[];
  const live = get(s.id, s.sharePrice);

  return (
    <div className="sm-page">
      <p style={{ margin: '0 0 12px', fontSize: 13 }}><Link href="/stocks">← Stock Market</Link></p>
      <div className="sm-detail">
        <div>
          <div className="sm-head">
            <div className="sm-badge">{s.symbol.slice(0, 3)}</div>
            <div><h1>{s.shortName}</h1><span className="sm-sym">{s.symbol} · {pretty(s.industry)} {s.status !== 'LISTED' && <span className="sm-tag halt">{s.status}</span>}</span></div>
          </div>
          <div className={`sm-bigpx sm-${live.dir}`}>
            <FlashPrice v={live} />
            <small className="sm-mv"><Pill v={live} /> <span className="sm-live-note"><i className="sm-livedot" />Live</span></small>
          </div>
          <div className="sm-card sm-livecard">
            <Sparkline values={live.history} dir={live.dir} id={`d-${s.id}`} height={90} />
            <div className="sm-row"><span>Order price (set)</span><strong>{formatEur(s.sharePrice)}</strong></div>
            <div className="sm-row"><span>{m.range} change at the order price</span><strong className={`sm-mv ${dir(m.change)}`}>{arrow(m.change)} {formatEur(Math.abs(m.change))} ({fmtPct(m.changePct)})</strong></div>
          </div>

          <PriceChart listingId={id} onLoaded={(c) => setRangeMove({ range: c.range, change: c.change, changePct: c.changePct })} />

          <div className="sm-tabs" role="tablist">
            {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>{l}</button>)}
          </div>

          {tab === 'overview' && <>
            <div className="sm-card" style={{ marginBottom: 14 }}><p className="sm-prose" style={{ margin: 0 }}>{s.shortDescription}</p></div>
            <div className="sm-card" style={{ marginBottom: 14 }}>
              <h3>52-week range</h3>
              <div className="sm-range"><i style={{ left: `calc(${Math.min(100, Math.max(0, pos))}% - 2px)` }} /></div>
              <div className="sm-row"><span>{formatEur(lo)}</span><span>{formatEur(hi)}</span></div>
            </div>
            <div className="sm-card"><h3>Key figures</h3>
              <dl className="sm-dl">
                <div><dt>Market cap</dt><dd>{formatEur(st.marketCap)}</dd></div>
                <div><dt>Share price</dt><dd>{formatEur(s.sharePrice)}</dd></div>
                <div><dt>Total shares</dt><dd>{num(s.totalShares)}</dd></div>
                <div><dt>Shares on the market</dt><dd>{num(s.marketShares)} ({num(st.floatPct, '%')})</dd></div>
                <div><dt>Available to buy</dt><dd>{num(s.availableShares)}</dd></div>
                <div><dt>Held by members</dt><dd>{num(s.soldShares)}</dd></div>
              </dl></div>
          </>}

          {tab === 'performance' && <>
            <div className="sm-card" style={{ marginBottom: 14 }}><h3>Valuation over time</h3><PriceChart listingId={id} field="valuation" /></div>
            <div className="sm-card" style={{ marginBottom: 14 }}><h3>Financial terms</h3>
              <dl className="sm-dl">
                <div><dt>Annual revenue</dt><dd>{formatEur(s.revenue)}</dd></div>
                <div><dt>Annual net profit</dt><dd>{formatEur(s.netProfit)}</dd></div>
                <div><dt>Net margin</dt><dd>{num(st.netMargin, '%')}</dd></div>
                <div><dt>Earnings per share</dt><dd>{formatEur(st.eps)}</dd></div>
                <div><dt>Revenue per share</dt><dd>{formatEur(st.revenuePerShare)}</dd></div>
                <div><dt>P/E ratio</dt><dd>{num(st.peRatio)}</dd></div>
                <div><dt>Price / sales</dt><dd>{num(st.priceToSales)}</dd></div>
                <div><dt>52-week high / low</dt><dd>{formatEur(hi)} / {formatEur(lo)}</dd></div>
                <div><dt>Since listing</dt><dd className={`sm-${dir(st.sinceListingPct)}`}><span className="sm-mv">{arrow(st.sinceListingPct)} {fmtPct(st.sinceListingPct)}</span></dd></div>
              </dl></div>
            <div className="sm-card sm-scroll"><h3>Valuation changes</h3>
              {!posts.some((p) => p.kind === 'VALUATION') ? <p className="sm-empty">The valuation has not changed since listing.</p> : (
                <table className="sm-table"><thead><tr><th>Date</th><th className="num">Valuation</th><th className="num">Share price</th><th className="num">Change</th><th>Reason</th></tr></thead>
                  <tbody>{posts.filter((p) => p.kind === 'VALUATION').map((p) => { const c = ((p.priceAfter - p.priceBefore) / p.priceBefore) * 100; return (
                    <tr key={p.id}><td>{new Date(p.createdAt).toLocaleDateString()}</td><td className="num">{formatEur(p.valuationAfter)}</td><td className="num">{formatEur(p.priceAfter)}</td>
                      <td className="num"><span className={`sm-mv ${dir(c)}`}>{arrow(c)} {fmtPct(c)}</span></td><td>{p.title}</td></tr>); })}</tbody></table>)}
            </div>
          </>}

          {tab === 'news' && <StockPosts posts={posts.filter((p) => p.kind !== 'EVENT')} empty="No news yet." />}
          {tab === 'events' && <StockPosts posts={posts.filter((p) => p.kind === 'EVENT')} empty="No events yet." />}

          {tab === 'about' && <div className="sm-card">
            <dl className="sm-dl" style={{ marginBottom: 16 }}>
              <div><dt>MD / CEO</dt><dd>{s.mdCeo}</dd></div>
              <div><dt>Founded</dt><dd>{new Date(s.foundedAt).getFullYear()}</dd></div>
              <div><dt>Industry</dt><dd>{pretty(s.industry)}</dd></div>
              <div><dt>Listed as</dt><dd>{s.sourceType === 'PROJECT' ? 'Project' : 'Company'}</dd></div>
            </dl>
            <p className="sm-prose" style={{ margin: 0 }}>{s.about}</p>
          </div>}
        </div>
        <TradePanel d={d} reload={load} />
      </div>
    </div>
  );
}

function Inner() {
  const id = useSearchParams().get('id');
  return id ? <Detail key={id} id={id} /> : <div className="sm-page"><p className="sm-empty">No stock selected.</p></div>;
}

export default function StockDetailPage() {
  return <ProtectedLayout><Suspense fallback={<div className="sm-page"><p className="sm-empty">Loading…</p></div>}><Inner /></Suspense></ProtectedLayout>;
}
