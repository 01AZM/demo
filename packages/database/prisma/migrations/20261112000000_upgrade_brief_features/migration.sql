-- ============================================================================
-- Denimisia Website Upgrade Brief — Additive Supabase Migration
-- Safe & idempotent: uses IF NOT EXISTS / DO blocks so existing data,
-- constraints (Order_owner_check, Return_owner_check, NavMenuItem_*), and
-- tables are untouched.
-- ============================================================================

BEGIN;

-- ─── New Enums ───────────────────────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE "SocialPlatform" AS ENUM ('FACEBOOK', 'INSTAGRAM');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "AffiliateStatus" AS ENUM ('PENDING', 'APPROVED', 'PAUSED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "AffiliateCommissionStatus" AS ENUM ('PENDING', 'ELIGIBLE', 'PAID', 'REVERSED', 'ADJUSTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "AffiliateLedgerType" AS ENUM ('COMMISSION_EARNED', 'RETURN_ADJUSTMENT', 'CANCELLATION_REVERSAL', 'PAYOUT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ─── Additive Columns on Existing Tables ─────────────────────────────────────

ALTER TABLE "Product"
  ADD COLUMN IF NOT EXISTS "featuredColor" TEXT,
  ADD COLUMN IF NOT EXISTS "lowStockThreshold" INTEGER,
  ADD COLUMN IF NOT EXISTS "modelInfo" TEXT;

ALTER TABLE "ProductVariant"
  ADD COLUMN IF NOT EXISTS "isPreorder" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "preorderLimit" INTEGER,
  ADD COLUMN IF NOT EXISTS "preorderCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "preorderDispatchWindow" TEXT,
  ADD COLUMN IF NOT EXISTS "preorderDepositPct" INTEGER;

ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "affiliatePartnerId" TEXT,
  ADD COLUMN IF NOT EXISTS "affiliateReferralCode" TEXT,
  ADD COLUMN IF NOT EXISTS "affiliateAttributionType" TEXT;

ALTER TABLE "OrderItem"
  ADD COLUMN IF NOT EXISTS "isPreorder" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "preorderDispatchWindow" TEXT,
  ADD COLUMN IF NOT EXISTS "preorderDepositPct" INTEGER;

ALTER TABLE "Discount"
  ADD COLUMN IF NOT EXISTS "stackable" BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE "Banner"
  ADD COLUMN IF NOT EXISTS "ctaLabel" TEXT,
  ADD COLUMN IF NOT EXISTS "couponCode" TEXT,
  ADD COLUMN IF NOT EXISTS "targetPages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "deviceTarget" TEXT NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS "frequencyHours" INTEGER NOT NULL DEFAULT 24;

ALTER TABLE "SectionCuration"
  ADD COLUMN IF NOT EXISTS "slotCount" INTEGER NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS "autoWindowDays" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS "enableHalfSplit" BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE "SectionProduct"
  ADD COLUMN IF NOT EXISTS "startDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "endDate" TIMESTAMP(3);

-- ─── StoreSetting ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "StoreSetting" (
  "id" TEXT NOT NULL DEFAULT 'singleton',
  "freeShippingThreshold" INTEGER NOT NULL DEFAULT 1500,
  "dhakaShippingCost" INTEGER NOT NULL DEFAULT 70,
  "outsideDhakaShippingCost" INTEGER NOT NULL DEFAULT 130,
  "returnWindowDays" INTEGER NOT NULL DEFAULT 7,
  "supportPhone" TEXT NOT NULL DEFAULT '',
  "supportEmail" TEXT NOT NULL DEFAULT 'support@denimisia.com',
  "lowStockThreshold" INTEGER NOT NULL DEFAULT 5,
  "hotSellerConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "hotMeterConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "recentOrderPopupConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "affiliateConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "storeInfo" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "StoreSetting_pkey" PRIMARY KEY ("id")
);

INSERT INTO "StoreSetting" ("id", "updatedAt")
VALUES ('singleton', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- ─── ProductColorMedia & ProductMetric ───────────────────────────────────────

CREATE TABLE IF NOT EXISTS "ProductColorMedia" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "color" TEXT NOT NULL,
  "colorHex" TEXT,
  "coverImage" TEXT,
  "images" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "position" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ProductColorMedia_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductColorMedia_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProductColorMedia_productId_color_key" ON "ProductColorMedia"("productId", "color");
CREATE INDEX IF NOT EXISTS "ProductColorMedia_productId_idx" ON "ProductColorMedia"("productId");

CREATE TABLE IF NOT EXISTS "ProductMetric" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "date" DATE NOT NULL,
  "views" INTEGER NOT NULL DEFAULT 0,
  "addToCarts" INTEGER NOT NULL DEFAULT 0,
  "orders" INTEGER NOT NULL DEFAULT 0,
  "unitsSold" INTEGER NOT NULL DEFAULT 0,

  CONSTRAINT "ProductMetric_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductMetric_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProductMetric_productId_date_key" ON "ProductMetric"("productId", "date");
CREATE INDEX IF NOT EXISTS "ProductMetric_date_idx" ON "ProductMetric"("date");

-- ─── SocialReview ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "SocialReview" (
  "id" TEXT NOT NULL,
  "platform" "SocialPlatform" NOT NULL,
  "authorName" TEXT NOT NULL,
  "authorHandle" TEXT,
  "rating" INTEGER NOT NULL DEFAULT 5,
  "body" TEXT NOT NULL,
  "mediaUrls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "sourceUrl" TEXT NOT NULL,
  "sourceDate" TIMESTAMP(3),
  "permissionGranted" BOOLEAN NOT NULL DEFAULT TRUE,
  "productId" TEXT,
  "orderId" TEXT,
  "orderNumber" TEXT,
  "isVerifiedPurchase" BOOLEAN NOT NULL DEFAULT FALSE,
  "isApproved" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "SocialReview_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SocialReview_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SocialReview_productId_isApproved_idx" ON "SocialReview"("productId", "isApproved");
CREATE INDEX IF NOT EXISTS "SocialReview_isApproved_createdAt_idx" ON "SocialReview"("isApproved", "createdAt");

-- ─── Affiliate Program Tables ────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "AffiliatePartner" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "phone" TEXT,
  "socialHandle" TEXT,
  "websiteUrl" TEXT,
  "bio" TEXT,
  "status" "AffiliateStatus" NOT NULL DEFAULT 'PENDING',
  "referralCode" TEXT NOT NULL,
  "commissionRatePct" DECIMAL(5,2) NOT NULL DEFAULT 10,
  "eligibleProductIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "payoutMethod" TEXT,
  "payoutDetails" JSONB,
  "approvedAt" TIMESTAMP(3),
  "approvedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AffiliatePartner_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AffiliatePartner_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "AffiliatePartner_userId_key" ON "AffiliatePartner"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "AffiliatePartner_email_key" ON "AffiliatePartner"("email");
CREATE UNIQUE INDEX IF NOT EXISTS "AffiliatePartner_referralCode_key" ON "AffiliatePartner"("referralCode");
CREATE INDEX IF NOT EXISTS "AffiliatePartner_status_idx" ON "AffiliatePartner"("status");

DO $$ BEGIN
  ALTER TABLE "Order" ADD CONSTRAINT "Order_affiliatePartnerId_fkey"
    FOREIGN KEY ("affiliatePartnerId") REFERENCES "AffiliatePartner"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "AffiliateCoupon" (
  "id" TEXT NOT NULL,
  "partnerId" TEXT NOT NULL,
  "discountId" TEXT NOT NULL,
  "isPaused" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AffiliateCoupon_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AffiliateCoupon_partnerId_fkey"
    FOREIGN KEY ("partnerId") REFERENCES "AffiliatePartner"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AffiliateCoupon_discountId_fkey"
    FOREIGN KEY ("discountId") REFERENCES "Discount"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "AffiliateCoupon_discountId_key" ON "AffiliateCoupon"("discountId");
CREATE INDEX IF NOT EXISTS "AffiliateCoupon_partnerId_idx" ON "AffiliateCoupon"("partnerId");

CREATE TABLE IF NOT EXISTS "AffiliateCommission" (
  "id" TEXT NOT NULL,
  "partnerId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "attributionSource" TEXT NOT NULL,
  "couponCode" TEXT,
  "eligibleSubtotal" DECIMAL(10,2) NOT NULL,
  "commissionRatePct" DECIMAL(5,2) NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL,
  "status" "AffiliateCommissionStatus" NOT NULL DEFAULT 'PENDING',
  "isSelfReferral" BOOLEAN NOT NULL DEFAULT FALSE,
  "matureAt" TIMESTAMP(3),
  "paidPayoutId" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AffiliateCommission_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AffiliateCommission_partnerId_fkey"
    FOREIGN KEY ("partnerId") REFERENCES "AffiliatePartner"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AffiliateCommission_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "AffiliateCommission_orderId_key" ON "AffiliateCommission"("orderId");
CREATE INDEX IF NOT EXISTS "AffiliateCommission_partnerId_status_idx" ON "AffiliateCommission"("partnerId", "status");
CREATE INDEX IF NOT EXISTS "AffiliateCommission_isSelfReferral_idx" ON "AffiliateCommission"("isSelfReferral");

CREATE TABLE IF NOT EXISTS "AffiliatePayout" (
  "id" TEXT NOT NULL,
  "partnerId" TEXT NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL,
  "reference" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "notes" TEXT,
  "paidById" TEXT NOT NULL,
  "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AffiliatePayout_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AffiliatePayout_partnerId_fkey"
    FOREIGN KEY ("partnerId") REFERENCES "AffiliatePartner"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "AffiliatePayout_partnerId_paidAt_idx" ON "AffiliatePayout"("partnerId", "paidAt");

CREATE TABLE IF NOT EXISTS "AffiliateLedgerEntry" (
  "id" TEXT NOT NULL,
  "partnerId" TEXT NOT NULL,
  "commissionId" TEXT,
  "payoutId" TEXT,
  "type" "AffiliateLedgerType" NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AffiliateLedgerEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AffiliateLedgerEntry_partnerId_fkey"
    FOREIGN KEY ("partnerId") REFERENCES "AffiliatePartner"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AffiliateLedgerEntry_commissionId_fkey"
    FOREIGN KEY ("commissionId") REFERENCES "AffiliateCommission"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AffiliateLedgerEntry_payoutId_fkey"
    FOREIGN KEY ("payoutId") REFERENCES "AffiliatePayout"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "AffiliateLedgerEntry_partnerId_createdAt_idx" ON "AffiliateLedgerEntry"("partnerId", "createdAt");

COMMIT;
