'use client';
// Stock market administration. Admins draft listings and post valuation
// updates and news; only a super admin approves a listing or halts trading.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { stocksAPI, formatEur } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isSuperAdminRole } from '@/lib/roles';
import { useHashTab } from '@/lib/useHashTab';
import { arrow, dir, fmtPct } from './PriceChart';
import StockRequestsAdmin from './StockRequestsAdmin';
import StockHolders from './StockHolders';

const TABS = ['listings', 'new', 'update', 'approvals', 'requests', 'holders'] as const;
type Tab = typeof TABS[number];
const pretty = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w|\s\w/g, (m) => m.toUpperCase());
const errOf = (e: any, f: string) => e?.response?.data?.error || f;

interface Listing {
  id: string; symbol: string; shortName: string; shortDescription: string; sourceType: 'PROJECT' | 'COMPANY';
  projectId: string | null; companyId: string | null; industry: string; mdCeo: string; foundedAt: string; about: string;
  totalShares: number; marketShares: number; soldShares: number; valuation: number; sharePrice: number;
  revenue: number; netProfit: number; status: string; rejectReason: string | null;
}
interface Source { id: string; name: string; industry: string; valuation: number | null; establishedAt: string | null; listed: boolean }

const EMPTY = { sourceKey: '', symbol: '', shortName: '', shortDescription: '', industry: '', mdCeo: '', foundedAt: '', about: '', totalShares: '', marketShares: '', revenue: '', netProfit: '' };

function Notice({ m }: { m: { ok: boolean; text: string } | null }) {
  return m ? <p className={`sm-msg ${m.ok ? 'ok' : 'err'}`} role="status">{m.text}</p> : null;
}

// ── Listing form ───────────────────────────────
function ListingForm({ sources, editing, onDone }: { sources: { projects: Source[]; companies: Source[] }; editing: Listing | null; onDone: () => void }) {
  const [f, setF] = useState<Record<string, string>>(EMPTY);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!editing) { setF(EMPTY); return; }
    setF({
      sourceKey: `${editing.sourceType}:${editing.projectId || editing.companyId}`, symbol: editing.symbol, shortName: editing.shortName,
      shortDescription: editing.shortDescription, industry: editing.industry, mdCeo: editing.mdCeo, foundedAt: editing.foundedAt.slice(0, 10),
      about: editing.about, totalShares: String(editing.totalShares), marketShares: String(editing.marketShares),
      revenue: String(editing.revenue), netProfit: String(editing.netProfit),
    });
  }, [editing]);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((c) => ({ ...c, [k]: e.target.value }));
  const [type, id] = f.sourceKey.split(':');
  const src = useMemo(() => (type === 'PROJECT' ? sources.projects : sources.companies).find((s) => s.id === id), [type, id, sources]);

  const pickSource = (key: string) => {
    const [t, i] = key.split(':');
    const s = (t === 'PROJECT' ? sources.projects : sources.companies).find((x) => x.id === i);
    setF((c) => ({ ...c, sourceKey: key, ...(s ? { shortName: c.shortName || s.name, industry: s.industry, foundedAt: c.foundedAt || (s.establishedAt || '').slice(0, 10) } : {}) }));
  };

  const price = src?.valuation && Number(f.totalShares) > 0 ? src.valuation / Number(f.totalShares) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    const body = { ...f, sourceType: type, sourceId: id };
    try {
      if (editing) await stocksAPI.update(editing.id, body); else await stocksAPI.create(body);
      setMsg({ ok: true, text: editing ? 'Resubmitted for approval.' : 'Submitted. A super admin has to approve it before it goes live.' });
      if (!editing) setF(EMPTY);
      onDone();
    } catch (er) { setMsg({ ok: false, text: errOf(er, 'Could not save the listing.') }); } finally { setBusy(false); }
  };

  const opt = (list: Source[], t: string) => list.filter((s) => !s.listed || (editing && `${editing.sourceType}:${editing.projectId || editing.companyId}` === `${t}:${s.id}`))
    .map((s) => <option key={s.id} value={`${t}:${s.id}`}>{s.name}{s.valuation ? '' : ' (no valuation)'}</option>);

  return (
    <form className="sm-card sm-form" onSubmit={submit}>
      <label className="wide">Project or company *
        <select className="sm-select" required value={f.sourceKey} onChange={(e) => pickSource(e.target.value)}>
          <option value="">Choose what to list…</option>
          <optgroup label="Projects">{opt(sources.projects, 'PROJECT')}</optgroup>
          <optgroup label="Companies">{opt(sources.companies, 'COMPANY')}</optgroup>
        </select></label>
      <label>Valuation (from {type === 'COMPANY' ? 'company' : 'project'})
        <input className="sm-input" readOnly value={src?.valuation ? formatEur(src.valuation) : ''} placeholder="Fetched from the selection" />
        <span className="hint">Set on the {type === 'COMPANY' ? 'company' : 'project'} page. Re-read when the listing is approved.</span></label>
      <label>Share price (valuation ÷ total shares)<input className="sm-input" readOnly value={price ? formatEur(price) : ''} /></label>
      <label>Ticker symbol *<input className="sm-input" required maxLength={8} value={f.symbol} onChange={set('symbol')} placeholder="e.g. ALAD" style={{ textTransform: 'uppercase' }} /></label>
      <label>Short name *<input className="sm-input" required maxLength={60} value={f.shortName} onChange={set('shortName')} /></label>
      <label className="wide">Short description *<input className="sm-input" required maxLength={300} value={f.shortDescription} onChange={set('shortDescription')} /></label>
      <label>Total shares *<input className="sm-input" required type="number" min="1" step="1" value={f.totalShares} onChange={set('totalShares')} /></label>
      <label>Market shares *<input className="sm-input" required type="number" min="1" step="1" value={f.marketShares} onChange={set('marketShares')} />
        <span className="hint">The part members may buy. Cannot exceed total shares.</span></label>
      <label>Industry *<input className="sm-input" required value={f.industry} onChange={set('industry')} /></label>
      <label>MD / CEO *<input className="sm-input" required value={f.mdCeo} onChange={set('mdCeo')} /></label>
      <label>Founded *<input className="sm-input" required type="date" value={f.foundedAt} onChange={set('foundedAt')} /></label>
      <label>Annual revenue (€) *<input className="sm-input" required type="number" step="any" value={f.revenue} onChange={set('revenue')} /></label>
      <label>Annual net profit (€) *<input className="sm-input" required type="number" step="any" value={f.netProfit} onChange={set('netProfit')} /></label>
      <label className="wide">About *<textarea className="sm-textarea" required value={f.about} onChange={set('about')} /></label>
      <div className="wide" style={{ gridColumn: '1 / -1' }}>
        <button className="sm-btn" style={{ width: 'auto', padding: '11px 26px' }} disabled={busy}>{busy ? 'Saving…' : editing ? 'Resubmit for approval' : 'Submit for approval'}</button>
        {editing && <button type="button" className="sm-btn ghost" style={{ width: 'auto', padding: '11px 20px', marginInlineStart: 8 }} onClick={onDone}>Cancel</button>}
        <Notice m={msg} />
      </div>
    </form>
  );
}

