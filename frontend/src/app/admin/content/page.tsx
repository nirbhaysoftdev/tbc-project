'use client';
import ProtectedLayout from '@/components/layout/ProtectedLayout';
import PartnerLogosTab from '@/components/admin/PartnerLogosTab';

// Site content that is edited by hand. One tab today; new sections of the public
// site that need an editor belong here as further tabs.
const TABS = [{ key: 'partners', label: 'Partner logos' }] as const;

function ContentPage() {
  return (
    <div className="content-left">
      <div className="page-header">
        <h1 className="page-title">Content</h1>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          Changes appear on the public site straight away.
        </span>
      </div>

      <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border)', marginBottom: 18 }}>
        {TABS.map((tab) => (
          <button key={tab.key} type="button"
            style={{
              padding: '9px 16px', fontSize: 13, background: 'none', border: 'none', fontWeight: 600,
              borderBottom: '2px solid var(--accent-blue)', color: 'var(--text-primary)',
            }}>
            {tab.label}
          </button>
        ))}
      </div>

      <PartnerLogosTab />
    </div>
  );
}

export default function AdminContentPage() {
  return <ProtectedLayout requireStaff><ContentPage /></ProtectedLayout>;
}
