-- CreateEnum
CREATE TYPE "WeekDay" AS ENUM ('SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI');

-- CreateEnum
CREATE TYPE "NoticeAudience" AS ENUM ('ALL', 'CLASS', 'STAFF');

-- CreateEnum
CREATE TYPE "SmsProvider" AS ENUM ('MOCK', 'SSL_WIRELESS', 'BULKSMSBD');

-- CreateEnum
CREATE TYPE "SmsBalanceType" AS ENUM ('GENERAL', 'MASKING');

-- CreateEnum
CREATE TYPE "PurchaseStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SmsStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'FAILED');

-- CreateTable
CREATE TABLE "routine_periods" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "shift_id" UUID,
    "name" TEXT NOT NULL,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "is_break" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "routine_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routine_slots" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "day" "WeekDay" NOT NULL,
    "period_id" UUID NOT NULL,
    "subject_id" UUID,
    "teacher_id" UUID,
    "room" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "routine_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notices" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "heading" TEXT,
    "body" TEXT,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "pdf_key" TEXT,
    "publish_date" DATE NOT NULL,
    "audience" "NoticeAudience" NOT NULL DEFAULT 'ALL',
    "class_ids" JSONB NOT NULL DEFAULT '[]',
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_gateway_configs" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "provider" "SmsProvider" NOT NULL DEFAULT 'MOCK',
    "credentials_encrypted" TEXT,
    "sender_id" TEXT,
    "masking_sender_id" TEXT,
    "cost_general" DECIMAL(8,4) NOT NULL DEFAULT 0.35,
    "cost_masking" DECIMAL(8,4) NOT NULL DEFAULT 0.60,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sms_gateway_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_templates" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'GENERAL',
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "sms_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_ledger" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "type" "SmsBalanceType" NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "ref_id" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sms_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_purchase_requests" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "type" "SmsBalanceType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "amount" DECIMAL(10,2),
    "note" TEXT,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sms_purchase_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_batches" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "masking" BOOLEAN NOT NULL DEFAULT false,
    "total_recipients" INTEGER NOT NULL,
    "total_segments" INTEGER NOT NULL,
    "sent_count" INTEGER NOT NULL DEFAULT 0,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "job_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sms_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sms_messages" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "recipient_type" TEXT NOT NULL,
    "recipient_id" UUID,
    "recipient_name" TEXT,
    "mobile" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "unicode" BOOLEAN NOT NULL DEFAULT false,
    "segments" INTEGER NOT NULL,
    "status" "SmsStatus" NOT NULL DEFAULT 'QUEUED',
    "provider_message_id" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sms_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "routine_periods_institute_id_shift_id_idx" ON "routine_periods"("institute_id", "shift_id");

-- CreateIndex
CREATE INDEX "routine_slots_institute_id_academic_year_id_teacher_id_day__idx" ON "routine_slots"("institute_id", "academic_year_id", "teacher_id", "day", "period_id");

-- CreateIndex
CREATE UNIQUE INDEX "routine_slots_institute_id_academic_year_id_section_id_day__key" ON "routine_slots"("institute_id", "academic_year_id", "section_id", "day", "period_id");

-- CreateIndex
CREATE INDEX "notices_institute_id_publish_date_idx" ON "notices"("institute_id", "publish_date");

-- CreateIndex
CREATE UNIQUE INDEX "notices_institute_id_legacy_id_key" ON "notices"("institute_id", "legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "sms_gateway_configs_institute_id_key" ON "sms_gateway_configs"("institute_id");

-- CreateIndex
CREATE UNIQUE INDEX "sms_templates_institute_id_name_key" ON "sms_templates"("institute_id", "name");

-- CreateIndex
CREATE INDEX "sms_ledger_institute_id_type_idx" ON "sms_ledger"("institute_id", "type");

-- CreateIndex
CREATE INDEX "sms_purchase_requests_institute_id_status_idx" ON "sms_purchase_requests"("institute_id", "status");

-- CreateIndex
CREATE INDEX "sms_batches_institute_id_created_at_idx" ON "sms_batches"("institute_id", "created_at");

-- CreateIndex
CREATE INDEX "sms_messages_institute_id_batch_id_status_idx" ON "sms_messages"("institute_id", "batch_id", "status");

-- CreateIndex
CREATE INDEX "sms_messages_institute_id_created_at_idx" ON "sms_messages"("institute_id", "created_at");

-- CreateIndex
CREATE INDEX "sms_messages_institute_id_mobile_idx" ON "sms_messages"("institute_id", "mobile");

