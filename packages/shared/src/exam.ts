import { z } from 'zod';
import { isoDate } from './attendance';

const optionalText = (max: number) => z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().trim().max(max).optional());
const optionalDate = z.preprocess((v) => (v === '' || v === null ? undefined : v), isoDate.optional());
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 10:00');
const mark = z.coerce.number().min(0).max(1000);

export const EXAM_KINDS = ['TUTORIAL', 'HALF_YEARLY', 'YEARLY', 'GRAND_FINAL', 'OTHER'] as const;

export const examSchema = z
  .object({
    academicYearId: z.string().uuid(),
    name: z.string().trim().min(1).max(80),
    nameBn: optionalText(80),
    kind: z.enum(EXAM_KINDS).default('OTHER'),
    serial: z.coerce.number().int().min(0).max(99).default(0),
    startDate: optionalDate,
    endDate: optionalDate,
  })
  .refine((v) => !v.startDate || !v.endDate || v.startDate <= v.endDate, { path: ['endDate'], message: 'End date is before start date' });

export const shortCodeSchema = z.object({
  code: z.string().trim().min(1).max(12).regex(/^[A-Za-z0-9_-]+$/, 'Letters and numbers only'),
  name: z.string().trim().min(1).max(60),
  serial: z.coerce.number().int().min(0).max(99).default(0),
});

export const gradeScaleSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    ranges: z
      .array(
        z.object({
          minPercent: z.coerce.number().min(0).max(100),
          maxPercent: z.coerce.number().min(0).max(100),
          letter: z.string().trim().min(1).max(4),
          gp: z.coerce.number().min(0).max(5),
          remark: optionalText(40),
        }),
      )
      .min(2)
      .max(15),
  })
  .superRefine((v, ctx) => {
    const sorted = [...v.ranges].sort((a, b) => a.minPercent - b.minPercent);
    if (sorted[0].minPercent !== 0) ctx.addIssue({ code: 'custom', path: ['ranges'], message: 'The lowest range must start at 0' });
    if (Math.max(...sorted.map((r) => r.maxPercent)) < 100) ctx.addIssue({ code: 'custom', path: ['ranges'], message: 'The highest range must reach 100' });
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i].minPercent > sorted[i].maxPercent) ctx.addIssue({ code: 'custom', path: ['ranges'], message: `${sorted[i].letter}: minimum is above maximum` });
      if (i > 0 && sorted[i].minPercent <= sorted[i - 1].maxPercent) ctx.addIssue({ code: 'custom', path: ['ranges'], message: `${sorted[i].letter} overlaps ${sorted[i - 1].letter}` });
    }
    if (!sorted.some((r) => r.gp === 0)) ctx.addIssue({ code: 'custom', path: ['ranges'], message: 'One range must be the fail grade (GP 0)' });
  });

export const examConfigSchema = z.object({
  classId: z.string().uuid(),
  subjects: z
    .array(
      z.object({
        subjectId: z.string().uuid(),
        serial: z.coerce.number().int().min(0).max(99).default(0),
        parts: z
          .array(
            z
              .object({
                shortCodeId: z.string().uuid(),
                totalMark: mark.refine((n) => n > 0, 'Must be more than 0'),
                passMark: mark,
                acceptance: z.coerce.number().min(1).max(100).default(100),
              })
              .refine((p) => p.passMark <= p.totalMark, { path: ['passMark'], message: 'Pass mark is above the total' }),
          )
          .min(1, 'Add at least one part (e.g. CQ)')
          .max(6),
      }),
    )
    .max(40),
});
export type ExamConfigInput = z.input<typeof examConfigSchema>;

export const weightsSchema = z
  .object({ weights: z.array(z.object({ sourceExamId: z.string().uuid(), percent: z.coerce.number().min(0.01).max(100) })).min(1).max(10) })
  .refine((v) => Math.abs(v.weights.reduce((t, w) => t + w.percent, 0) - 100) < 0.01, { path: ['weights'], message: 'Weights must add up to 100%' });

export const fourthSubjectSaveSchema = z.object({
  academicYearId: z.string().uuid(),
  items: z.array(z.object({ studentId: z.string().uuid(), subjectId: z.string().uuid().nullable() })).min(1).max(500),
});

export const examRoutineSchema = z.object({
  classId: z.string().uuid(),
  items: z
    .array(
      z
        .object({ subjectId: z.string().uuid(), date: isoDate, startTime: hhmm, endTime: hhmm, room: optionalText(30) })
        .refine((v) => v.startTime < v.endTime, { path: ['endTime'], message: 'End time must be after start time' }),
    )
    .max(40),
});

export const admitSettingsSchema = z.object({
  admitInstructions: optionalText(3000),
  admitOpen: z.boolean().default(false),
});

export const publishSchema = z.object({ classId: z.string().uuid(), isPublished: z.boolean() });
export const processSchema = z.object({ classId: z.string().uuid() });

export const marksSaveSchema = z.object({
  sectionId: z.string().uuid(),
  subjectId: z.string().uuid(),
  marks: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        shortCodeId: z.string().uuid(),
        obtained: z.preprocess((v) => (v === '' || v === undefined ? null : v), mark.nullable()),
        isAbsent: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(3000),
});
export type MarksSaveInput = z.input<typeof marksSaveSchema>;

export const specialExamSchema = z
  .object({
    academicYearId: z.string().uuid(),
    classId: z.string().uuid(),
    name: z.string().trim().min(1).max(100),
    fullMark: mark.refine((n) => n > 0, 'Must be more than 0'),
    passMark: mark,
    subjectIds: z.array(z.string().uuid()).min(1).max(30),
    examDate: optionalDate,
  })
  .refine((v) => v.passMark <= v.fullMark, { path: ['passMark'], message: 'Pass mark is above the full mark' });

export const specialMarksSchema = z.object({
  sectionId: z.string().uuid(),
  marks: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        subjectId: z.string().uuid(),
        obtained: z.preprocess((v) => (v === '' || v === undefined ? null : v), mark.nullable()),
        isAbsent: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(5000),
});

export const EXAM_REPORTS = ['results', 'merit', 'failed', 'at-a-glance', 'grading', 'subject-grading', 'pass-fail', 'unassigned', 'tabulation'] as const;
export type ExamReport = (typeof EXAM_REPORTS)[number];

export interface ResultPublishedEvent {
  instituteId: string;
  examId: string;
  classId: string;
}

// ---------------------------------------------------------------- printable PDFs

export const PDF_LANGS = ['en', 'bn'] as const;
export type PdfLang = (typeof PDF_LANGS)[number];
export const EXAM_PDF_KINDS = ['result-cards', 'tabulation', 'admit-cards'] as const;

/**
 * Result cards or a tabulation sheet. Scope: a whole class, one section, or one student
 * (the student's class and section are found from the result).
 */
export const examPdfSchema = z
  .object({
    examId: z.string().uuid(),
    kind: z.enum(EXAM_PDF_KINDS),
    classId: z.string().uuid().optional(),
    sectionId: z.string().uuid().optional(),
    studentId: z.string().uuid().optional(),
    lang: z.enum(PDF_LANGS).default('en'),
  })
  .refine((v) => v.classId || v.studentId, { path: ['classId'], message: 'Choose a class or a student' });
export type ExamPdfInput = z.output<typeof examPdfSchema>;
