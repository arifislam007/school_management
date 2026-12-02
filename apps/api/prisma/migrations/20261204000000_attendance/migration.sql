-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'LEAVE');

-- CreateEnum
CREATE TYPE "AttendanceSource" AS ENUM ('MANUAL', 'DEVICE');

-- CreateTable
CREATE TABLE "attendance_periods" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "start_time" TEXT,
    "end_time" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "attendance_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_time_configs" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "in_time" TEXT NOT NULL,
    "late_after" TEXT NOT NULL,
    "out_time" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "attendance_time_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_devices" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "device_code" TEXT NOT NULL,
    "api_key_hash" TEXT NOT NULL,
    "api_key_hint" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_seen_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "attendance_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_mappings" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "device_user_id" TEXT NOT NULL,
    "student_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "device_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_punches" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "device_user_id" TEXT NOT NULL,
    "punched_at" TIMESTAMP(3) NOT NULL,
    "student_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_punches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "period_key" TEXT NOT NULL DEFAULT '',
    "status" "AttendanceStatus" NOT NULL,
    "source" "AttendanceSource" NOT NULL DEFAULT 'MANUAL',
    "in_at" TIMESTAMP(3),
    "out_at" TIMESTAMP(3),
    "note" TEXT,
    "taken_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_records" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "reason" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "leave_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "attendance_periods_institute_id_name_key" ON "attendance_periods"("institute_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_time_configs_institute_id_shift_id_key" ON "attendance_time_configs"("institute_id", "shift_id");

-- CreateIndex
CREATE INDEX "holidays_institute_id_from_date_idx" ON "holidays"("institute_id", "from_date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_devices_api_key_hash_key" ON "attendance_devices"("api_key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_devices_institute_id_device_code_key" ON "attendance_devices"("institute_id", "device_code");

-- CreateIndex
CREATE INDEX "device_mappings_student_id_idx" ON "device_mappings"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "device_mappings_institute_id_device_user_id_key" ON "device_mappings"("institute_id", "device_user_id");

-- CreateIndex
CREATE INDEX "device_punches_institute_id_punched_at_idx" ON "device_punches"("institute_id", "punched_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_punches_device_id_device_user_id_punched_at_key" ON "device_punches"("device_id", "device_user_id", "punched_at");

-- CreateIndex
CREATE INDEX "attendance_records_institute_id_section_id_date_idx" ON "attendance_records"("institute_id", "section_id", "date");

-- CreateIndex
CREATE INDEX "attendance_records_institute_id_date_status_idx" ON "attendance_records"("institute_id", "date", "status");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_institute_id_student_id_date_period_key_key" ON "attendance_records"("institute_id", "student_id", "date", "period_key");

-- CreateIndex
CREATE INDEX "leave_records_institute_id_student_id_from_date_idx" ON "leave_records"("institute_id", "student_id", "from_date");

-- CreateIndex
CREATE UNIQUE INDEX "settings_institute_id_key_key" ON "settings"("institute_id", "key");

