'use client';
// Super admin queue: member buy requests and stock wallet withdrawals.
import React, { useCallback, useEffect, useState } from 'react';
import { stocksAPI, formatEur } from '@/lib/api';

const errOf = (e: any, f: string) => e?.response?.data?.error || f;
const when = (d: string) => new Date(d).toLocaleString();
const STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];

export default function StockRequestsAdmin({ onCount }: { onCount?: (n: number) => void }) {
  const [status, setStatus] = useState('PENDING');
  const [d, setD] = useState<any>(null); const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    stocksAPI.requests(status).then((r) => { setD(r.data); onCount?.(r.data.pending.buy + r.data.pending.withdrawal); })
      .catch(() => setMsg({ ok: false, text: 'Could not load requests.' }));
  }, [status, onCount]);
  useEffect(() => { load(); }, [load]);

  const decide = async (kind: 'buy-requests' | 'withdrawals', id: string, action: 'approve' | 'reject', label: string) => {
    let reason: string | undefined;
    if (action === 'reject') { reason = window.prompt(`Why is this ${label} being rejected? The member will see this.`) || ''; if (!reason.trim()) return; }
    else if (!window.confirm(`Approve this ${label}?`)) return;
    setBusy(id); setMsg(null);
    try { await stocksAPI.decideRequest(kind, id, action, reason); setMsg({ ok: true, text: `Request ${action === 'approve' ? 'approved' : 'rejected'}.` }); load(); }
    catch (e) { setMsg({ ok: false, text: errOf(e, 'That did not work.') }); } finally { setBusy(''); }
  };

  const acts = (kind: 'buy-requests' | 'withdrawals', r: any, label: string) => r.status === 'PENDING' && (
    <div className="sm-actions">
      <button className="sm-btn sm" disabled={busy === r.id} onClick={() => decide(kind, r.id, 'approve', label)}>Approve</button>
      <button className="sm-btn sm danger" disabled={busy === r.id} onClick={() => decide(kind, r.id, 'reject', label)}>Reject</button>
    </div>);
  const state = (r: any) => <><span className={`sm-status ${r.status}`}>{r.status}</span>{r.rejectReason && <><br /><small className="sm-mv down">{r.rejectReason}</small></>}</>;

  return (
    <>
      <div className="sm-bar">
        <select className="sm-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          {STATUSES.map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}
        </select>
      </div>
      {msg && <p className={`sm-msg ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</p>}
      {!d ? <p className="sm-empty">Loading…</p> : <>
        <div className="sm-card sm-scroll" style={{ marginBottom: 18 }}>
          <h3>Share purchases</h3>
          {!d.buyRequests.length ? <p className="sm-empty">No purchase requests.</p> : (
            <table className="sm-table"><thead><tr><th>Member</th><th>Request</th><th className="num">Quoted</th><th className="num">At current price</th><th className="num">Member profit</th><th>Status</th><th /></tr></thead>
              <tbody>{d.buyRequests.map((r: any) => (
                <tr key={r.id}><td><strong>{r.member.name}</strong><br /><small>{r.member.email}</small><br /><small>{when(r.createdAt)}</small></td>
                  <td>{r.shares} × {r.symbol}{r.listingStatus === 'HALTED' && <> <span className="sm-tag halt">HALTED</span></>}{r.note && <><br /><small>{r.note}</small></>}</td>
                  <td className="num">{formatEur(r.quotedAmount)}<br /><small>@ {formatEur(r.quotedPrice)}</small></td>
                  <td className="num">{formatEur(r.currentAmount)}<br /><small>@ {formatEur(r.currentPrice)}</small></td>
                  <td className="num">{r.memberAvailableProfit == null ? '—' : formatEur(r.memberAvailableProfit)}</td>
                  <td>{state(r)}</td><td>{acts('buy-requests', r, 'purchase')}</td></tr>))}</tbody></table>)}
        </div>
        <div className="sm-card sm-scroll">
          <h3>Stock wallet withdrawals</h3>
          {!d.withdrawals.length ? <p className="sm-empty">No withdrawal requests.</p> : (
            <table className="sm-table"><thead><tr><th>Member</th><th className="num">Amount</th><th className="num">Stock wallet</th><th>Note</th><th>Status</th><th /></tr></thead>
              <tbody>{d.withdrawals.map((r: any) => (
                <tr key={r.id}><td><strong>{r.member.name}</strong><br /><small>{r.member.email}</small><br /><small>{when(r.createdAt)}</small></td>
                  <td className="num">{formatEur(r.amount)}</td><td className="num">{formatEur(r.memberStockBalance)}</td><td>{r.note || '—'}</td>
                  <td>{state(r)}</td><td>{acts('withdrawals', r, 'withdrawal')}</td></tr>))}</tbody></table>)}
        </div>
      </>}
    </>
  );
}
