-- CreateEnum
CREATE TYPE "StockListingStatus" AS ENUM ('PENDING', 'LISTED', 'REJECTED', 'HALTED');

-- CreateEnum
CREATE TYPE "StockPostKind" AS ENUM ('NEWS', 'EVENT', 'VALUATION');

-- CreateEnum
CREATE TYPE "StockSide" AS ENUM ('BUY', 'SELL');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TransactionCategory" ADD VALUE 'STOCK_BUY';
ALTER TYPE "TransactionCategory" ADD VALUE 'STOCK_SELL';


-- CreateTable
CREATE TABLE "stock_listings" (
    "id" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,
    "shortDescription" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "projectId" TEXT,
    "companyId" TEXT,
    "industry" TEXT NOT NULL,
    "mdCeo" TEXT NOT NULL,
    "foundedAt" TIMESTAMP(3) NOT NULL,
    "about" TEXT NOT NULL,
    "totalShares" INTEGER NOT NULL,
    "marketShares" INTEGER NOT NULL,
    "valuation" DOUBLE PRECISION NOT NULL,
    "sharePrice" DOUBLE PRECISION NOT NULL,
    "revenue" DOUBLE PRECISION NOT NULL,
    "netProfit" DOUBLE PRECISION NOT NULL,
    "status" "StockListingStatus" NOT NULL DEFAULT 'PENDING',
    "rejectReason" TEXT,
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_price_points" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "valuation" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_price_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_posts" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "kind" "StockPostKind" NOT NULL,
    "title" TEXT NOT NULL,
    "shortDescription" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "imageUrl" TEXT NOT NULL,
    "eventDate" TIMESTAMP(3),
    "valuationBefore" DOUBLE PRECISION,
    "valuationAfter" DOUBLE PRECISION,
    "priceBefore" DOUBLE PRECISION,
    "priceAfter" DOUBLE PRECISION,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_holdings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "shares" INTEGER NOT NULL,
    "costBasis" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_holdings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_orders" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "side" "StockSide" NOT NULL,
    "shares" INTEGER NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_listings_symbol_key" ON "stock_listings"("symbol");

-- CreateIndex
CREATE UNIQUE INDEX "stock_listings_projectId_key" ON "stock_listings"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_listings_companyId_key" ON "stock_listings"("companyId");

-- CreateIndex
CREATE INDEX "stock_listings_status_idx" ON "stock_listings"("status");

-- CreateIndex
CREATE INDEX "stock_price_points_listingId_createdAt_idx" ON "stock_price_points"("listingId", "createdAt");

-- CreateIndex
CREATE INDEX "stock_posts_listingId_createdAt_idx" ON "stock_posts"("listingId", "createdAt");

-- CreateIndex
CREATE INDEX "stock_posts_createdAt_idx" ON "stock_posts"("createdAt");

-- CreateIndex
CREATE INDEX "stock_holdings_listingId_idx" ON "stock_holdings"("listingId");

-- CreateIndex
CREATE UNIQUE INDEX "stock_holdings_userId_listingId_key" ON "stock_holdings"("userId", "listingId");

-- CreateIndex
CREATE INDEX "stock_orders_userId_createdAt_idx" ON "stock_orders"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "stock_orders_listingId_idx" ON "stock_orders"("listingId");

-- AddForeignKey
ALTER TABLE "stock_price_points" ADD CONSTRAINT "stock_price_points_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "stock_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_posts" ADD CONSTRAINT "stock_posts_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "stock_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_holdings" ADD CONSTRAINT "stock_holdings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_holdings" ADD CONSTRAINT "stock_holdings_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "stock_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_orders" ADD CONSTRAINT "stock_orders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_orders" ADD CONSTRAINT "stock_orders_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "stock_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

