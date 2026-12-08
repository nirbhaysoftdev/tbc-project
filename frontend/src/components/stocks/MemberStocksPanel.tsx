'use client';
// A member's complete stock picture for the super admin, shown on the member's
// profile: holdings (editable), assigning more shares, the stock wallet, requests
// and the stock ledger. The main wallet and transactions are on the same page.
import React, { useCallback, useEffect, useState } from 'react';
import { stocksAPI, formatEur } from '@/lib/api';
import StockHoldingsTable from './StockHoldingsTable';
import { AssignShares, EditHolding } from './StockAssign';
import { arrow, dir, fmtPct } from './PriceChart';
import '@/styles/stocks.css';

const when = (d: string) => new Date(d).toLocaleString();
const KIND: Record<string, string> = { BUY: 'Buy', SELL: 'Sell', WITHDRAWAL: 'Withdrawal', ASSIGN: 'Assigned', ADJUST: 'Adjusted' };

export default function MemberStocksPanel({ userId }: { userId: string }) {
  const [d, setD] = useState<any>(null); const [err, setErr] = useState('');
  const [assigning, setAssigning] = useState(false); const [editing, setEditing] = useState<any>(null);
  const load = useCallback(() => { stocksAPI.memberStocks(userId).then((r) => { setD(r.data); setErr(''); }).catch((e) => setErr(e?.response?.data?.error || 'Could not load this member’s stocks.')); }, [userId]);
  useEffect(() => { load(); }, [load]);

  if (err) return <p className="sm-empty">{err}</p>;
  if (!d) return <p className="sm-empty">Loading…</p>;
  const s = d.summary; const w = d.stockWallet;
  const done = () => { setAssigning(false); setEditing(null); load(); };

  return (
    <div className="sm-page" style={{ padding: 0 }}>
      <div className="sm-kpis">
        <div className="sm-kpi"><span>Shares held</span><strong>{s.shares.toLocaleString()}</strong></div>
        <div className="sm-kpi"><span>Invested</span><strong>{formatEur(s.invested)}</strong></div>
        <div className="sm-kpi"><span>Total valuation</span><strong>{formatEur(s.value)}</strong></div>
        <div className={`sm-kpi sm-${dir(s.returns)}`}><span>Returns</span><strong className="sm-mv">{arrow(s.returns)} {formatEur(Math.abs(s.returns))} ({fmtPct(s.returnsPct)})</strong></div>
        <div className="sm-kpi"><span>Stock wallet</span><strong>{formatEur(w.balance)}</strong></div>
      </div>

      {assigning && <AssignShares member={d.member} onDone={done} onCancel={() => setAssigning(false)} />}
      {editing && <EditHolding holding={editing} onDone={done} onCancel={() => setEditing(null)} />}

      <div className="sm-card" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <h3 style={{ margin: 0 }}>Holdings</h3>
          {!assigning && <button className="sm-btn" style={{ width: 'auto', marginTop: 0, padding: '8px 16px' }} onClick={() => { setEditing(null); setAssigning(true); }}>Assign shares</button>}
        </div>
        <StockHoldingsTable holdings={d.holdings} total={s.value} empty="This member does not hold any shares."
          renderAction={(h) => <button className="sm-btn sm ghost" style={{ width: 'auto', marginTop: 0 }} onClick={() => { setAssigning(false); setEditing(h); }}>Edit</button>} />
        <p className="sm-note">Assigning or editing shares never changes the member&apos;s profit or wallet; it is recorded in the stock ledger below.</p>
      </div>

      {d.pendingBuys.length > 0 && (
        <div className="sm-card sm-scroll" style={{ marginBottom: 18 }}>
          <h3>Pending purchase requests</h3>
          <table className="sm-table"><thead><tr><th>Stock</th><th className="num">Shares</th><th className="num">Estimate</th><th>Requested</th></tr></thead>
            <tbody>{d.pendingBuys.map((r: any) => <tr key={r.id}><td><strong>{r.shortName}</strong> <small>{r.symbol}</small></td><td className="num">{r.shares}</td><td className="num">≈ {formatEur(r.quotedAmount)}</td><td>{when(r.createdAt)}</td></tr>)}</tbody></table>
        </div>
      )}

      <div className="sm-card sm-scroll">
        <h3>Stock ledger</h3>
        {!d.ledger.length ? <p className="sm-empty">No stock activity yet.</p> : (
          <table className="sm-table"><thead><tr><th>Date</th><th>Type</th><th>Details</th><th className="num">Stock wallet</th><th className="num">Balance</th></tr></thead>
            <tbody>{d.ledger.map((e: any) => (
              <tr key={e.id}><td>{when(e.createdAt)}</td><td>{KIND[e.kind] || e.kind}</td><td>{e.description}</td>
                <td className={`num sm-${dir(e.walletDelta)}`}>{e.walletDelta === 0 ? '—' : `${e.walletDelta > 0 ? '+' : '−'}${formatEur(Math.abs(e.walletDelta))}`}</td>
                <td className="num">{formatEur(e.balanceAfter)}</td></tr>))}</tbody></table>)}
      </div>
    </div>
  );
}
