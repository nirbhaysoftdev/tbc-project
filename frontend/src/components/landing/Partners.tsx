'use client';
// src/components/landing/Partners.tsx - 07 · Partners
//
// A plain logo grid: six to a row on desktop, stepping down on narrower
// screens.

import { PARTNERS } from '@/lib/landing-data';
import { Reveal, SplitWordsInView } from './motion';
import { useTranslation } from 'react-i18next';

export default function Partners() {
  const { t } = useTranslation('landing');

  return (
    <section id="partners" className="lp-section lp-partners-section lp-partners-light">
      <div className="lp-section-head">
        <Reveal className="lp-tag">{t('partners.tag')}</Reveal>
        <h2 className="lp-section-title">
          <SplitWordsInView text={t('partners.heading')} />
        </h2>
        <Reveal className="lp-section-sub" delay={0.1}>
          {t('partners.sub')}
        </Reveal>
      </div>

      {PARTNERS.length === 0 ? (
        <p className="lp-partner-empty">Partners are being added - check back soon.</p>
      ) : (
        <ul className="lp-pg">
          {PARTNERS.map((p) => (
            <li key={p.src} className="lp-pg-item">
              <img src={p.src} alt={p.name ?? t('partners.fallbackName')} loading="lazy" draggable={false} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
