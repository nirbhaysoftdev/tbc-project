'use client';
// src/components/auth/WhyJoin.tsx
//
// The sales half of the registration page: why join, and what a member gets.
// The previews are drawn in markup with sample figures, not screenshots of the
// live portal - a real capture would put a member's name, balance or a
// project's private numbers on a public page. Every preview says it is sample
// data. Styles live in register-why.css under `.rw-`.
import { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import './register-why.css';

export default function WhyJoin({ onJoin }: { onJoin: () => void }) {
  const { t } = useTranslation('auth');
  const list = (key: string) => t(key, { returnObjects: true }) as unknown as string[];

  return (
    <section className="rw-root" aria-labelledby="rw-title">
      <div className="rw-hero">
        <span className="rw-badge">{t('register.why.badge')}</span>
        <h2 id="rw-title" className="rw-title">{t('register.why.title')}</h2>
        <p className="rw-lead">{t('register.why.lead')}</p>
        <div className="rw-chips">
          <span>{t('register.why.stats.members')}</span>
          <span>{t('register.why.stats.countries')}</span>
          <span>{t('register.why.stats.access')}</span>
        </div>
        <button type="button" className="comm-btn comm-btn-gold rw-cta" onClick={onJoin}>
          {t('register.why.cta')}
        </button>
      </div>

      <h3 className="rw-section">{t('register.why.getTitle')}</h3>

      <Feature
        n={1}
        tag={t('register.why.stock.tag')}
        title={t('register.why.stock.title')}
        body={t('register.why.stock.body')}
        points={list('register.why.stock.points')}
        sample={t('register.why.sample')}
      >
        <StockPreview />
      </Feature>

      <Feature
        n={2}
        flip
        tag={t('register.why.deals.tag')}
        title={t('register.why.deals.title')}
        body={t('register.why.deals.body')}
        points={list('register.why.deals.points')}
        sample={t('register.why.sample')}
      >
        <DealsPreview />
      </Feature>

      <Feature
        n={3}
        tag={t('register.why.network.tag')}
        title={t('register.why.network.title')}
        body={t('register.why.network.body')}
        points={list('register.why.network.points')}
        sample={t('register.why.sample')}
      >
        <NetworkPreview />
      </Feature>

      <Feature
        n={4}
        flip
        tag={t('register.why.dash.tag')}
        title={t('register.why.dash.title')}
        body={t('register.why.dash.body')}
        points={list('register.why.dash.points')}
        sample={t('register.why.sample')}
      >
        <DashboardPreview />
      </Feature>

      <h3 className="rw-section">{t('register.why.more.title')}</h3>
      <ul className="rw-more">
        {(['wallet', 'invoices', 'notifications', 'app', 'security', 'support'] as const).map((k) => (
          <li key={k}><span className="rw-tick" aria-hidden>✓</span>{t(`register.why.more.items.${k}`)}</li>
        ))}
      </ul>

      <div className="rw-closing">
        <div>
          <strong>{t('register.why.closing.title')}</strong>
          <p>{t('register.why.closing.body')}</p>
        </div>
        <button type="button" className="comm-btn comm-btn-gold" onClick={onJoin}>
          {t('register.why.cta')}
        </button>
      </div>
    </section>
  );
}

function Feature({
  n, tag, title, body, points, sample, flip, children,
}: {
  n: number; tag: string; title: string; body: string; points: string[];
  sample: string; flip?: boolean; children: ReactNode;
}) {
  return (
    <article className={`rw-feature ${flip ? 'is-flip' : ''}`}>
      <div className="rw-copy">
        <span className="rw-num">{n}</span>
        <span className="rw-tag">{tag}</span>
        <h4>{title}</h4>
        <p>{body}</p>
        <ul>
          {points.map((p) => (<li key={p}><span className="rw-tick" aria-hidden>✓</span>{p}</li>))}
        </ul>
      </div>
      <figure className="rw-shot">
        <div className="rw-frame" aria-hidden>
          <div className="rw-frame-bar"><i /><i /><i /></div>
          <div className="rw-frame-body">{children}</div>
        </div>
        <figcaption>{sample}</figcaption>
      </figure>
    </article>
  );
}

// ── Previews (sample figures) ─────────────────
function StockPreview() {
  const { t } = useTranslation('auth');
  return (
    <div className="rw-prev">
      {[
        { n: 'Retail Technology Co.', p: '€12.40', c: '+4.2%', up: true, d: 'M0 28 L12 24 L24 26 L36 18 L48 20 L60 10 L72 12 L84 4' },
        { n: 'Urban Real Estate', p: '€8.15', c: '+1.8%', up: true, d: 'M0 22 L12 24 L24 20 L36 22 L48 16 L60 18 L72 12 L84 10' },
        { n: 'Agri Foods Group', p: '€5.90', c: '-0.6%', up: false, d: 'M0 8 L12 10 L24 6 L36 14 L48 12 L60 18 L72 16 L84 20' },
      ].map((s) => (
        <div className="rw-row" key={s.n}>
          <div>
            <b>{s.n}</b>
            <small><span className="rw-pill">{t('register.why.stock.listed')}</span></small>
          </div>
          <svg viewBox="0 0 84 32" className={s.up ? 'up' : 'down'}><path d={s.d} fill="none" strokeWidth="2" /></svg>
          <div className="rw-end"><b>{s.p}</b><small className={s.up ? 'up' : 'down'}>{s.c}</small></div>
        </div>
      ))}
      <div className="rw-buy">
        <span>{t('register.why.stock.available')}: <b>18,400</b></span>
        <span className="rw-fake-btn">{t('register.why.stock.buy')}</span>
      </div>
    </div>
  );
}

function DealsPreview() {
  const { t } = useTranslation('auth');
  return (
    <div className="rw-prev">
      {[
        { n: 'Logistics Hub Phase II', r: 72, a: '€1.44M', g: '€2.0M', new: true },
        { n: 'Solar Farm Expansion', r: 45, a: '€900K', g: '€2.0M', new: false },
      ].map((d) => (
        <div className="rw-deal" key={d.n}>
          <div className="rw-deal-head">
            <b>{d.n}</b>
            {d.new && <span className="rw-pill gold">{t('register.why.deals.newly')}</span>}
          </div>
          <div className="rw-meter"><span style={{ width: `${d.r}%` }} /></div>
          <div className="rw-deal-foot">
            <span>{t('register.why.deals.raised')} <b>{d.a}</b></span>
            <span>{t('register.why.deals.target')} <b>{d.g}</b></span>
          </div>
        </div>
      ))}
    </div>
  );
}

function NetworkPreview() {
  const { t } = useTranslation('auth');
  const people = [
    { i: 'AM', n: 'A. Marino', r: 'Managing Director · Italy', c: '#c8a84b' },
    { i: 'KS', n: 'K. Sorokin', r: 'Founder · Russia', c: '#3a6fff' },
    { i: 'LH', n: 'L. Haddad', r: 'CEO · UAE', c: '#2fb98f' },
    { i: 'RN', n: 'R. Nouri', r: 'Investor · Iran', c: '#b072e8' },
  ];
  return (
    <div className="rw-prev">
      {people.map((p) => (
        <div className="rw-person" key={p.n}>
          <span className="rw-avatar" style={{ background: p.c }}>{p.i}</span>
          <div><b>{p.n}</b><small>{p.r}</small></div>
          <span className="rw-live">{t('register.why.network.online')}</span>
        </div>
      ))}
    </div>
  );
}

function DashboardPreview() {
  const { t } = useTranslation('auth');
  const bars = [32, 40, 38, 52, 60, 58, 72, 84];
  return (
    <div className="rw-prev">
      <div className="rw-kpis">
        <div><small>{t('register.why.dash.wallet')}</small><b>€48,200</b></div>
        <div><small>{t('register.why.dash.invested')}</small><b>€35,000</b></div>
        <div><small>{t('register.why.dash.profit')}</small><b className="up">+€13,200</b></div>
      </div>
      <div className="rw-chart">
        <small>{t('register.why.dash.growth')}</small>
        <div className="rw-bars">
          {bars.map((h, i) => (<span key={i} style={{ height: `${h}%` }} />))}
        </div>
      </div>
    </div>
  );
}
