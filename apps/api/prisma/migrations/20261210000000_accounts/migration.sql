-- CreateEnum
CREATE TYPE "LedgerType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "VoucherType" AS ENUM ('RECEIPT', 'PAYMENT', 'CONTRA', 'JOURNAL');

-- CreateEnum
CREATE TYPE "VoucherStatus" AS ENUM ('POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FeeKind" AS ENUM ('ADMISSION', 'MONTHLY', 'EXAM', 'OTHER');

-- CreateEnum
CREATE TYPE "WaiverType" AS ENUM ('PERCENT', 'AMOUNT');

-- CreateEnum
CREATE TYPE "StudentFeeStatus" AS ENUM ('UNPAID', 'PARTIAL', 'PAID', 'WAIVED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'BANK', 'BKASH', 'NAGAD', 'ROCKET', 'CARD');

-- CreateEnum
CREATE TYPE "ReceiptStatus" AS ENUM ('ACTIVE', 'CANCELLED');

-- AlterTable
ALTER TABLE "student_categories" ADD COLUMN     "fee_exempt" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ledgers" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "type" "LedgerType" NOT NULL,
    "is_cash_bank" BOOLEAN NOT NULL DEFAULT false,
    "system_key" TEXT,
    "opening_balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "ledgers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vouchers" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "voucher_no" TEXT NOT NULL,
    "type" "VoucherType" NOT NULL,
    "date" DATE NOT NULL,
    "narration" TEXT,
    "party" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" "VoucherStatus" NOT NULL DEFAULT 'POSTED',
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "source_id" UUID,
    "created_by" UUID,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voucher_lines" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "voucher_id" UUID NOT NULL,
    "ledger_id" UUID NOT NULL,
    "debit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "note" TEXT,
    "serial" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "voucher_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_heads" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "kind" "FeeKind" NOT NULL,
    "ledger_id" UUID NOT NULL,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "fee_heads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_rates" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "group_id" UUID,
    "fee_head_id" UUID NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "months" JSONB NOT NULL DEFAULT '[]',
    "exam_ids" JSONB NOT NULL DEFAULT '[]',
    "due_date" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "fee_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_waivers" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "fee_head_id" UUID,
    "type" "WaiverType" NOT NULL,
    "value" DECIMAL(10,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "fee_waivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_fees" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "enrollment_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "fee_head_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "due_date" DATE NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "waiver" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "paid" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "status" "StudentFeeStatus" NOT NULL DEFAULT 'UNPAID',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_fees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "money_receipts" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "student_id" UUID NOT NULL,
    "enrollment_id" UUID,
    "date" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "ledger_id" UUID NOT NULL,
    "reference" TEXT,
    "total" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'ACTIVE',
    "voucher_id" UUID,
    "received_by" UUID,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "money_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "money_receipt_items" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "receipt_id" UUID NOT NULL,
    "student_fee_id" UUID,
    "fee_head_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "money_receipt_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ledgers_institute_id_type_idx" ON "ledgers"("institute_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "ledgers_institute_id_code_key" ON "ledgers"("institute_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ledgers_institute_id_system_key_key" ON "ledgers"("institute_id", "system_key");

-- CreateIndex
CREATE INDEX "vouchers_institute_id_date_idx" ON "vouchers"("institute_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "vouchers_institute_id_voucher_no_key" ON "vouchers"("institute_id", "voucher_no");

-- CreateIndex
CREATE UNIQUE INDEX "vouchers_institute_id_source_source_id_key" ON "vouchers"("institute_id", "source", "source_id");

-- CreateIndex
CREATE INDEX "voucher_lines_institute_id_ledger_id_idx" ON "voucher_lines"("institute_id", "ledger_id");

-- CreateIndex
CREATE INDEX "voucher_lines_voucher_id_idx" ON "voucher_lines"("voucher_id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_heads_institute_id_name_key" ON "fee_heads"("institute_id", "name");

-- CreateIndex
CREATE INDEX "fee_rates_institute_id_academic_year_id_class_id_idx" ON "fee_rates"("institute_id", "academic_year_id", "class_id");

-- CreateIndex
CREATE INDEX "fee_waivers_institute_id_student_id_academic_year_id_idx" ON "fee_waivers"("institute_id", "student_id", "academic_year_id");

-- CreateIndex
CREATE INDEX "student_fees_institute_id_student_id_academic_year_id_idx" ON "student_fees"("institute_id", "student_id", "academic_year_id");

-- CreateIndex
CREATE INDEX "student_fees_institute_id_academic_year_id_class_id_status_idx" ON "student_fees"("institute_id", "academic_year_id", "class_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "student_fees_institute_id_enrollment_id_fee_head_id_period_key" ON "student_fees"("institute_id", "enrollment_id", "fee_head_id", "period");

-- CreateIndex
CREATE INDEX "money_receipts_institute_id_date_idx" ON "money_receipts"("institute_id", "date");

-- CreateIndex
CREATE INDEX "money_receipts_institute_id_student_id_idx" ON "money_receipts"("institute_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "money_receipts_institute_id_receipt_no_key" ON "money_receipts"("institute_id", "receipt_no");

-- CreateIndex
CREATE INDEX "money_receipt_items_receipt_id_idx" ON "money_receipt_items"("receipt_id");

-- CreateIndex
CREATE INDEX "money_receipt_items_institute_id_student_fee_id_idx" ON "money_receipt_items"("institute_id", "student_fee_id");

-- AddForeignKey
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_voucher_id_fkey" FOREIGN KEY ("voucher_id") REFERENCES "vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_ledger_id_fkey" FOREIGN KEY ("ledger_id") REFERENCES "ledgers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "money_receipt_items" ADD CONSTRAINT "money_receipt_items_receipt_id_fkey" FOREIGN KEY ("receipt_id") REFERENCES "money_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A voucher line is either a debit or a credit, never negative.
ALTER TABLE "voucher_lines" ADD CONSTRAINT "voucher_lines_amount_check" CHECK ("debit" >= 0 AND "credit" >= 0 AND ("debit" = 0 OR "credit" = 0));

-- Students in "Full Free" and "Sponsored" categories pay no fees.
UPDATE "student_categories" SET "fee_exempt" = true
WHERE "deleted_at" IS NULL AND (lower("name") LIKE '%full free%' OR lower("name") LIKE '%sponsor%');

-- Schools that do not have them yet get the two free categories.
INSERT INTO "student_categories" ("id", "institute_id", "name", "name_bn", "serial", "fee_exempt", "created_at", "updated_at")
SELECT gen_random_uuid(), i."id", v."name", v."name_bn", v."serial", true, now(), now()
FROM "institutes" i
CROSS JOIN (VALUES ('Full Free', 'সম্পূর্ণ বিনা বেতন', 90, '%full free%'), ('Sponsored', 'স্পন্সরকৃত', 91, '%sponsor%')) AS v("name", "name_bn", "serial", "pattern")
WHERE i."deleted_at" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "student_categories" c
    WHERE c."institute_id" = i."id" AND c."deleted_at" IS NULL AND lower(c."name") LIKE v."pattern"
  )
ON CONFLICT DO NOTHING;
