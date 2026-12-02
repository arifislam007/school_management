-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('SUBMITTED', 'PAID', 'APPROVED', 'REJECTED', 'CONVERTED');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('MOCK', 'SSLCOMMERZ', 'BKASH', 'NAGAD', 'CASH');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('INITIATED', 'PAID', 'FAILED');

-- CreateTable
CREATE TABLE "admission_circulars" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "class_ids" JSONB NOT NULL DEFAULT '[]',
    "fee" DECIMAL(10,2) NOT NULL,
    "opens_at" DATE NOT NULL,
    "closes_at" DATE NOT NULL,
    "is_open" BOOLEAN NOT NULL DEFAULT true,
    "instructions" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "admission_circulars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admission_applications" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "circular_id" UUID NOT NULL,
    "application_no" TEXT NOT NULL,
    "access_key_hash" TEXT NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "class_id" UUID NOT NULL,
    "group_id" UUID,
    "shift_id" UUID,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "gender" "Gender" NOT NULL,
    "religion" "Religion" NOT NULL,
    "date_of_birth" DATE NOT NULL,
    "birth_reg_no" TEXT,
    "mobile" TEXT NOT NULL,
    "email" TEXT,
    "father_name" TEXT NOT NULL,
    "mother_name" TEXT NOT NULL,
    "guardian_name" TEXT,
    "guardian_mobile" TEXT,
    "present_address" JSONB,
    "permanent_address" JSONB,
    "previous_school" TEXT,
    "previous_class" TEXT,
    "previous_result" TEXT,
    "photo_key" TEXT,
    "fee" DECIMAL(10,2) NOT NULL,
    "paid_at" TIMESTAMP(3),
    "converted_student_id" UUID,
    "decided_by" UUID,
    "decision_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "admission_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'INITIATED',
    "tran_id" TEXT NOT NULL,
    "provider_ref" TEXT,
    "raw" JSONB,
    "note" TEXT,
    "recorded_by" UUID,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_webhook_logs" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "tran_id" TEXT,
    "valid" BOOLEAN NOT NULL,
    "message" TEXT,
    "body" JSONB,
    "ip" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_webhook_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admission_circulars_institute_id_is_open_idx" ON "admission_circulars"("institute_id", "is_open");

-- CreateIndex
CREATE INDEX "admission_applications_institute_id_circular_id_status_idx" ON "admission_applications"("institute_id", "circular_id", "status");

-- CreateIndex
CREATE INDEX "admission_applications_institute_id_created_at_idx" ON "admission_applications"("institute_id", "created_at");

-- CreateIndex
CREATE INDEX "admission_applications_mobile_idx" ON "admission_applications"("mobile");

-- CreateIndex
CREATE UNIQUE INDEX "admission_applications_institute_id_application_no_key" ON "admission_applications"("institute_id", "application_no");

-- CreateIndex
CREATE UNIQUE INDEX "payments_tran_id_key" ON "payments"("tran_id");

-- CreateIndex
CREATE INDEX "payments_institute_id_application_id_idx" ON "payments"("institute_id", "application_id");

-- CreateIndex
CREATE INDEX "payment_webhook_logs_tran_id_idx" ON "payment_webhook_logs"("tran_id");

