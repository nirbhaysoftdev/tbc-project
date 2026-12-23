'use client';
// src/components/admin/PartnerLogosTab.tsx
//
// Editor for the logo grid in the landing page's #partners section. Open to
// STAFF, ADMIN and SUPER_ADMIN; the API enforces the same.
import { useCallback, useEffect, useRef, useState } from 'react';
import { partnersAPI, partnerSrc, type PartnerLogo } from '@/lib/api';

const CARD: React.CSSProperties = {
  background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 14, padding: 18,
};
const LABEL: React.CSSProperties = {
  fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase',
  color: 'var(--text-muted)', fontWeight: 700, marginBottom: 6, display: 'block',
};
const CATEGORIES = [['', 'None'], ['partner', 'Partner'], ['brand', 'Brand'], ['service', 'Service']] as const;
const MAX_BYTES = 5 * 1024 * 1024;

type Draft = { id: string | null; name: string; category: string; industry: string; file: File | null };
const EMPTY: Draft = { id: null, name: '', category: '', industry: '', file: null };

const errorOf = (e: any, fallback: string) => e?.response?.data?.error || fallback;

export default function PartnerLogosTab() {
  const [rows, setRows] = useState<PartnerLogo[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await partnersAPI.adminList();
      setRows(res.data.partners);
    } catch (e) {
      setMsg({ ok: false, text: errorOf(e, 'Could not load the logos.') });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const preview = draft?.file ? URL.createObjectURL(draft.file) : null;
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const run = async (fn: () => Promise<unknown>, done: string, failed: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, text: done }); await load(); return true; }
    catch (e) { setMsg({ ok: false, text: errorOf(e, failed) }); return false; }
    finally { setBusy(false); }
  };

  const pickFile = (file: File | null) => {
    if (file && file.size > MAX_BYTES) { setMsg({ ok: false, text: 'Logo must be 5 MB or smaller.' }); return; }
    setMsg(null);
    setDraft((d) => d && { ...d, file });
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.id && !draft.file) { setMsg({ ok: false, text: 'Choose a logo image first.' }); return; }
    const form = new FormData();
    form.append('name', draft.name);
    form.append('category', draft.category);
    form.append('industry', draft.industry);
    if (draft.file) form.append('image', draft.file);
    const ok = await run(
      () => (draft.id ? partnersAPI.update(draft.id, form) : partnersAPI.create(form)),
      draft.id ? 'Logo updated.' : 'Logo added.', 'Could not save the logo.');
    if (ok) setDraft(null);
  };

  const remove = (row: PartnerLogo) => {
    if (!window.confirm(`Remove ${row.name || 'this logo'} from the partners section?`)) return;
    run(() => partnersAPI.remove(row.id), 'Logo removed.', 'Could not remove the logo.');
  };

  const move = (index: number, by: -1 | 1) => {
    const next = [...rows];
    const target = index + by;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setRows(next);
    run(() => partnersAPI.reorder(next.map((r) => r.id)), 'Order saved.', 'Could not save the order.')
      .then((ok) => { if (!ok) load(); });
  };

  const editing = draft?.id ? rows.find((r) => r.id === draft.id) : null;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ ...CARD, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <span style={LABEL}>Partner logos · landing page</span>
          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: 0 }}>
            Shown in the Partners section in this order, six to a row. Use a PNG, JPG, WebP or GIF up to 5 MB.
          </p>
        </div>
        <button type="button" className="pj-btn pj-btn-primary" disabled={busy}
          onClick={() => { setMsg(null); setDraft({ ...EMPTY }); }}>
          Add logo
        </button>
      </div>

      {msg && (
        <div style={{ ...CARD, padding: '12px 16px', fontSize: 13,
          borderColor: msg.ok ? 'rgba(76,217,138,0.4)' : 'rgba(224,82,82,0.4)',
          color: msg.ok ? 'var(--green)' : 'var(--red)' }}>
          {msg.text}
        </div>
      )}

      {draft && (
        <div style={CARD}>
          <span style={LABEL}>{draft.id ? 'Edit logo' : 'New logo'}</span>
          <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 16, alignItems: 'start' }}>
            <div style={{ background: '#fff', borderRadius: 10, height: 120, display: 'flex',
                          alignItems: 'center', justifyContent: 'center', padding: 8 }}>
              {(preview || editing) && (
                <img src={preview || partnerSrc(editing!.src)} alt=""
                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              )}
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => pickFile(e.target.files?.[0] || null)} style={{ fontSize: 12.5 }} />
              <input className="form-input" placeholder="Name (used as the image's alt text)"
                value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <select className="form-input" style={{ flex: '1 1 140px' }} value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
                  {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <input className="form-input" style={{ flex: '2 1 200px' }} placeholder="Industry (optional)"
                  value={draft.industry} onChange={(e) => setDraft({ ...draft, industry: e.target.value })} />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="pj-btn pj-btn-primary" disabled={busy} onClick={save}>
                  {draft.id ? 'Save changes' : 'Add logo'}
                </button>
                <button type="button" className="pj-btn" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
              </div>
              {draft.id && <p style={{ fontSize: 11.5, color: 'var(--text-muted)', margin: 0 }}>
                Leave the image field empty to keep the current logo.
              </p>}
            </div>
          </div>
        </div>
      )}

      <div style={CARD}>
        {loading ? <div className="spinner" /> : rows.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>
            No logos yet. The Partners section shows “Partners are being added” until you add one.
          </p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 12 }}>
            {rows.map((row, i) => (
              <div key={row.id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 10,
                                         display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ background: '#fff', borderRadius: 8, height: 90, display: 'flex',
                              alignItems: 'center', justifyContent: 'center', padding: 6 }}>
                  <img src={partnerSrc(row.src)} alt={row.name || ''} loading="lazy"
                    style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                </div>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)', minHeight: 18,
                              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                     title={row.name || ''}>
                  {row.name || <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>Unnamed</span>}
                </div>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <button type="button" className="pj-btn" disabled={busy || i === 0} onClick={() => move(i, -1)}
                    aria-label="Move earlier" title="Move earlier">←</button>
                  <button type="button" className="pj-btn" disabled={busy || i === rows.length - 1} onClick={() => move(i, 1)}
                    aria-label="Move later" title="Move later">→</button>
                  <button type="button" className="pj-btn" disabled={busy}
                    onClick={() => { setMsg(null); setDraft({ id: row.id, name: row.name || '', category: row.category || '', industry: row.industry || '', file: null }); }}>
                    Edit
                  </button>
                  <button type="button" className="pj-btn" disabled={busy} style={{ color: 'var(--red)' }}
                    onClick={() => remove(row)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
