'use client';
// src/app/my-stocks/page.tsx
//
// The member's Stocks section: each project or company they hold shares in,
// the shares held, today's share value and what the holding is worth, with the
// total valuation underneath. Buying, selling and the stock wallet stay on
// /stocks.
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import ProtectedLayout from '@/components/layout/ProtectedLayout';
import StockHoldingsTable from '@/components/stocks/StockHoldingsTable';
import { arrow, dir, fmtPct } from '@/components/stocks/PriceChart';
import { stocksAPI, formatEur } from '@/lib/api';
import '@/styles/stocks.css';

function Content() {
  const [d, setD] = useState<any>(null); const [err, setErr] = useState('');
  useEffect(() => {
    const load = () => stocksAPI.portfolio().then((r) => { setD(r.data); setErr(''); }).catch(() => setErr('Could not load your stocks.'));
    load();
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30_000);
    return () => clearInterval(id);
  }, []);
  const s = d?.summary;
  return (
    <div className="sm-page"><div className="sm-inner">
      <h1 className="sm-h1">Stocks</h1>
      <p className="sm-sub">The shares you hold in Trillion Business Community projects and companies, valued at today&apos;s share price.</p>
      {err ? <p className="sm-empty">{err}</p> : !d ? <p className="sm-empty">Loading…</p> : (
        <>
          <div className="sm-kpis">
            <div className="sm-kpi"><span>Total valuation</span><strong>{formatEur(s.value)}</strong></div>
            <div className="sm-kpi"><span>Shares held</span><strong>{s.shares.toLocaleString()}</strong></div>
            <div className="sm-kpi"><span>Invested</span><strong>{formatEur(s.invested)}</strong></div>
            <div className={`sm-kpi sm-${dir(s.returns)}`}><span>Returns</span><strong className="sm-mv">{arrow(s.returns)} {formatEur(Math.abs(s.returns))} ({fmtPct(s.returnsPct)})</strong></div>
          </div>
          <div className="sm-card" style={{ marginBottom: 18 }}>
            <h3>Your holdings</h3>
            <StockHoldingsTable holdings={d.holdings} total={s.value} empty="You do not hold any shares yet." />
            <p className="sm-note">Total value is shares × the current share price, so it moves when a stock&apos;s valuation is updated.</p>
          </div>
          <p><Link href="/stocks">Browse the stock market →</Link> &nbsp;·&nbsp; <Link href="/stocks#portfolio">Stock wallet, requests and ledger →</Link></p>
        </>
      )}
    </div></div>
  );
}

export default function MyStocksPage() {
  return <ProtectedLayout><Content /></ProtectedLayout>;
}
