'use client';
// Two scrolling strips above the market: live prices, and the latest news,
// events and valuation updates. Each strip is its list twice in a row, slid
// left by exactly one copy, so the loop has no seam. Hovering pauses it.
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { stocksAPI, formatEur } from '@/lib/api';
import { useLiveMarket } from '@/lib/liveMarket';
import { arrow, fmtPct } from './PriceChart';

interface Stock { id: string; symbol: string; shortName: string; sharePrice: number }
interface NewsItem { id: string; listingId: string; kind: 'NEWS' | 'EVENT' | 'VALUATION'; title: string; symbol?: string }
const KIND = { NEWS: 'News', EVENT: 'Event', VALUATION: 'Valuation' } as const;

/** Repeats a short list until the strip is wider than any screen. */
const fill = <T,>(list: T[], min = 10): T[] => {
  if (!list.length) return list;
  const out: T[] = [];
  while (out.length < min) out.push(...list);
  return out;
};

function Marquee({ children, seconds }: { children: React.ReactNode; seconds: number }) {
  return (
    <div className="sm-marq">
      <div className="sm-marq-track" style={{ animationDuration: `${seconds}s` }}>
        <div className="sm-marq-half">{children}</div>
        <div className="sm-marq-half" aria-hidden="true">{children}</div>
      </div>
    </div>
  );
}

export default function MarketTicker() {
  const [stocks, setStocks] = useState<Stock[]>([]);
  const [news, setNews] = useState<NewsItem[]>([]);

  useEffect(() => {
    let alive = true;
    const load = () => {
      stocksAPI.market({}).then((r) => alive && setStocks(r.data.stocks)).catch(() => {});
      stocksAPI.news({ page: 1 }).then((r) => alive && setNews(r.data.posts.slice(0, 12))).catch(() => {});
    };
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const get = useLiveMarket(stocks.map((s) => ({ id: s.id, price: s.sharePrice })));
  if (!stocks.length && !news.length) return null;

  const quotes = fill(stocks).map((s, i) => {
    const v = get(s.id, s.sharePrice);
    return (
      <Link key={i} href={`/stocks/detail?id=${s.id}`} className={`sm-q sm-${v.dir}`} tabIndex={i < stocks.length ? 0 : -1}>
        <b>{s.symbol}</b>
        <span className="sm-q-px">{formatEur(v.price)}</span>
        <span className="sm-q-mv">{arrow(v.change)} {fmtPct(v.pct)}</span>
      </Link>
    );
  });

  const headlines = fill(news, 6).map((n, i) => (
    <Link key={i} href={`/stocks/detail?id=${n.listingId}`} className={`sm-h sm-h-${n.kind}`} tabIndex={i < news.length ? 0 : -1}>
      <em>{KIND[n.kind]}</em>{n.symbol && <b>{n.symbol}</b>}<span>{n.title}</span>
    </Link>
  ));

  return (
    <section className="sm-ticker" aria-label="Live market">
      {stocks.length > 0 && (
        <div className="sm-tk-row">
          <span className="sm-tk-label"><i className="sm-livedot" />Live</span>
          <Marquee seconds={Math.max(40, stocks.length * 7)}>{quotes}</Marquee>
        </div>
      )}
      {news.length > 0 && (
        <div className="sm-tk-row sm-tk-news">
          <span className="sm-tk-label">Latest</span>
          <Marquee seconds={Math.max(60, news.length * 14)}>{headlines}</Marquee>
        </div>
      )}
    </section>
  );
}
