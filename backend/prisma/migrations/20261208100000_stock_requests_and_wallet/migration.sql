-- CreateEnum
CREATE TYPE "StockRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StockLedgerKind" AS ENUM ('BUY', 'SELL', 'WITHDRAWAL');

-- CreateTable
CREATE TABLE "stock_buy_requests" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "shares" INTEGER NOT NULL,
    "quotedPrice" DOUBLE PRECISION NOT NULL,
    "quotedAmount" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "status" "StockRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "orderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_buy_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_withdrawals" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "status" "StockRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_withdrawals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_ledger_entries" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "StockLedgerKind" NOT NULL,
    "listingId" TEXT,
    "symbol" TEXT,
    "shares" INTEGER,
    "price" DOUBLE PRECISION,
    "amount" DOUBLE PRECISION NOT NULL,
    "walletDelta" DOUBLE PRECISION NOT NULL,
    "balanceAfter" DOUBLE PRECISION NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_buy_requests_userId_createdAt_idx" ON "stock_buy_requests"("userId", "createdAt");
CREATE INDEX "stock_buy_requests_status_createdAt_idx" ON "stock_buy_requests"("status", "createdAt");
CREATE INDEX "stock_withdrawals_userId_createdAt_idx" ON "stock_withdrawals"("userId", "createdAt");
CREATE INDEX "stock_withdrawals_status_createdAt_idx" ON "stock_withdrawals"("status", "createdAt");
CREATE INDEX "stock_ledger_entries_userId_createdAt_idx" ON "stock_ledger_entries"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "stock_buy_requests" ADD CONSTRAINT "stock_buy_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_buy_requests" ADD CONSTRAINT "stock_buy_requests_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "stock_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_withdrawals" ADD CONSTRAINT "stock_withdrawals_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_ledger_entries" ADD CONSTRAINT "stock_ledger_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
