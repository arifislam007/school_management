-- CreateEnum
CREATE TYPE "ExamKind" AS ENUM ('TUTORIAL', 'HALF_YEARLY', 'YEARLY', 'GRAND_FINAL', 'OTHER');

-- CreateTable
CREATE TABLE "exams" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "kind" "ExamKind" NOT NULL DEFAULT 'OTHER',
    "serial" INTEGER NOT NULL DEFAULT 0,
    "start_date" DATE,
    "end_date" DATE,
    "admit_instructions" TEXT,
    "admit_open" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "exams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "short_codes" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "short_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grade_scales" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "grade_scales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grade_ranges" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "scale_id" UUID NOT NULL,
    "min_percent" DECIMAL(5,2) NOT NULL,
    "max_percent" DECIMAL(5,2) NOT NULL,
    "letter" TEXT NOT NULL,
    "gp" DECIMAL(3,2) NOT NULL,
    "remark" TEXT,

    CONSTRAINT "grade_ranges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_subjects" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "exam_subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mark_configs" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "exam_subject_id" UUID NOT NULL,
    "short_code_id" UUID NOT NULL,
    "total_mark" DECIMAL(6,2) NOT NULL,
    "pass_mark" DECIMAL(6,2) NOT NULL,
    "acceptance" DECIMAL(5,2) NOT NULL DEFAULT 100,

    CONSTRAINT "mark_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grand_final_weights" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "grand_exam_id" UUID NOT NULL,
    "source_exam_id" UUID NOT NULL,
    "percent" DECIMAL(5,2) NOT NULL,

    CONSTRAINT "grand_final_weights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fourth_subjects" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fourth_subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_routines" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "room" TEXT,

    CONSTRAINT "exam_routines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_publishes" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "published_at" TIMESTAMP(3),

    CONSTRAINT "exam_publishes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marks" (
    "id" UUID NOT NULL,
    "legacy_id" TEXT,
    "institute_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "exam_subject_id" UUID NOT NULL,
    "short_code_id" UUID NOT NULL,
    "obtained" DECIMAL(6,2),
    "is_absent" BOOLEAN NOT NULL DEFAULT false,
    "entered_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "result_summaries" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "group_id" UUID,
    "student_id" UUID NOT NULL,
    "roll" INTEGER NOT NULL,
    "total_obtained" DECIMAL(8,2) NOT NULL,
    "total_full" DECIMAL(8,2) NOT NULL,
    "percentage" DECIMAL(5,2) NOT NULL,
    "gpa" DECIMAL(3,2) NOT NULL,
    "gpa_without_fourth" DECIMAL(3,2) NOT NULL,
    "letter" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "failed_subjects" INTEGER NOT NULL,
    "missing_marks" INTEGER NOT NULL DEFAULT 0,
    "merit_class" INTEGER,
    "merit_section" INTEGER,
    "merit_group" INTEGER,
    "merit_shift" INTEGER,
    "working_days" INTEGER NOT NULL DEFAULT 0,
    "present_days" INTEGER NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "result_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "result_subjects" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "result_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "subject_code" TEXT NOT NULL,
    "subject_name" TEXT NOT NULL,
    "serial" INTEGER NOT NULL DEFAULT 0,
    "obtained" DECIMAL(7,2) NOT NULL,
    "full_mark" DECIMAL(7,2) NOT NULL,
    "percentage" DECIMAL(5,2) NOT NULL,
    "gp" DECIMAL(3,2) NOT NULL,
    "letter" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "is_fourth" BOOLEAN NOT NULL DEFAULT false,
    "is_missing" BOOLEAN NOT NULL DEFAULT false,
    "parts" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "result_subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "result_runs" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "student_count" INTEGER NOT NULL,
    "processed_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "result_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "special_exams" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "academic_year_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "full_mark" DECIMAL(6,2) NOT NULL,
    "pass_mark" DECIMAL(6,2) NOT NULL,
    "subject_ids" JSONB NOT NULL DEFAULT '[]',
    "exam_date" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "special_exams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "special_marks" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "special_exam_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "obtained" DECIMAL(6,2),
    "is_absent" BOOLEAN NOT NULL DEFAULT false,
    "entered_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "special_marks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "exams_institute_id_academic_year_id_name_key" ON "exams"("institute_id", "academic_year_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "exams_institute_id_legacy_id_key" ON "exams"("institute_id", "legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "short_codes_institute_id_code_key" ON "short_codes"("institute_id", "code");

-- CreateIndex
CREATE INDEX "grade_ranges_scale_id_idx" ON "grade_ranges"("scale_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_subjects_institute_id_exam_id_class_id_subject_id_key" ON "exam_subjects"("institute_id", "exam_id", "class_id", "subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "mark_configs_exam_subject_id_short_code_id_key" ON "mark_configs"("exam_subject_id", "short_code_id");

-- CreateIndex
CREATE UNIQUE INDEX "grand_final_weights_grand_exam_id_source_exam_id_key" ON "grand_final_weights"("grand_exam_id", "source_exam_id");

-- CreateIndex
CREATE UNIQUE INDEX "fourth_subjects_institute_id_academic_year_id_student_id_key" ON "fourth_subjects"("institute_id", "academic_year_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_routines_exam_id_class_id_subject_id_key" ON "exam_routines"("exam_id", "class_id", "subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "exam_publishes_exam_id_class_id_key" ON "exam_publishes"("exam_id", "class_id");

-- CreateIndex
CREATE INDEX "marks_institute_id_exam_id_exam_subject_id_idx" ON "marks"("institute_id", "exam_id", "exam_subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "marks_institute_id_exam_id_student_id_exam_subject_id_short_key" ON "marks"("institute_id", "exam_id", "student_id", "exam_subject_id", "short_code_id");

-- CreateIndex
CREATE INDEX "result_summaries_institute_id_exam_id_class_id_idx" ON "result_summaries"("institute_id", "exam_id", "class_id");

-- CreateIndex
CREATE UNIQUE INDEX "result_summaries_institute_id_exam_id_student_id_key" ON "result_summaries"("institute_id", "exam_id", "student_id");

-- CreateIndex
CREATE INDEX "result_subjects_result_id_idx" ON "result_subjects"("result_id");

-- CreateIndex
CREATE INDEX "result_runs_institute_id_exam_id_class_id_idx" ON "result_runs"("institute_id", "exam_id", "class_id");

-- CreateIndex
CREATE INDEX "special_exams_institute_id_academic_year_id_idx" ON "special_exams"("institute_id", "academic_year_id");

-- CreateIndex
CREATE UNIQUE INDEX "special_marks_special_exam_id_student_id_subject_id_key" ON "special_marks"("special_exam_id", "student_id", "subject_id");

-- AddForeignKey
ALTER TABLE "grade_ranges" ADD CONSTRAINT "grade_ranges_scale_id_fkey" FOREIGN KEY ("scale_id") REFERENCES "grade_scales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mark_configs" ADD CONSTRAINT "mark_configs_exam_subject_id_fkey" FOREIGN KEY ("exam_subject_id") REFERENCES "exam_subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "result_subjects" ADD CONSTRAINT "result_subjects_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "result_summaries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