// ── Valuation / news ───────────────────────────
function UpdateForm({ listings, onDone }: { listings: Listing[]; onDone: () => void }) {
  const live = listings.filter((l) => l.status === 'LISTED' || l.status === 'HALTED');
  const [id, setId] = useState(''); const [kind, setKind] = useState<'VALUATION' | 'NEWS' | 'EVENT'>('VALUATION');
  const [f, setF] = useState<Record<string, string>>({ valuation: '', revenue: '', netProfit: '', title: '', shortDescription: '', description: '', tags: '', eventDate: '' });
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const l = live.find((x) => x.id === id);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((c) => ({ ...c, [k]: e.target.value }));

  useEffect(() => { if (!file) { setPreview(''); return; } const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u); }, [file]);

  const nv = Number(f.valuation); const np = l && nv > 0 ? nv / l.totalShares : null;
  const move = l && np ? ((np - l.sharePrice) / l.sharePrice) * 100 : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!l) return;
    if (!file) { setMsg({ ok: false, text: 'A feature image is required.' }); return; }
    setBusy(true); setMsg(null);
    const body = new FormData();
    const keys = ['title', 'shortDescription', 'description', 'tags', ...(kind === 'VALUATION' ? ['valuation', 'revenue', 'netProfit'] : []), ...(kind === 'EVENT' ? ['eventDate'] : [])];
    keys.forEach((k) => body.append(k, f[k]));
    if (kind !== 'VALUATION') body.append('kind', kind);
    body.append('image', file);
    try {
      await (kind === 'VALUATION' ? stocksAPI.valuation(l.id, body) : stocksAPI.addPost(l.id, body));
      setMsg({ ok: true, text: kind === 'VALUATION' ? `${l.symbol} repriced and the news is live.` : 'Posted.' });
      setF({ valuation: '', revenue: '', netProfit: '', title: '', shortDescription: '', description: '', tags: '', eventDate: '' }); setFile(null);
      onDone();
    } catch (er) { setMsg({ ok: false, text: errOf(er, 'Could not post.') }); } finally { setBusy(false); }
  };

  return (
    <form className="sm-card sm-form" onSubmit={submit}>
      <label>Stock *
        <select className="sm-select" required value={id} onChange={(e) => { setId(e.target.value); const x = live.find((v) => v.id === e.target.value); if (x) setF((c) => ({ ...c, revenue: String(x.revenue), netProfit: String(x.netProfit) })); }}>
          <option value="">Choose a listed stock…</option>{live.map((x) => <option key={x.id} value={x.id}>{x.symbol} — {x.shortName}</option>)}
        </select></label>
      <label>What are you posting? *
        <select className="sm-select" value={kind} onChange={(e) => setKind(e.target.value as any)}>
          <option value="VALUATION">Valuation update (reprices the stock)</option><option value="NEWS">News</option><option value="EVENT">Event</option></select></label>

      {kind === 'VALUATION' && l && <>
        <label>New valuation (€) * <span className="hint">Now {formatEur(l.valuation)}</span>
          <input className="sm-input" required type="number" min="1" step="any" value={f.valuation} onChange={set('valuation')} /></label>
        <label>New share price
          <input className="sm-input" readOnly value={np ? `${formatEur(np)}${move != null ? `  ${arrow(move)} ${fmtPct(move)}` : ''}` : ''} /></label>
        <label>Annual revenue (€)<input className="sm-input" type="number" step="any" value={f.revenue} onChange={set('revenue')} /></label>
        <label>Annual net profit (€)<input className="sm-input" type="number" step="any" value={f.netProfit} onChange={set('netProfit')} /></label>
      </>}
      {kind === 'EVENT' && <label>Event date *<input className="sm-input" required type="datetime-local" value={f.eventDate} onChange={set('eventDate')} /></label>}

      <label className="wide">Title *<input className="sm-input" required maxLength={160} value={f.title} onChange={set('title')} /></label>
      <label className="wide">Short description *<input className="sm-input" required maxLength={300} value={f.shortDescription} onChange={set('shortDescription')} /></label>
      <label className="wide">Description *<textarea className="sm-textarea" required value={f.description} onChange={set('description')} /></label>
      <label>Tags * <input className="sm-input" required value={f.tags} onChange={set('tags')} placeholder="growth, expansion" /><span className="hint">Comma separated, up to 10.</span></label>
      <label>Feature image *<input className="sm-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        {preview && <img className="sm-preview" src={preview} alt="Preview" />}</label>
      <div style={{ gridColumn: '1 / -1' }}>
        <button className="sm-btn" style={{ width: 'auto', padding: '11px 26px' }} disabled={busy || !l}>{busy ? 'Posting…' : kind === 'VALUATION' ? 'Update valuation & publish news' : 'Publish'}</button>
        {kind === 'VALUATION' && <p className="sm-note">The share price changes straight away and holders are notified. The {l?.sourceType === 'COMPANY' ? 'company' : 'project'}&apos;s own valuation is updated to match.</p>}
        <Notice m={msg} />
      </div>
    </form>
  );
}

