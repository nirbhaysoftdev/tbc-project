'use client';
// What a member holds, read at a glance: stock name, shares held, the current
// share value and what that is worth in total, with the total valuation of
// everything held underneath. Used by the member dashboard, the member's
// Stocks page and the super admin's view of a member.
import React from 'react';
import Link from 'next/link';
import { formatEur } from '@/lib/api';

export interface HoldingRow { listingId: string; symbol: string; shortName: string; shares: number; price: number; value: number }

export default function StockHoldingsTable({ holdings, total, empty = 'No shares held yet.', renderAction }: {
  holdings: HoldingRow[]; total: number; empty?: string; renderAction?: (h: any) => React.ReactNode;
}) {
  if (!holdings.length) return <p className="sm-empty">{empty}</p>;
  const shares = holdings.reduce((s, h) => s + h.shares, 0);
  return (
    <div className="sm-scroll">
      <table className="sm-table">
        <thead><tr>
          <th>Project / company</th><th className="num">Shares held</th><th className="num">Current share value</th><th className="num">Total value</th>{renderAction && <th />}
        </tr></thead>
        <tbody>
          {holdings.map((h) => (
            <tr key={h.listingId}>
              <td><Link href={`/stocks/detail?id=${h.listingId}`}><strong>{h.shortName}</strong></Link><br /><small>{h.symbol}</small></td>
              <td className="num">{h.shares.toLocaleString()}</td>
              <td className="num">{formatEur(h.price)}</td>
              <td className="num">{formatEur(h.value)}</td>
              {renderAction && <td className="num">{renderAction(h)}</td>}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td><strong>Total valuation of stocks held</strong></td>
            <td className="num"><strong>{shares.toLocaleString()}</strong></td>
            <td />
            <td className="num"><strong>{formatEur(total)}</strong></td>
            {renderAction && <td />}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
