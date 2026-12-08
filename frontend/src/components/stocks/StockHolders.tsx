'use client';
// Super admin register: every member with the shares they hold and what those
// are worth now. A row opens the member's profile at its Stocks tab.
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { stocksAPI, formatEur } from '@/lib/api';
import { AssignShares } from './StockAssign';

export default function StockHolders() {
  const [q, setQ] = useState(''); const [holdersOnly, setHoldersOnly] = useState(false);
  const [d, setD] = useState<any>(null); const [err, setErr] = useState(''); const [assigning, setAssigning] = useState(false);

  const load = useCallback(() => {
    stocksAPI.holders(q.trim()).then((r) => { setD(r.data); setErr(''); }).catch(() => setErr('Could not load the members.'));
  }, [q]);
  useEffect(() => { const id = setTimeout(load, q ? 300 : 0); return () => clearTimeout(id); }, [load, q]);

  const rows = (d?.members || []).filter((m: any) => !holdersOnly || m.shares > 0);
  return (
    <>
      {d && (
        <div className="sm-kpis">
          <div className="sm-kpi"><span>Members</span><strong>{d.totals.members.toLocaleString()}</strong></div>
          <div className="sm-kpi"><span>Holding shares</span><strong>{d.totals.holders.toLocaleString()}</strong></div>
          <div className="sm-kpi"><span>Shares held</span><strong>{d.totals.shares.toLocaleString()}</strong></div>
          <div className="sm-kpi"><span>Total valuation</span><strong>{formatEur(d.totals.value)}</strong></div>
        </div>
      )}
      {assigning && <AssignShares members={d?.members || []} onDone={load} onCancel={() => setAssigning(false)} />}
      <div className="sm-bar">
        <input className="sm-input" placeholder="Search by name or email" aria-label="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14, color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={holdersOnly} onChange={(e) => setHoldersOnly(e.target.checked)} /> Only members with shares
        </label>
        {!assigning && <button className="sm-btn" style={{ width: 'auto', marginTop: 0, padding: '9px 18px' }} onClick={() => setAssigning(true)}>Assign shares</button>}
      </div>
      {err ? <p className="sm-empty">{err}</p> : !d ? <p className="sm-empty">Loading…</p> : !rows.length ? <p className="sm-empty">No members found.</p> : (
        <div className="sm-card sm-scroll">
          <table className="sm-table">
            <thead><tr><th>Member</th><th>Email</th><th className="num">Stocks</th><th className="num">Shares held</th><th className="num">Valuation</th></tr></thead>
            <tbody>{rows.map((m: any) => (
              <tr key={m.id}>
                <td><Link href={`/admin/members/detail?id=${m.id}#stocks`}><strong>{m.name}</strong></Link></td>
                <td>{m.email}</td>
                <td className="num">{m.stocks}</td>
                <td className="num">{m.shares.toLocaleString()}</td>
                <td className="num">{formatEur(m.value)}</td>
              </tr>))}</tbody>
          </table>
          <p className="sm-note">Valuation is shares × the current share price. Select a member to see their wallet, transactions and every share detail.</p>
        </div>
      )}
    </>
  );
}