// ── Table ──────────────────────────────────────
function Table({ rows, isSuper, act, edit, remove, busyId, only }: {
  rows: Listing[]; isSuper: boolean; act: (l: Listing, a: 'approve' | 'reject' | 'halt' | 'resume') => void;
  edit: (l: Listing) => void; remove: (l: Listing) => void; busyId: string; only?: string;
}) {
  const shown = only ? rows.filter((r) => r.status === only) : rows;
  if (!shown.length) return <p className="sm-empty">{only ? 'Nothing is waiting for approval.' : 'No listings yet. Create the first one.'}</p>;
  return (
    <div className="sm-card sm-scroll"><table className="sm-table">
      <thead><tr><th>Stock</th><th>Status</th><th className="num">Valuation</th><th className="num">Price</th><th className="num">Shares (market / total)</th><th /></tr></thead>
      <tbody>{shown.map((l) => (
        <tr key={l.id}>
          <td><strong>{l.shortName}</strong><br /><small>{l.symbol} · {l.sourceType === 'PROJECT' ? 'Project' : 'Company'} · {pretty(l.industry)}</small>
            {l.status === 'REJECTED' && l.rejectReason && <><br /><small className="sm-mv down">Rejected: {l.rejectReason}</small></>}</td>
          <td><span className={`sm-status ${l.status}`}>{l.status}</span></td>
          <td className="num">{formatEur(l.valuation)}</td><td className="num">{formatEur(l.sharePrice)}</td>
          <td className="num">{l.soldShares.toLocaleString()} sold of {l.marketShares.toLocaleString()} / {l.totalShares.toLocaleString()}</td>
          <td><div className="sm-actions">
            {['PENDING', 'REJECTED'].includes(l.status) && <button className="sm-btn sm ghost" onClick={() => edit(l)}>Edit</button>}
            {['PENDING', 'REJECTED'].includes(l.status) && <button className="sm-btn sm ghost" disabled={busyId === l.id} onClick={() => remove(l)}>Delete</button>}
            {isSuper && l.status === 'PENDING' && <><button className="sm-btn sm" disabled={busyId === l.id} onClick={() => act(l, 'approve')}>Approve</button>
              <button className="sm-btn sm danger" disabled={busyId === l.id} onClick={() => act(l, 'reject')}>Reject</button></>}
            {isSuper && l.status === 'LISTED' && <button className="sm-btn sm ghost" disabled={busyId === l.id} onClick={() => act(l, 'halt')}>Halt trading</button>}
            {isSuper && l.status === 'HALTED' && <button className="sm-btn sm" disabled={busyId === l.id} onClick={() => act(l, 'resume')}>Resume</button>}
          </div></td>
        </tr>))}</tbody></table></div>
  );
}

