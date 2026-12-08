'use client';
// src/app/stocks/page.tsx
//
// The stock market: every listed project and company, the member's own
// stock investment (holdings, stock wallet, ledger), and the news and events feed.
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import ProtectedLayout from '@/components/layout/ProtectedLayout';
import StockPosts, { Post } from '@/components/stocks/StockPosts';
import MarketTicker from '@/components/stocks/MarketTicker';
import { FlashPrice, Pill, Sparkline } from '@/components/stocks/LiveBits';
import { useLiveMarket, LiveView } from '@/lib/liveMarket';
import { arrow, dir, fmtPct } from '@/components/stocks/PriceChart';
import { stocksAPI, formatEur } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isAdminRole } from '@/lib/roles';
import StockInvestment from '@/components/stocks/StockInvestment';
import { useHashTab } from '@/lib/useHashTab';
import '@/styles/stocks.css';

export interface StockRow {
  id: string; symbol: string; shortName: string; shortDescription: string; industry: string; status: string;
  sharePrice: number; dayChange: number; dayChangePct: number; valuation: number; availableShares: number; marketShares: number;
}

const TABS = ['market', 'portfolio', 'news'] as const;
type Tab = typeof TABS[number];
const SORTS = [['', 'A–Z'], ['gainers', 'Top gainers'], ['losers', 'Top losers'], ['cap', 'Market cap'], ['price', 'Share price']];
const pretty = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w|\s\w/g, (m) => m.toUpperCase());

function StockCard({ s, v }: { s: StockRow; v: LiveView }) {
  return (
    <Link href={`/stocks/detail?id=${s.id}`} className={`sm-card sm-stock sm-${v.dir}`}>
      <div className="sm-stock-top">
        <div className="sm-badge">{s.symbol.slice(0, 3)}</div>
        <div className="sm-stock-id"><div className="sm-name">{s.shortName}</div><div className="sm-sym">{s.symbol} · {pretty(s.industry)}</div></div>
        <Pill v={v} />
      </div>
      <div className="sm-stock-px">
        <FlashPrice v={v} className="sm-px" />
        <span className="sm-mv">{arrow(v.change)} {v.change > 0 ? '+' : v.change < 0 ? '−' : ''}{formatEur(Math.abs(v.change))}</span>
      </div>
      <Sparkline values={v.history} dir={v.dir} id={s.id} />
      <div className="sm-meta"><span>Order price {formatEur(s.sharePrice)}</span><span>{s.status === 'HALTED' ? 'Halted' : `${s.availableShares.toLocaleString()} left`}</span></div>
    </Link>
  );
}

function Market() {
  const [rows, setRows] = useState<StockRow[]>([]);
  const [industries, setIndustries] = useState<string[]>([]);
  const [q, setQ] = useState(''); const [industry, setIndustry] = useState(''); const [sort, setSort] = useState('');
  const [loading, setLoading] = useState(true); const [err, setErr] = useState('');

  const get = useLiveMarket(rows.map((r) => ({ id: r.id, price: r.sharePrice })));
  const views = rows.map((r) => get(r.id, r.sharePrice));
  const up = views.filter((v) => v.dir === 'up').length;
  const down = views.filter((v) => v.dir === 'down').length;

  useEffect(() => {
    const id = setTimeout(() => {
      setLoading(true);
      stocksAPI.market({ q, industry, sort })
        .then((r) => { setRows(r.data.stocks); setIndustries(r.data.industries); setErr(''); })
        .catch(() => setErr('Could not load the market.'))
        .finally(() => setLoading(false));
    }, q ? 300 : 0);
    return () => clearTimeout(id);
  }, [q, industry, sort]);

  return (
    <>
      {rows.length > 0 && (
        <div className="sm-summary" aria-label="Market summary">
          <span><b>{rows.length}</b> listed</span>
          <span className="up">▲ <b>{up}</b> up</span>
          <span className="down">▼ <b>{down}</b> down</span>
          <span className="sm-live-note"><i className="sm-livedot" />Prices refresh every 2 seconds</span>
        </div>
      )}
      <div className="sm-bar">
        <input className="sm-input" placeholder="Search by name or symbol" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search stocks" />
        <select className="sm-select" value={industry} onChange={(e) => setIndustry(e.target.value)} aria-label="Industry">
          <option value="">All industries</option>{industries.map((i) => <option key={i} value={i}>{pretty(i)}</option>)}
        </select>
        <select className="sm-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      {err ? <p className="sm-empty">{err}</p> : loading && !rows.length ? <p className="sm-empty">Loading…</p>
        : !rows.length ? <p className="sm-empty">No stocks are listed yet.</p>
        : <div className="sm-grid-cards">{rows.map((s, i) => <StockCard key={s.id} s={s} v={views[i]} />)}</div>}
    </>
  );
}

function News() {
  const [kind, setKind] = useState('');
  const [posts, setPosts] = useState<Post[]>([]); const [page, setPage] = useState(1); const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const load = useCallback((p: number, k: string, append: boolean) => {
    setLoading(true);
    stocksAPI.news({ page: p, ...(k ? { kind: k } : {}) })
      .then((r) => { setPosts((cur) => (append ? [...cur, ...r.data.posts] : r.data.posts)); setPages(r.data.pages); setPage(p); })
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(1, kind, false); }, [kind, load]);
  return (
    <>
      <div className="sm-bar">
        <select className="sm-select" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
          <option value="">News, events and valuation updates</option><option value="NEWS">News</option><option value="EVENT">Events</option><option value="VALUATION">Valuation updates</option>
        </select>
      </div>
      <StockPosts posts={posts} showStock empty={loading ? 'Loading…' : 'Nothing has been posted yet.'} />
      {page < pages && <p style={{ textAlign: 'center', marginTop: 16 }}><button className="sm-btn sm ghost" disabled={loading} onClick={() => load(page + 1, kind, true)}>Load more</button></p>}
    </>
  );
}

function StocksContent() {
  const { user } = useAuth();
  const isAdmin = isAdminRole(user?.role);
  const [tab, setTab] = useHashTab<Tab>(TABS, 'market');
  const LABEL: Record<Tab, string> = { market: 'Market', portfolio: 'Stock investment', news: 'News & events' };
  const tabs = TABS.filter((t) => t !== 'portfolio' || !isAdmin);
  return (
    <div className="sm-page">
      <MarketTicker />
      <div className="sm-inner">
      <h1 className="sm-h1">Stock Market</h1>
      <p className="sm-sub">Shares in Trillion Business Community projects and companies. Request to buy and a super admin approves it; sale proceeds go to your stock wallet.</p>
      <div className="sm-tabs" role="tablist">
        {tabs.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'is-on' : ''} onClick={() => setTab(t)}>{LABEL[t]}</button>)}
        {isAdmin && <Link href="/admin/stocks" style={{ marginInlineStart: 'auto', alignSelf: 'center', fontSize: 14 }}>Manage listings →</Link>}
      </div>
      {tab === 'market' && <Market />}
      {tab === 'portfolio' && !isAdmin && <StockInvestment />}
      {tab === 'news' && <News />}
      </div>
    </div>
  );
}

export default function StocksPage() {
  return <ProtectedLayout><StocksContent /></ProtectedLayout>;
}
