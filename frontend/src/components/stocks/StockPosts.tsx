'use client';
// News, events and valuation updates, as one card list.
import React, { useState } from 'react';
import Link from 'next/link';
import { formatEur } from '@/lib/api';
import { useSignedSrc } from '@/lib/useSignedSrc';
import { arrow, dir } from './PriceChart';

export interface Post {
  id: string; listingId: string; kind: 'NEWS' | 'EVENT' | 'VALUATION'; title: string; shortDescription: string;
  description: string; tags: string[]; imageUrl: string; eventDate: string | null; createdAt: string;
  valuationBefore: number | null; valuationAfter: number | null; priceBefore: number | null; priceAfter: number | null;
  symbol?: string; shortName?: string;
}

const KIND = { NEWS: 'News', EVENT: 'Event', VALUATION: 'Valuation update' } as const;
const day = (s: string) => new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function PostCard({ post, showStock }: { post: Post; showStock: boolean }) {
  const src = useSignedSrc(post.imageUrl);
  const [open, setOpen] = useState(false);
  const moved = post.priceAfter != null && post.priceBefore ? ((post.priceAfter - post.priceBefore) / post.priceBefore) * 100 : null;
  return (
    <article className="sm-card sm-post">
      {src ? <img src={src} alt="" loading="lazy" /> : <div style={{ minHeight: 130 }} />}
      <div className="sm-post-body">
        <span className="sm-kind">
          {KIND[post.kind]}{post.kind === 'EVENT' && post.eventDate ? ` · ${day(post.eventDate)}` : ` · ${day(post.createdAt)}`}
          {showStock && post.symbol && <> · <Link href={`/stocks/detail?id=${post.listingId}`}>{post.symbol}</Link></>}
        </span>
        <h4>{post.title}</h4>
        <p>{post.shortDescription}</p>
        {post.kind === 'VALUATION' && post.valuationAfter != null && moved != null && (
          <p className={`sm-mv ${dir(moved)}`}>
            {arrow(moved)} Valuation {formatEur(post.valuationBefore)} → {formatEur(post.valuationAfter)} · share price {formatEur(post.priceBefore)} → {formatEur(post.priceAfter)} ({moved > 0 ? '+' : ''}{moved.toFixed(2)}%)
          </p>
        )}
        {open && <p className="sm-prose">{post.description}</p>}
        <div>{post.tags.map((t) => <span key={t} className="sm-tag">#{t}</span>)}</div>
        <button type="button" className="sm-more" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Read more'}</button>
      </div>
    </article>
  );
}

export default function StockPosts({ posts, showStock = false, empty }: { posts: Post[]; showStock?: boolean; empty: string }) {
  if (!posts.length) return <p className="sm-empty">{empty}</p>;
  return <div className="sm-news">{posts.map((p) => <PostCard key={p.id} post={p} showStock={showStock} />)}</div>;
}
