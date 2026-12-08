'use client';
// Super admin: give a member shares, and correct a holding. An assignment is
// not a purchase - nothing is charged against the member's profit - and it
// comes out of the shares still available on the market.
import React, { useEffect, useState } from 'react';
import { stocksAPI, formatEur } from '@/lib/api';

const errOf = (e: any, f: string) => e?.response?.data?.error || f;

export interface MemberOption { id: string; name: string; email: string }

export function AssignShares({ member, members, onDone, onCancel }: {
  member?: MemberOption; members?: MemberOption[]; onDone: () => void; onCancel?: () => void;
}) {
  const [stocks, setStocks] = useState<any[]>([]);
  const [userId, setUserId] = useState(member?.id || ''); const [listingId, setListingId] = useState('');
  const [shares, setShares] = useState(''); const [price, setPrice] = useState(''); const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { stocksAPI.market().then((r) => setStocks(r.data.stocks)).catch(() => setMsg({ ok: false, text: 'Could not load the listed stocks.' })); }, []);
  const stock = stocks.find((s) => s.id === listingId);
  const n = Number(shares) || 0;
  const unit = price !== '' ? Number(price) : stock?.sharePrice || 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      await stocksAPI.assign({ userId, listingId, shares: n, ...(price !== '' ? { price: Number(price) } : {}), note });
      setMsg({ ok: true, text: 'Shares assigned. The member has been notified.' });
      setShares(''); setPrice(''); setNote(''); onDone();
    } catch (er) { setMsg({ ok: false, text: errOf(er, 'Could not assign the shares.') }); } finally { setBusy(false); }
  };

  return (
    <form className="sm-card sm-form" onSubmit={submit} style={{ marginBottom: 18 }}>
      <label className="wide"><h3 style={{ margin: 0 }}>Assign shares{member ? ` to ${member.name}` : ''}</h3></label>
      {!member && (
        <label className="wide">Member *
          <select className="sm-select" required value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Choose a member…</option>
            {(members || []).map((m) => <option key={m.id} value={m.id}>{m.name} — {m.email}</option>)}
          </select></label>
      )}
      <label className="wide">Stock *
        <select className="sm-select" required value={listingId} onChange={(e) => setListingId(e.target.value)}>
          <option value="">Choose a listed project or company…</option>
          {stocks.map((s) => <option key={s.id} value={s.id}>{s.shortName} ({s.symbol}) — {formatEur(s.sharePrice)} · {s.availableShares.toLocaleString()} available</option>)}
        </select></label>
      <label>Shares *
        <input className="sm-input" type="number" min="1" step="1" required value={shares} onChange={(e) => setShares(e.target.value)} />
        {stock && <span className="hint">{stock.availableShares.toLocaleString()} shares are still available.</span>}</label>
      <label>Price per share (EUR)
        <input className="sm-input" type="number" min="0.0001" step="0.0001" placeholder={stock ? String(stock.sharePrice) : 'Current share price'} value={price} onChange={(e) => setPrice(e.target.value)} />
        <span className="hint">Leave empty to use the current share price. It sets the member&apos;s cost basis only.</span></label>
      <label className="wide">Note (shown in the stock ledger)
        <input className="sm-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <p className="sm-note wide" style={{ gridColumn: '1 / -1', margin: 0 }}>
        {n > 0 && stock ? `${n.toLocaleString()} × ${formatEur(unit)} = ${formatEur(n * unit)}. ` : ''}
        Nothing is deducted from the member&apos;s profit or wallet.
      </p>
      <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 10 }}>
        <button className="sm-btn" style={{ width: 'auto', marginTop: 0, padding: '10px 22px' }} disabled={busy || !userId || !listingId || n < 1}>{busy ? 'Assigning…' : 'Assign shares'}</button>
        {onCancel && <button type="button" className="sm-btn ghost" style={{ width: 'auto', marginTop: 0, padding: '10px 22px' }} onClick={onCancel}>Close</button>}
      </div>
      {msg && <p className={`sm-msg ${msg.ok ? 'ok' : 'err'}`} role="status" style={{ gridColumn: '1 / -1' }}>{msg.text}</p>}
    </form>
  );
}

export function EditHolding({ holding, onDone, onCancel }: { holding: any; onDone: () => void; onCancel: () => void }) {
  const [shares, setShares] = useState(String(holding.shares)); const [avg, setAvg] = useState(String(holding.avgPrice));
  const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const n = Number(shares);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (n === 0 && !window.confirm(`Remove all ${holding.symbol} shares from this member? Nothing is paid out for them.`)) return;
    setBusy(true); setErr('');
    try { await stocksAPI.editHolding(holding.holdingId, { shares: n, avgPrice: avg === '' ? undefined : Number(avg), note }); onDone(); }
    catch (er) { setErr(errOf(er, 'Could not update the holding.')); } finally { setBusy(false); }
  };
  return (
    <form className="sm-card sm-form" onSubmit={submit} style={{ marginBottom: 18 }}>
      <label className="wide"><h3 style={{ margin: 0 }}>Edit {holding.shortName} ({holding.symbol})</h3></label>
      <label>Shares held
        <input className="sm-input" type="number" min="0" step="1" required value={shares} onChange={(e) => setShares(e.target.value)} />
        <span className="hint">Set to 0 to remove the holding.</span></label>
      <label>Average price paid (EUR)
        <input className="sm-input" type="number" min="0.0001" step="0.0001" value={avg} onChange={(e) => setAvg(e.target.value)} />
        <span className="hint">Changes the cost basis and returns shown to the member.</span></label>
      <label className="wide">Note (shown in the stock ledger)
        <input className="sm-input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <p className="sm-note" style={{ gridColumn: '1 / -1', margin: 0 }}>A correction, not a sale: no money moves in the stock wallet or the main wallet.</p>
      <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 10 }}>
        <button className="sm-btn" style={{ width: 'auto', marginTop: 0, padding: '10px 22px' }} disabled={busy || !Number.isInteger(n) || n < 0}>{busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className="sm-btn ghost" style={{ width: 'auto', marginTop: 0, padding: '10px 22px' }} onClick={onCancel}>Cancel</button>
      </div>
      {err && <p className="sm-msg err" role="status" style={{ gridColumn: '1 / -1' }}>{err}</p>}
    </form>
  );
}
