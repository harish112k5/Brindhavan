-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "discount_campaign_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "discount_campaign_id" UUID,
ADD COLUMN     "discount_override_pct" DECIMAL(5,2),
ADD COLUMN     "discount_override_reason" TEXT,
ADD COLUMN     "payment_receipt_ref" VARCHAR(120),
ADD COLUMN     "walk_in_id_ref" VARCHAR(120),
ADD COLUMN     "walk_in_id_type" VARCHAR(60);

-- AlterTable
ALTER TABLE "memberships" ADD COLUMN     "grace_period_days" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "qr_verification_token" VARCHAR(64);

-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "availability_notes" TEXT,
ADD COLUMN     "owner_availability_status" VARCHAR(40) NOT NULL DEFAULT 'available';

-- CreateTable
CREATE TABLE "seasonal_discount_campaigns" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" TEXT,
    "discount_type" VARCHAR(20) NOT NULL,
    "discount_value" DECIMAL(14,2) NOT NULL,
    "max_discount_amount" DECIMAL(14,2),
    "min_nights" INTEGER NOT NULL DEFAULT 1,
    "property_id" UUID,
    "stay_date_from" DATE NOT NULL,
    "stay_date_to" DATE NOT NULL,
    "booking_date_from" DATE NOT NULL,
    "booking_date_to" DATE NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 10,
    "stackable_with_membership" BOOLEAN NOT NULL DEFAULT false,
    "usage_limit" INTEGER,
    "usage_count" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "seasonal_discount_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "benefit_usage_logs" (
    "id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "benefit_id" UUID NOT NULL,
    "booking_id" UUID,
    "notes" TEXT,
    "used_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "benefit_usage_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_alerts" (
    "id" UUID NOT NULL,
    "alert_type" VARCHAR(80) NOT NULL,
    "severity" VARCHAR(20) NOT NULL DEFAULT 'WARNING',
    "source" VARCHAR(80) NOT NULL,
    "message" TEXT NOT NULL,
    "details_json" JSONB,
    "status" VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "seasonal_discount_campaigns_code_key" ON "seasonal_discount_campaigns"("code");

-- CreateIndex
CREATE INDEX "seasonal_discount_campaigns_status_stay_date_from_stay_date_idx" ON "seasonal_discount_campaigns"("status", "stay_date_from", "stay_date_to");

-- CreateIndex
CREATE INDEX "benefit_usage_logs_membership_id_benefit_id_idx" ON "benefit_usage_logs"("membership_id", "benefit_id");

-- CreateIndex
CREATE INDEX "system_alerts_status_created_at_idx" ON "system_alerts"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_qr_verification_token_key" ON "memberships"("qr_verification_token");

