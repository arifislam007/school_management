import { z } from 'zod';
import { addressSchema, GENDERS, RELIGIONS } from './academic';
import { isoDate } from './attendance';
import { bdMobile } from './schemas';

const optionalText = (max: number) => z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().trim().max(max).optional());
const optionalId = z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().uuid().optional());

export const circularSchema = z
  .object({
    academicYearId: z.string().uuid(),
    title: z.string().trim().min(1).max(150),
    classIds: z.array(z.string().uuid()).min(1, 'Choose at least one class').max(20),
    fee: z.coerce.number().min(0).max(100000),
    opensAt: isoDate,
    closesAt: isoDate,
    isOpen: z.boolean().default(true),
    instructions: optionalText(5000),
  })
  .refine((v) => v.opensAt <= v.closesAt, { path: ['closesAt'], message: 'Closing date is before opening date' });
export type CircularInput = z.input<typeof circularSchema>;

/** The public application form. `website` is a hidden honeypot field that people never fill in. */
export const applicationSchema = z
  .object({
    circularId: z.string().uuid(),
    classId: z.string().uuid(),
    groupId: optionalId,
    shiftId: optionalId,
    name: z.string().trim().min(2, 'Write the full name').max(150),
    nameBn: optionalText(150),
    gender: z.enum(GENDERS),
    religion: z.enum(RELIGIONS),
    dateOfBirth: isoDate,
    birthRegNo: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().regex(/^\d{10,20}$/, 'Birth registration number has 10–20 digits').optional()),
    mobile: bdMobile,
    email: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().email().optional()),
    fatherName: z.string().trim().min(2).max(150),
    motherName: z.string().trim().min(2).max(150),
    guardianName: optionalText(150),
    guardianMobile: z.preprocess((v) => (v === '' ? undefined : v), bdMobile.optional()),
    presentAddress: addressSchema.optional(),
    permanentAddress: addressSchema.optional(),
    previousSchool: optionalText(200),
    previousClass: optionalText(50),
    previousResult: optionalText(50),
    website: z.string().max(0, 'Leave this empty').optional(),
  })
  .refine((v) => v.dateOfBirth < new Date().toISOString().slice(0, 10), { path: ['dateOfBirth'], message: 'Date of birth must be in the past' });
export type ApplicationInput = z.input<typeof applicationSchema>;

export const applicationUpdateSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  nameBn: optionalText(150),
  gender: z.enum(GENDERS).optional(),
  religion: z.enum(RELIGIONS).optional(),
  dateOfBirth: isoDate.optional(),
  birthRegNo: optionalText(20),
  mobile: bdMobile.optional(),
  email: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().email().optional()),
  fatherName: z.string().trim().min(2).max(150).optional(),
  motherName: z.string().trim().min(2).max(150).optional(),
  guardianName: optionalText(150),
  guardianMobile: z.preprocess((v) => (v === '' ? undefined : v), bdMobile.optional()),
  presentAddress: addressSchema.optional(),
  permanentAddress: addressSchema.optional(),
  previousSchool: optionalText(200),
  previousClass: optionalText(50),
  previousResult: optionalText(50),
  groupId: optionalId,
  shiftId: optionalId,
});

export const statusLookupSchema = z.object({
  applicationNo: z.string().trim().min(4).max(30),
  mobile: bdMobile,
});

export const PAYMENT_PROVIDERS = ['MOCK', 'SSLCOMMERZ', 'BKASH', 'NAGAD'] as const;
export const payStartSchema = z.object({ provider: z.enum(PAYMENT_PROVIDERS) });

export const approveSchema = z.object({
  sectionId: z.string().uuid(),
  groupId: optionalId,
  roll: z.coerce.number().int().min(1).max(9999),
  studentCode: optionalText(30),
  note: optionalText(300),
});
export const rejectSchema = z.object({ note: z.string().trim().min(1, 'Give a reason').max(300) });
export const cashPaymentSchema = z.object({ note: optionalText(300) });

export const APPLICATION_STATUSES = ['SUBMITTED', 'PAID', 'APPROVED', 'REJECTED', 'CONVERTED'] as const;

export interface AdmissionPaidEvent {
  instituteId: string;
  applicationId: string;
}
