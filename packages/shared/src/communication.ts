import { z } from 'zod';
import { isoDate } from './attendance';
import { bdMobile } from './schemas';

// ---------------------------------------------------------------- SMS length

// GSM 03.38 basic set; anything else (e.g. Bangla) forces UCS-2 (Unicode) encoding.
const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXTENDED = '^{}\\[~]|€\f';

export interface SmsLength {
  unicode: boolean;
  /** Characters as the network counts them (GSM extended characters count as 2). */
  length: number;
  segments: number;
  perSegment: number;
}

/** How many SMS parts a message needs. Bangla text uses Unicode: 70 chars, or 67 per part. */
export function smsLength(text: string): SmsLength {
  const chars = [...text];
  const unicode = chars.some((c) => !GSM_BASIC.includes(c) && !GSM_EXTENDED.includes(c));
  if (unicode) {
    const length = chars.length;
    const perSegment = length <= 70 ? 70 : 67;
    return { unicode, length, segments: length === 0 ? 0 : Math.ceil(length / perSegment), perSegment };
  }
  const length = chars.reduce((n, c) => n + (GSM_EXTENDED.includes(c) ? 2 : 1), 0);
  const perSegment = length <= 160 ? 160 : 153;
  return { unicode, length, segments: length === 0 ? 0 : Math.ceil(length / perSegment), perSegment };
}

// ---------------------------------------------------------------- templates

export const SMS_PLACEHOLDERS = ['name', 'id', 'roll', 'class', 'section', 'gpa', 'date', 'school', 'status'] as const;

/** Replaces {placeholders}. Unknown placeholders are left as they are. */
export function renderSms(template: string, values: Record<string, string | number | null | undefined>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const v = values[key] ?? values[key.toLowerCase()];
    return v === undefined || v === null ? match : String(v);
  });
}

/** 01XXXXXXXXX → 8801XXXXXXXXX (format most Bangladeshi gateways expect). */
export function toInternationalBd(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  if (digits.startsWith('880')) return digits;
  if (digits.startsWith('0')) return `88${digits}`;
  return `880${digits}`;
}

/** Normalises to 01XXXXXXXXX, or returns null when it is not a valid Bangladeshi mobile. */
export function normalizeBdMobile(value: string | null | undefined): string | null {
  if (!value) return null;
  let d = String(value).replace(/[\s()+-]/g, '');
  if (d.startsWith('880')) d = d.slice(2);
  else if (d.startsWith('88')) d = d.slice(2);
  if (/^1[3-9]\d{8}$/.test(d)) d = `0${d}`;
  return /^01[3-9]\d{8}$/.test(d) ? d : null;
}

// ---------------------------------------------------------------- SMS schemas

export const SMS_PROVIDERS = ['MOCK', 'SSL_WIRELESS', 'BULKSMSBD'] as const;
export const SMS_EVENT_KEYS = ['attendance_absent', 'attendance_late', 'student_registered', 'result_published', 'admission_paid'] as const;
export type SmsEventKey = (typeof SMS_EVENT_KEYS)[number];

export const gatewaySchema = z.object({
  provider: z.enum(SMS_PROVIDERS),
  /** Provider credentials, e.g. { apiKey } or { apiToken, sid }. Omit to keep the saved ones. */
  credentials: z.record(z.string(), z.string().max(300)).optional(),
  senderId: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().max(30).optional()),
  maskingSenderId: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().max(30).optional()),
  costGeneral: z.coerce.number().min(0).max(100).default(0.35),
  costMasking: z.coerce.number().min(0).max(100).default(0.6),
  isActive: z.boolean().default(true),
});

export const smsTemplateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  category: z.string().trim().max(40).default('GENERAL'),
  body: z.string().trim().min(1).max(1000),
});

export const smsEventSettingSchema = z.object({
  enabled: z.boolean(),
  body: z.string().trim().min(1).max(1000),
});
export const smsEventSettingsSchema = z.record(z.enum(SMS_EVENT_KEYS), smsEventSettingSchema);

export const purchaseRequestSchema = z.object({
  type: z.enum(['GENERAL', 'MASKING']),
  quantity: z.coerce.number().int().min(1).max(1_000_000),
  amount: z.coerce.number().min(0).optional(),
  note: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().max(300).optional()),
});

export const SMS_AUDIENCES = ['STUDENTS', 'STAFF', 'NUMBERS'] as const;

export const smsSendSchema = z
  .object({
    audience: z.enum(SMS_AUDIENCES),
    body: z.string().trim().min(1, 'Write the message').max(1000),
    masking: z.boolean().default(false),
    title: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().max(120).optional()),
    /** STUDENTS: limit to these (all in the current year when empty). */
    academicYearId: z.string().uuid().optional(),
    classIds: z.array(z.string().uuid()).max(50).default([]),
    sectionIds: z.array(z.string().uuid()).max(200).default([]),
    groupIds: z.array(z.string().uuid()).max(20).default([]),
    studentIds: z.array(z.string().uuid()).max(2000).default([]),
    /** STAFF: specific users, or all active users with a mobile number when empty. */
    userIds: z.array(z.string().uuid()).max(500).default([]),
    userTypes: z.array(z.enum(['ADMIN', 'TEACHER', 'STAFF'])).default([]),
    /** NUMBERS: typed or pasted mobile numbers. */
    numbers: z.array(z.string().trim().max(20)).max(2000).default([]),
  })
  .refine((v) => v.audience !== 'NUMBERS' || v.numbers.length > 0, { path: ['numbers'], message: 'Add at least one number' });
export type SmsSendInput = z.input<typeof smsSendSchema>;

// ---------------------------------------------------------------- notices

export const NOTICE_AUDIENCES = ['ALL', 'CLASS', 'STAFF'] as const;

export const noticeSchema = z.object({
  title: z.string().trim().min(1).max(200),
  heading: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().trim().max(300).optional()),
  body: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().trim().max(10000).optional()),
  serial: z.coerce.number().int().min(0).max(9999).default(0),
  publishDate: isoDate,
  audience: z.enum(NOTICE_AUDIENCES).default('ALL'),
  classIds: z.array(z.string().uuid()).max(30).default([]),
  isPublished: z.boolean().default(true),
});
export type NoticeInput = z.input<typeof noticeSchema>;

// ---------------------------------------------------------------- routines

export const WEEK_DAYS = ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI'] as const;
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 08:30');

export const routinePeriodSchema = z
  .object({
    shiftId: z.preprocess((v) => (v === '' ? null : v), z.string().uuid().nullable().optional()),
    name: z.string().trim().min(1).max(50),
    serial: z.coerce.number().int().min(0).max(99).default(0),
    startTime: hhmm,
    endTime: hhmm,
    isBreak: z.boolean().default(false),
  })
  .refine((v) => v.startTime < v.endTime, { path: ['endTime'], message: 'End time must be after start time' });

export const routineSaveSchema = z.object({
  academicYearId: z.string().uuid(),
  sectionId: z.string().uuid(),
  slots: z
    .array(
      z.object({
        day: z.enum(WEEK_DAYS),
        periodId: z.string().uuid(),
        subjectId: z.string().uuid().nullable().optional(),
        teacherId: z.string().uuid().nullable().optional(),
        room: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(30).nullable().optional()),
      }),
    )
    .max(7 * 20),
});
export type RoutineSaveInput = z.input<typeof routineSaveSchema>;


