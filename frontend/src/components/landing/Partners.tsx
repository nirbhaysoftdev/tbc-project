'use client';
// src/components/landing/Partners.tsx - 07 · Partners
//
// A plain logo grid: six to a row on desktop, stepping down on narrower
// screens. The logos are managed under Admin -> Content and read from
// GET /api/partners; PARTNERS in landing-data.ts is only the fallback for when
// the API cannot be reached, so the section is never blank.

import { useEffect, useState } from 'react';
import { PARTNERS } from '@/lib/landing-data';
import { partnersAPI, partnerSrc } from '@/lib/api';
import { Reveal, SplitWordsInView } from './motion';
import { useTranslation } from 'react-i18next';

export default function Partners() {
  const { t } = useTranslation('landing');
  const [partners, setPartners] = useState<{ name?: string | null; src: string }[] | null>(null);

  useEffect(() => {
    let alive = true;
    partnersAPI.list()
      .then((res) => { if (alive) setPartners(res.data.partners.map((p) => ({ name: p.name, src: partnerSrc(p.src) }))); })
      .catch(() => { if (alive) setPartners(PARTNERS); });
    return () => { alive = false; };
  }, []);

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

      {partners === null ? null : partners.length === 0 ? (
        <p className="lp-partner-empty">Partners are being added - check back soon.</p>
      ) : (
        <ul className="lp-pg">
          {partners.map((p) => (
            <li key={p.src} className="lp-pg-item">
              <img src={p.src} alt={p.name ?? t('partners.fallbackName')} loading="lazy" draggable={false} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
