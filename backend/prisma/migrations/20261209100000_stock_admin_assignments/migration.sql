-- Super admin share assignments and corrections are recorded in the stock ledger.
ALTER TYPE "StockLedgerKind" ADD VALUE IF NOT EXISTS 'ASSIGN';
ALTER TYPE "StockLedgerKind" ADD VALUE IF NOT EXISTS 'ADJUST';
