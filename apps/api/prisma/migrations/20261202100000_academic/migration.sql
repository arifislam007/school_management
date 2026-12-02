-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- CreateEnum
CREATE TYPE "Religion" AS ENUM ('ISLAM', 'HINDUISM', 'BUDDHISM', 'CHRISTIANITY', 'OTHER');

-- CreateEnum
CREATE TYPE "SubjectType" AS ENUM ('COMPULSORY', 'ELECTIVE', 'OPTIONAL');

-- CreateEnum
CREATE TYPE "EnrollmentStatus" AS ENUM ('ACTIVE', 'PROMOTED', 'LEFT');

-- AlterTable
ALTER TABLE "institutes" DROP COLUMN "current_academic_year";

-- CreateTable
CREATE TABLE "academic_years" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "start_date" DATE,
    "end_date" DATE,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_current" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "academic_years_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "classes" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "numeric_value" INTEGER NOT NULL,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "has_groups" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shifts" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sections" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "study_groups" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "study_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_categories" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "student_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subjects" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "group_id" UUID,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "type" "SubjectType" NOT NULL DEFAULT 'COMPULSORY',
    "can_be_fourth" BOOLEAN NOT NULL DEFAULT false,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_assignments" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "teacher_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "subject_id" UUID,
    "is_class_teacher" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "teacher_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "student_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "gender" "Gender" NOT NULL,
    "religion" "Religion" NOT NULL,
    "date_of_birth" DATE,
    "blood_group" TEXT,
    "birth_reg_no" TEXT,
    "mobile" TEXT,
    "email" TEXT,
    "father_name" TEXT,
    "mother_name" TEXT,
    "guardian_name" TEXT,
    "guardian_relation" TEXT,
    "guardian_mobile" TEXT,
    "photo_key" TEXT,
    "present_address" JSONB,
    "permanent_address" JSONB,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_enrollments" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "group_id" UUID,
    "category_id" UUID,
    "roll" INTEGER NOT NULL,
    "registration_no" TEXT,
    "status" "EnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "student_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "id_sequences" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "prefix" TEXT NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "id_sequences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "academic_years_institute_id_idx" ON "academic_years"("institute_id");

-- CreateIndex
CREATE UNIQUE INDEX "academic_years_institute_id_name_key" ON "academic_years"("institute_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "academic_years_institute_id_legacy_id_key" ON "academic_years"("institute_id", "legacy_id");

-- CreateIndex
CREATE INDEX "classes_institute_id_idx" ON "classes"("institute_id");

-- CreateIndex
CREATE UNIQUE INDEX "classes_institute_id_name_key" ON "classes"("institute_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "classes_institute_id_legacy_id_key" ON "classes"("institute_id", "legacy_id");

-- CreateIndex
CREATE INDEX "shifts_institute_id_idx" ON "shifts"("institute_id");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_institute_id_name_key" ON "shifts"("institute_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_institute_id_legacy_id_key" ON "shifts"("institute_id", "legacy_id");

-- CreateIndex
CREATE INDEX "sections_institute_id_idx" ON "sections"("institute_id");

-- CreateIndex
CREATE UNIQUE INDEX "sections_institute_id_class_id_shift_id_name_key" ON "sections"("institute_id", "class_id", "shift_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "sections_institute_id_legacy_id_key" ON "sections"("institute_id", "legacy_id");

-- CreateIndex
CREATE INDEX "study_groups_institute_id_idx" ON "study_groups"("institute_id");

-- CreateIndex
CREATE UNIQUE INDEX "study_groups_institute_id_name_key" ON "study_groups"("institute_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "study_groups_institute_id_legacy_id_key" ON "study_groups"("institute_id", "legacy_id");

-- CreateIndex
CREATE INDEX "student_categories_institute_id_idx" ON "student_categories"("institute_id");

-- CreateIndex
CREATE UNIQUE INDEX "student_categories_institute_id_name_key" ON "student_categories"("institute_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "student_categories_institute_id_legacy_id_key" ON "student_categories"("institute_id", "legacy_id");

-- CreateIndex
CREATE INDEX "subjects_institute_id_class_id_idx" ON "subjects"("institute_id", "class_id");

-- CreateIndex
CREATE UNIQUE INDEX "subjects_institute_id_legacy_id_key" ON "subjects"("institute_id", "legacy_id");

-- CreateIndex
CREATE INDEX "teacher_assignments_institute_id_academic_year_id_idx" ON "teacher_assignments"("institute_id", "academic_year_id");

-- CreateIndex
CREATE INDEX "teacher_assignments_teacher_id_idx" ON "teacher_assignments"("teacher_id");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_assignments_institute_id_legacy_id_key" ON "teacher_assignments"("institute_id", "legacy_id");

-- CreateIndex
CREATE INDEX "students_institute_id_name_idx" ON "students"("institute_id", "name");

-- CreateIndex
CREATE INDEX "students_mobile_idx" ON "students"("mobile");

-- CreateIndex
CREATE UNIQUE INDEX "students_institute_id_student_code_key" ON "students"("institute_id", "student_code");

-- CreateIndex
CREATE UNIQUE INDEX "students_institute_id_legacy_id_key" ON "students"("institute_id", "legacy_id");

-- CreateIndex
CREATE INDEX "student_enrollments_institute_id_academic_year_id_section_i_idx" ON "student_enrollments"("institute_id", "academic_year_id", "section_id", "roll");

-- CreateIndex
CREATE INDEX "student_enrollments_student_id_idx" ON "student_enrollments"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "student_enrollments_institute_id_legacy_id_key" ON "student_enrollments"("institute_id", "legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "id_sequences_institute_id_prefix_key" ON "id_sequences"("institute_id", "prefix");

-- AddForeignKey
ALTER TABLE "sections" ADD CONSTRAINT "sections_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sections" ADD CONSTRAINT "sections_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "study_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_teacher_id_fkey" FOREIGN KEY ("teacher_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_assignments" ADD CONSTRAINT "teacher_assignments_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_enrollments" ADD CONSTRAINT "student_enrollments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_enrollments" ADD CONSTRAINT "student_enrollments_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_enrollments" ADD CONSTRAINT "student_enrollments_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_enrollments" ADD CONSTRAINT "student_enrollments_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_enrollments" ADD CONSTRAINT "student_enrollments_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "sections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_enrollments" ADD CONSTRAINT "student_enrollments_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "study_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_enrollments" ADD CONSTRAINT "student_enrollments_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "student_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

