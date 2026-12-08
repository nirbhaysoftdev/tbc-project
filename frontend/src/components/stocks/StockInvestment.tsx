'use client';
// The member's "Stock investment" section: what they hold and what it is worth
// now, the separate stock wallet (sale proceeds) with its withdrawal requests,
// pending buy requests, and the stock ledger - none of which touch the main
// wallet's transaction list.
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { stocksAPI, formatEur } from '@/lib/api';
import { arrow, dir, fmtPct } from './PriceChart';

const errOf = (e: any, f: string) => e?.response?.data?.error || f;
const when = (d: string) => new Date(d).toLocaleString();
const KIND: Record<string, string> = { BUY: 'Buy', SELL: 'Sell', WITHDRAWAL: 'Withdrawal', ASSIGN: 'Assigned', ADJUST: 'Adjusted' };

function WalletCard({ w, reload }: { w: any; reload: () => void }) {
  const [amount, setAmount] = useState(''); const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const n = Number(amount) || 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      await stocksAPI.withdraw(n, note);
      setMsg({ ok: true, text: 'Withdrawal requested. A super admin has to approve it before the amount leaves your stock wallet.' });
      setAmount(''); setNote(''); reload();
    } catch (er) { setMsg({ ok: false, text: errOf(er, 'Could not send the request.') }); } finally { setBusy(false); }
  };
  return (
    <div className="sm-card" style={{ marginBottom: 18 }}>
      <h3>Stock wallet</h3>
      <p className="sm-note" style={{ marginTop: 0 }}>Money from shares you sell lands here, separate from your main wallet. Withdrawing it needs super admin approval.</p>
      <div className="sm-kpis" style={{ marginBottom: 12 }}>
        <div className="sm-kpi"><span>Balance</span><strong>{formatEur(w.balance)}</strong></div>
        <div className="sm-kpi"><span>Pending withdrawal</span><strong>{formatEur(w.pendingWithdrawal)}</strong></div>
        <div className="sm-kpi"><span>Available to withdraw</span><strong>{formatEur(w.available)}</strong></div>
        <div className="sm-kpi"><span>Withdrawn so far</span><strong>{formatEur(w.totalWithdrawn)}</strong></div>
      </div>
      <form onSubmit={submit} className="sm-bar" style={{ alignItems: 'center' }}>
        <input className="sm-input" type="number" min="0.01" step="0.01" placeholder="Amount (EUR)" aria-label="Amount to withdraw" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <input className="sm-input" placeholder="Note (optional)" aria-label="Note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="sm-btn" disabled={busy || n <= 0 || n > w.available}>{busy ? 'Sending…' : 'Request withdrawal'}</button>
      </form>
      {n > w.available && <p className="sm-msg err">Only {formatEur(w.available)} is available.</p>}
      {msg && <p className={`sm-msg ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</p>}
    </div>
  );
}

function Requests({ onChange }: { onChange: () => void }) {
  const [d, setD] = useState<any>(null); const [busy, setBusy] = useState('');
  const load = useCallback(() => { stocksAPI.myRequests().then((r) => setD(r.data)).catch(() => setD({ buyRequests: [], withdrawals: [] })); }, []);
  useEffect(() => { load(); }, [load, onChange]);
  if (!d) return null;
  const rows = [
    ...d.buyRequests.map((r: any) => ({ key: `b${r.id}`, id: r.id, type: 'buy', at: r.createdAt, what: `Buy ${r.shares} × ${r.symbol}`, amount: r.quotedAmount, est: true, ...r })),
    ...d.withdrawals.map((r: any) => ({ key: `w${r.id}`, id: r.id, type: 'withdrawal', at: r.createdAt, what: 'Stock wallet withdrawal', amount: r.amount, est: false, ...r })),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  const cancel = async (r: any) => {
    setBusy(r.key);
    try { await (r.type === 'buy' ? stocksAPI.cancelBuy(r.id) : stocksAPI.cancelWithdrawal(r.id)); load(); onChange(); } finally { setBusy(''); }
  };
  return (
    <div className="sm-card sm-scroll" style={{ marginBottom: 18 }}>
      <h3>My requests</h3>
      {!rows.length ? <p className="sm-empty">No requests yet. Buying shares and withdrawing from the stock wallet both need approval.</p> : (
        <table className="sm-table"><thead><tr><th>Date</th><th>Request</th><th className="num">Amount</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key}><td>{when(r.at)}</td><td>{r.what}{r.note && <><br /><small>{r.note}</small></>}</td>
              <td className="num">{r.est ? '≈ ' : ''}{formatEur(r.amount)}</td>
              <td><span className={`sm-status ${r.status}`}>{r.status}</span>{r.status === 'REJECTED' && r.rejectReason && <><br /><small className="sm-mv down">{r.rejectReason}</small></>}</td>
              <td>{r.status === 'PENDING' && <button className="sm-btn sm ghost" disabled={busy === r.key} onClick={() => cancel(r)}>Cancel</button>}</td></tr>))}</tbody></table>)}
      <p className="sm-note">A purchase is priced at the share price when it is approved, so the final cost can differ slightly from the estimate.</p>
    </div>
  );
}

function Ledger({ stamp }: { stamp: number }) {
  const [page, setPage] = useState(1); const [d, setD] = useState<any>(null);
  useEffect(() => { stocksAPI.ledger(page).then((r) => setD(r.data)).catch(() => {}); }, [page, stamp]);
  if (!d) return null;
  return (
    <div className="sm-card sm-scroll">
      <h3>Stock ledger</h3>
      {!d.entries.length ? <p className="sm-empty">No stock activity yet.</p> : (
        <table className="sm-table"><thead><tr><th>Date</th><th>Type</th><th>Details</th><th className="num">Stock wallet</th><th className="num">Balance</th></tr></thead>
          <tbody>{d.entries.map((e: any) => (
            <tr key={e.id}><td>{when(e.createdAt)}</td>
              <td><span className={`sm-mv ${e.kind === 'SELL' ? 'up' : e.kind === 'WITHDRAWAL' ? 'down' : ''}`}>{KIND[e.kind]}</span></td>
              <td>{e.description}</td>
              <td className={`num sm-${dir(e.walletDelta)}`}>{e.walletDelta === 0 ? '—' : `${e.walletDelta > 0 ? '+' : '−'}${formatEur(Math.abs(e.walletDelta))}`}</td>
              <td className="num">{formatEur(e.balanceAfter)}</td></tr>))}</tbody></table>)}
      {d.pages > 1 && <p style={{ textAlign: 'center' }}>
        <button className="sm-btn sm ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>{' '}
        <button className="sm-btn sm ghost" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Next</button></p>}
      <p className="sm-note">Purchases are approved by a super admin and recorded here with no stock wallet movement.</p>
    </div>
  );
}

export default function StockInvestment() {
  const [d, setD] = useState<any>(null); const [err, setErr] = useState(''); const [stamp, setStamp] = useState(0);
  const load = useCallback(() => { stocksAPI.portfolio().then((r) => { setD(r.data); setStamp((x) => x + 1); }).catch(() => setErr('Could not load your stock investment.')); }, []);
  useEffect(() => { load(); }, [load]);
  if (err) return <p className="sm-empty">{err}</p>;
  if (!d) return <p className="sm-empty">Loading…</p>;
  const s = d.summary;
  return (
    <>
      <div className="sm-kpis">
        <div className="sm-kpi"><span>Shares held</span><strong>{s.shares.toLocaleString()}</strong></div>
        <div className="sm-kpi"><span>Invested</span><strong>{formatEur(s.invested)}</strong></div>
        <div className="sm-kpi"><span>Current valuation</span><strong>{formatEur(s.value)}</strong></div>
        <div className={`sm-kpi sm-${dir(s.returns)}`}><span>Returns</span><strong className="sm-mv">{arrow(s.returns)} {formatEur(Math.abs(s.returns))} ({fmtPct(s.returnsPct)})</strong></div>
      </div>
      <div className="sm-card sm-scroll" style={{ marginBottom: 18 }}>
        <h3>Holdings</h3>
        {!d.holdings.length ? <p className="sm-empty">You do not hold any shares yet.</p> : (
          <table className="sm-table"><thead><tr><th>Stock</th><th className="num">Shares</th><th className="num">Avg price</th><th className="num">Price</th><th className="num">Invested</th><th className="num">Valuation</th><th className="num">Returns</th></tr></thead>
            <tbody>{d.holdings.map((h: any) => (
              <tr key={h.listingId}>
                <td><Link href={`/stocks/detail?id=${h.listingId}`}><strong>{h.shortName}</strong></Link><br /><small>{h.symbol}</small></td>
                <td className="num">{h.shares}</td><td className="num">{formatEur(h.avgPrice)}</td><td className="num">{formatEur(h.price)}</td>
                <td className="num">{formatEur(h.invested)}</td><td className="num">{formatEur(h.value)}</td>
                <td className={`num sm-${dir(h.returns)}`}><span className="sm-mv">{arrow(h.returns)} {formatEur(Math.abs(h.returns))} ({fmtPct(h.returnsPct)})</span></td>
              </tr>))}</tbody></table>)}
        <p className="sm-note">Valuation is shares × the current share price, so it rises and falls when a stock&apos;s valuation is updated.</p>
      </div>
      <WalletCard w={d.stockWallet} reload={load} />
      <Requests onChange={load} />
      <Ledger stamp={stamp} />
    </>
  );
}
