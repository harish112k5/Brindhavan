-- CreateEnum
CREATE TYPE "InvestmentPlanStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'CLOSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "InvestmentStatus" AS ENUM ('DRAFT', 'PENDING_PAYMENT', 'PENDING_APPROVAL', 'ACTIVE', 'MATURED', 'COMPLETED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InterestScheduleStatus" AS ENUM ('SCHEDULED', 'DUE', 'PROCESSING', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InterestCalculationMethod" AS ENUM ('SIMPLE');

-- CreateEnum
CREATE TYPE "InterestFrequency" AS ENUM ('MONTHLY', 'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL', 'AT_MATURITY');

-- CreateEnum
CREATE TYPE "SecurityEventSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- AlterEnum
ALTER TYPE "AccountScope" ADD VALUE 'INVESTMENT_CAPITAL';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerEntryType" ADD VALUE 'INVESTMENT_PRINCIPAL_IN';
ALTER TYPE "LedgerEntryType" ADD VALUE 'INVESTMENT_INTEREST_OUT';
ALTER TYPE "LedgerEntryType" ADD VALUE 'INVESTMENT_PRINCIPAL_REPAID';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OwnerStatus" ADD VALUE 'DRAFT';
ALTER TYPE "OwnerStatus" ADD VALUE 'KYC_PENDING';
ALTER TYPE "OwnerStatus" ADD VALUE 'CHANGES_REQUESTED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PaymentPurpose" ADD VALUE 'INVESTMENT_PRINCIPAL';
ALTER TYPE "PaymentPurpose" ADD VALUE 'INVESTMENT_INTEREST';
ALTER TYPE "PaymentPurpose" ADD VALUE 'INVESTMENT_REPAYMENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PropertyStatus" ADD VALUE 'CHANGES_REQUESTED';
ALTER TYPE "PropertyStatus" ADD VALUE 'ARCHIVED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RoleCode" ADD VALUE 'SUPER_ADMIN';
ALTER TYPE "RoleCode" ADD VALUE 'INVESTOR';

-- AlterTable
ALTER TABLE "membership_plan_benefits" ADD COLUMN     "benefit_type" VARCHAR(40) NOT NULL DEFAULT 'GENERAL',
ADD COLUMN     "benefit_value" VARCHAR(80),
ADD COLUMN     "description" TEXT,
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "membership_plans" ADD COLUMN     "badge" VARCHAR(40),
ADD COLUMN     "is_recommended" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "max_guests" INTEGER,
ADD COLUMN     "max_rooms_per_night" INTEGER,
ADD COLUMN     "registration_fee" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "renewal_price" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "owners" ADD COLUMN     "agreement_accepted_at" TIMESTAMPTZ(6),
ADD COLUMN     "agreement_version" VARCHAR(40);

-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "area" VARCHAR(120),
ADD COLUMN     "child_policy" TEXT,
ADD COLUMN     "contact_email" VARCHAR(160),
ADD COLUMN     "contact_person" VARCHAR(120),
ADD COLUMN     "contact_phone" VARCHAR(24),
ADD COLUMN     "district" VARCHAR(80),
ADD COLUMN     "entire_property_price" DECIMAL(14,2),
ADD COLUMN     "event_base_price" DECIMAL(14,2),
ADD COLUMN     "event_restrictions" TEXT,
ADD COLUMN     "guest_id_policy" TEXT,
ADD COLUMN     "nearby_attractions" TEXT,
ADD COLUMN     "pet_policy" TEXT,
ADD COLUMN     "smoking_policy" TEXT;

-- AlterTable
ALTER TABLE "room_types" ADD COLUMN     "extra_bed_price" DECIMAL(14,2),
ADD COLUMN     "extra_bed_supported" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "extra_person_charge" DECIMAL(14,2),
ADD COLUMN     "min_stay_nights" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "property_revisions" (
    "id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "changes_json" JSONB NOT NULL,
    "summary" TEXT,
    "status" "PropertyStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "submitted_by_id" UUID NOT NULL,
    "reviewed_by_id" UUID,
    "rejection_reason" TEXT,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(6),

    CONSTRAINT "property_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "property_approval_history" (
    "id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "from_status" "PropertyStatus" NOT NULL,
    "to_status" "PropertyStatus" NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "property_approval_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investors" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "investor_code" VARCHAR(40) NOT NULL,
    "address" TEXT NOT NULL,
    "tax_identifier" VARCHAR(40),
    "nominee_name" VARCHAR(120),
    "nominee_relation" VARCHAR(60),
    "bank_account_holder" VARCHAR(120),
    "bank_name" VARCHAR(120),
    "bank_account_last4" VARCHAR(8),
    "bank_account_enc" TEXT,
    "bank_routing_code" VARCHAR(32),
    "agreement_version" VARCHAR(40),
    "agreement_accepted_at" TIMESTAMPTZ(6),
    "status" "OwnerStatus" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" TEXT,
    "verified_by_id" UUID,
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "investors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investor_documents" (
    "id" UUID NOT NULL,
    "investor_id" UUID NOT NULL,
    "document_type" VARCHAR(60) NOT NULL,
    "storage_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMPTZ(6),

    CONSTRAINT "investor_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investor_verifications" (
    "id" UUID NOT NULL,
    "investor_id" UUID NOT NULL,
    "from_status" "OwnerStatus" NOT NULL,
    "to_status" "OwnerStatus" NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investor_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investment_plans" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT NOT NULL,
    "investment_model" VARCHAR(60) NOT NULL DEFAULT 'BUSINESS_DEBT',
    "property_id" UUID,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "min_amount" DECIMAL(14,2) NOT NULL,
    "max_amount" DECIMAL(14,2) NOT NULL,
    "duration_months" INTEGER NOT NULL,
    "annual_rate_percent" DECIMAL(6,3) NOT NULL,
    "calculation_method" "InterestCalculationMethod" NOT NULL DEFAULT 'SIMPLE',
    "payment_frequency" "InterestFrequency" NOT NULL DEFAULT 'MONTHLY',
    "early_withdrawal_terms" TEXT,
    "applicable_deductions" TEXT,
    "agreement_version" VARCHAR(40) NOT NULL DEFAULT 'v1.0',
    "opens_at" TIMESTAMPTZ(6),
    "closes_at" TIMESTAMPTZ(6),
    "status" "InvestmentPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "display_order" INTEGER NOT NULL DEFAULT 0,
    "is_sample_data" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "investment_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investments" (
    "id" UUID NOT NULL,
    "investment_code" VARCHAR(40) NOT NULL,
    "investor_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "principal_amount" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "total_interest_proj" DECIMAL(14,2) NOT NULL,
    "interest_paid_total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "principal_repaid_amt" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "payment_reference" VARCHAR(80),
    "status" "InvestmentStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "rejection_reason" TEXT,
    "starts_at" TIMESTAMPTZ(6),
    "maturity_date" DATE,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "investments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investment_agreements" (
    "id" UUID NOT NULL,
    "investment_id" UUID NOT NULL,
    "plan_name" VARCHAR(120) NOT NULL,
    "investment_model" VARCHAR(60) NOT NULL,
    "agreement_version" VARCHAR(40) NOT NULL,
    "principal_amount" DECIMAL(14,2) NOT NULL,
    "annual_rate_percent" DECIMAL(6,3) NOT NULL,
    "duration_months" INTEGER NOT NULL,
    "calculation_method" "InterestCalculationMethod" NOT NULL,
    "payment_frequency" "InterestFrequency" NOT NULL,
    "early_withdrawal_terms" TEXT,
    "applicable_deductions" TEXT,
    "terms_summary" TEXT NOT NULL,
    "accepted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investment_agreements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investment_interest_schedules" (
    "id" UUID NOT NULL,
    "investment_id" UUID NOT NULL,
    "installment_no" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "scheduled_amount" DECIMAL(14,2) NOT NULL,
    "paid_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "InterestScheduleStatus" NOT NULL DEFAULT 'SCHEDULED',
    "payment_ref" VARCHAR(80),
    "paid_at" TIMESTAMPTZ(6),

    CONSTRAINT "investment_interest_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investment_interest_payments" (
    "id" UUID NOT NULL,
    "investment_id" UUID NOT NULL,
    "schedule_id" UUID,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "payment_ref" VARCHAR(80) NOT NULL,
    "recorded_by_id" UUID NOT NULL,
    "notes" TEXT,
    "paid_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investment_interest_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investment_principal_repayments" (
    "id" UUID NOT NULL,
    "investment_id" UUID NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "payment_ref" VARCHAR(80) NOT NULL,
    "recorded_by_id" UUID NOT NULL,
    "notes" TEXT,
    "repaid_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investment_principal_repayments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_events" (
    "id" UUID NOT NULL,
    "event_type" VARCHAR(80) NOT NULL,
    "severity" "SecurityEventSeverity" NOT NULL DEFAULT 'MEDIUM',
    "actor_user_id" UUID,
    "ip_address" VARCHAR(64),
    "request_id" VARCHAR(80),
    "description" TEXT NOT NULL,
    "meta_json" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_approval_requests" (
    "id" UUID NOT NULL,
    "request_type" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(80) NOT NULL,
    "entity_id" VARCHAR(80) NOT NULL,
    "payload_json" JSONB NOT NULL,
    "requested_by" UUID NOT NULL,
    "approved_by" UUID,
    "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMPTZ(6),

    CONSTRAINT "admin_approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "property_revisions_status_submitted_at_idx" ON "property_revisions"("status", "submitted_at");

-- CreateIndex
CREATE UNIQUE INDEX "property_revisions_property_id_revision_no_key" ON "property_revisions"("property_id", "revision_no");

-- CreateIndex
CREATE INDEX "property_approval_history_property_id_created_at_idx" ON "property_approval_history"("property_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "investors_user_id_key" ON "investors"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "investors_investor_code_key" ON "investors"("investor_code");

-- CreateIndex
CREATE INDEX "investors_status_idx" ON "investors"("status");

-- CreateIndex
CREATE UNIQUE INDEX "investment_plans_code_key" ON "investment_plans"("code");

-- CreateIndex
CREATE INDEX "investment_plans_status_display_order_idx" ON "investment_plans"("status", "display_order");

-- CreateIndex
CREATE UNIQUE INDEX "investments_investment_code_key" ON "investments"("investment_code");

-- CreateIndex
CREATE UNIQUE INDEX "investments_payment_reference_key" ON "investments"("payment_reference");

-- CreateIndex
CREATE INDEX "investments_investor_id_status_idx" ON "investments"("investor_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "investment_agreements_investment_id_key" ON "investment_agreements"("investment_id");

-- CreateIndex
CREATE INDEX "investment_interest_schedules_status_due_date_idx" ON "investment_interest_schedules"("status", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "investment_interest_schedules_investment_id_installment_no_key" ON "investment_interest_schedules"("investment_id", "installment_no");

-- CreateIndex
CREATE UNIQUE INDEX "investment_interest_payments_idempotency_key_key" ON "investment_interest_payments"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "investment_principal_repayments_idempotency_key_key" ON "investment_principal_repayments"("idempotency_key");

-- CreateIndex
CREATE INDEX "security_events_event_type_created_at_idx" ON "security_events"("event_type", "created_at");

-- CreateIndex
CREATE INDEX "security_events_severity_created_at_idx" ON "security_events"("severity", "created_at");

-- CreateIndex
CREATE INDEX "admin_approval_requests_status_request_type_idx" ON "admin_approval_requests"("status", "request_type");

-- AddForeignKey
ALTER TABLE "property_revisions" ADD CONSTRAINT "property_revisions_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_approval_history" ADD CONSTRAINT "property_approval_history_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investors" ADD CONSTRAINT "investors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investor_documents" ADD CONSTRAINT "investor_documents_investor_id_fkey" FOREIGN KEY ("investor_id") REFERENCES "investors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investor_verifications" ADD CONSTRAINT "investor_verifications_investor_id_fkey" FOREIGN KEY ("investor_id") REFERENCES "investors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_plans" ADD CONSTRAINT "investment_plans_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investments" ADD CONSTRAINT "investments_investor_id_fkey" FOREIGN KEY ("investor_id") REFERENCES "investors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investments" ADD CONSTRAINT "investments_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "investment_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_agreements" ADD CONSTRAINT "investment_agreements_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_interest_schedules" ADD CONSTRAINT "investment_interest_schedules_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_interest_payments" ADD CONSTRAINT "investment_interest_payments_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_interest_payments" ADD CONSTRAINT "investment_interest_payments_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "investment_interest_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_principal_repayments" ADD CONSTRAINT "investment_principal_repayments_investment_id_fkey" FOREIGN KEY ("investment_id") REFERENCES "investments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
