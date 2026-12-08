'use client';
import ProtectedLayout from '@/components/layout/ProtectedLayout';
import StocksAdmin from '@/components/stocks/StocksAdmin';
import '@/styles/stocks.css';

export default function AdminStocksPage() {
  return <ProtectedLayout requireAdmin><StocksAdmin /></ProtectedLayout>;
}