export default function StocksAdmin() {
  const { user } = useAuth();
  const isSuper = isSuperAdminRole(user?.role);
  const [tab, setTab] = useHashTab<Tab>(TABS, 'listings');
  const [listings, setListings] = useState<Listing[]>([]);
  const [sources, setSources] = useState<{ projects: Source[]; companies: Source[] }>({ projects: [], companies: [] });
  const [editing, setEditing] = useState<Listing | null>(null);
  const [busyId, setBusyId] = useState(''); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    stocksAPI.listings().then((r) => setListings(r.data.listings)).catch(() => setMsg({ ok: false, text: 'Could not load listings.' }));
    stocksAPI.sources().then((r) => setSources(r.data)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  const [reqCount, setReqCount] = useState(0);
  const pending = listings.filter((l) => l.status === 'PENDING').length;

  const act = async (l: Listing, a: 'approve' | 'reject' | 'halt' | 'resume') => {
    let reason: string | undefined;
    if (a === 'reject') { reason = window.prompt(`Why is ${l.symbol} being rejected? The submitter will see this.`) || ''; if (!reason.trim()) return; }
    if (a === 'halt' && !window.confirm(`Halt all trading in ${l.symbol}? Members cannot buy or sell until you resume it.`)) return;
    setBusyId(l.id); setMsg(null);
    try { await stocksAPI.decide(l.id, a, reason); setMsg({ ok: true, text: `${l.symbol}: ${a === 'approve' ? 'approved and listed' : a === 'reject' ? 'rejected' : a === 'halt' ? 'trading halted' : 'trading resumed'}.` }); load(); }
    catch (e) { setMsg({ ok: false, text: errOf(e, 'That did not work.') }); } finally { setBusyId(''); }
  };
  const remove = async (l: Listing) => {
    if (!window.confirm(`Delete the ${l.symbol} listing?`)) return;
    setBusyId(l.id); try { await stocksAPI.remove(l.id); load(); } catch (e) { setMsg({ ok: false, text: errOf(e, 'Could not delete.') }); } finally { setBusyId(''); }
  };
  const edit = (l: Listing) => { setEditing(l); setTab('new'); };

  const LABEL: Record<Tab, string> = { listings: 'Listings', new: editing ? `Edit ${editing.symbol}` : 'New listing', update: 'Valuation & news', approvals: 'Approvals', requests: 'Member requests', holders: 'Members & shares' };
  const tabs = TABS.filter((t) => !['approvals', 'requests', 'holders'].includes(t) || isSuper);

  return (
    <div className="sm-page"><div className="sm-inner">
      <h1 className="sm-h1">Stock market admin</h1>
      <p className="sm-sub">Draft listings, reprice them with a valuation update, and publish news. {isSuper ? 'As a super admin you approve what goes live.' : 'A super admin approves each listing before it goes live.'}</p>
      <div className="sm-tabs" role="tablist">
        {tabs.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'is-on' : ''} onClick={() => { if (t !== 'new') setEditing(null); setTab(t); }}>
          {LABEL[t]}{t === 'approvals' && pending > 0 && <span className="sm-count">{pending}</span>}{t === 'requests' && reqCount > 0 && <span className="sm-count">{reqCount}</span>}</button>)}
      </div>
      <Notice m={msg} />
      {tab === 'listings' && <Table rows={listings} isSuper={isSuper} act={act} edit={edit} remove={remove} busyId={busyId} />}
      {tab === 'approvals' && isSuper && <Table rows={listings} isSuper act={act} edit={edit} remove={remove} busyId={busyId} only="PENDING" />}
      {tab === 'new' && <ListingForm sources={sources} editing={editing} onDone={() => { load(); if (editing) { setEditing(null); setTab('listings'); } }} />}
      {tab === 'requests' && isSuper && <StockRequestsAdmin onCount={setReqCount} />}
      {tab === 'holders' && isSuper && <StockHolders />}
      {tab === 'update' && <UpdateForm listings={listings} onDone={load} />}
    </div></div>
  );
}
