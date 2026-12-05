import { z } from 'zod';

export const ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'LEAVE'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 08:30');
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-01-31')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  }, 'This date does not exist');
const optionalText = (max: number) => z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().trim().max(max).optional());

export const periodSchema = z.object({
  name: z.string().trim().min(1).max(50),
  serial: z.coerce.number().int().min(0).max(99).default(0),
  startTime: z.preprocess((v) => (v === '' ? undefined : v), hhmm.optional()),
  endTime: z.preprocess((v) => (v === '' ? undefined : v), hhmm.optional()),
});

export const timeConfigSchema = z
  .object({ shiftId: z.string().uuid(), inTime: hhmm, lateAfter: hhmm, outTime: hhmm })
  .refine((v) => v.inTime <= v.lateAfter && v.lateAfter < v.outTime, {
    path: ['lateAfter'],
    message: 'Times must be in order: in ≤ late after < out',
  });

export const holidaySchema = z
  .object({ title: z.string().trim().min(1).max(120), fromDate: isoDate, toDate: isoDate })
  .refine((v) => v.fromDate <= v.toDate, { path: ['toDate'], message: 'End date is before start date' });

export const deviceSchema = z.object({
  name: z.string().trim().min(1).max(80),
  deviceCode: z.string().trim().min(1).max(40).regex(/^[\w.-]+$/, 'Letters, numbers, . _ - only'),
  isActive: z.boolean().default(true),
});

export const deviceMappingSchema = z.object({
  deviceUserId: z.string().trim().min(1).max(40),
  studentId: z.string().uuid(),
});

export const leaveSchema = z
  .object({ studentId: z.string().uuid(), fromDate: isoDate, toDate: isoDate, reason: optionalText(300) })
  .refine((v) => v.fromDate <= v.toDate, { path: ['toDate'], message: 'End date is before start date' });

export const saveSheetSchema = z.object({
  sectionId: z.string().uuid(),
  date: isoDate,
  periodId: z.preprocess((v) => (v === '' ? null : v), z.string().uuid().nullable().optional()),
  records: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        status: z.enum(ATTENDANCE_STATUSES),
        note: optionalText(200),
      }),
    )
    .min(1)
    .max(300),
});
export type SaveSheetInput = z.input<typeof saveSheetSchema>;

/** Body accepted from biometric/RFID devices. Time is ISO-8601; without an offset it is Dhaka time. */
export const devicePunchSchema = z.object({
  punches: z
    .array(z.object({ userId: z.coerce.string().trim().min(1).max(40), time: z.string().min(10).max(40) }))
    .min(1)
    .max(1000),
});

// ---------------------------------------------------------------- in-process events

/** Event names shared by producers and consumers (e.g. SMS listens to attendance.absent). */
export const EVENTS = {
  attendanceAbsent: 'attendance.absent',
  studentRegistered: 'student.registered',
  /** Class, group or category changed for some students in a year (fees are recalculated). */
  studentPlacementChanged: 'student.placement.changed',
  resultPublished: 'result.published',
  admissionSubmitted: 'admission.submitted',
  admissionPaid: 'admission.paid',
} as const;

export interface AttendanceAbsentEvent {
  instituteId: string;
  date: string;
  sectionId: string;
  students: { studentId: string; status: 'ABSENT' | 'LATE' }[];
}

export interface StudentPlacementChangedEvent {
  instituteId: string;
  academicYearId: string;
  studentIds: string[];
}

export interface StudentRegisteredEvent {
  instituteId: string;
  studentIds: string[];
}
