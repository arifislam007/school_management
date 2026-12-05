import { z } from 'zod';
import { bdMobile } from './schemas';

/** Empty string / null from forms becomes undefined. */
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (v === '' || v === null ? undefined : v),
    z.string().trim().max(max).optional(),
  );
/** Empty string becomes null so an optional relation can be cleared. */
const nullableId = z.preprocess(
  (v) => (v === '' || v === undefined ? null : v),
  z.string().uuid().nullable(),
);
const optionalMobile = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  bdMobile.optional(),
);
const optionalDate = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z.coerce.date().optional(),
);
const serial = z.coerce.number().int().min(0).max(9999).default(0);

export const GENDERS = ['MALE', 'FEMALE', 'OTHER'] as const;
export const RELIGIONS = ['ISLAM', 'HINDUISM', 'BUDDHISM', 'CHRISTIANITY', 'OTHER'] as const;
export const SUBJECT_TYPES = ['COMPULSORY', 'ELECTIVE', 'OPTIONAL'] as const;
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

// ---------------------------------------------------------------- setup

export const academicYearSchema = z.object({
  name: z.string().trim().min(1).max(20),
  serial,
  startDate: optionalDate,
  endDate: optionalDate,
  isActive: z.boolean().default(true),
  isCurrent: z.boolean().default(false),
});

export const classSchema = z.object({
  name: z.string().trim().min(1).max(50),
  nameBn: optionalText(50),
  numericValue: z.coerce.number().int().min(0).max(20),
  serial,
  hasGroups: z.boolean().default(false),
});

export const shiftSchema = z.object({
  name: z.string().trim().min(1).max(50),
  nameBn: optionalText(50),
  serial,
});

export const sectionSchema = z.object({
  classId: z.string().uuid(),
  shiftId: z.string().uuid(),
  name: z.string().trim().min(1).max(30),
  capacity: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().int().min(1).max(500).optional()),
  serial,
});

export const groupSchema = z.object({
  name: z.string().trim().min(1).max(50),
  nameBn: optionalText(50),
  serial,
});

/** Students in a fee-exempt category (e.g. Full Free, Sponsored) pay no fees. */
export const categorySchema = groupSchema.extend({ feeExempt: z.boolean().default(false) });

export const subjectSchema = z.object({
  classId: z.string().uuid(),
  groupId: nullableId,
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1).max(100),
  nameBn: optionalText(100),
  type: z.enum(SUBJECT_TYPES).default('COMPULSORY'),
  canBeFourth: z.boolean().default(false),
  serial,
});

export const teacherAssignmentSchema = z
  .object({
    academicYearId: z.string().uuid(),
    teacherId: z.string().uuid(),
    sectionId: z.string().uuid(),
    subjectId: nullableId,
    isClassTeacher: z.boolean().default(false),
  })
  .refine((v) => v.isClassTeacher || v.subjectId, {
    path: ['subjectId'],
    message: 'Choose a subject, or mark as class teacher',
  });

export const SETUP_ENTITIES = [
  'academic-years',
  'classes',
  'shifts',
  'sections',
  'groups',
  'categories',
  'subjects',
  'teacher-assignments',
] as const;
export type SetupEntity = (typeof SETUP_ENTITIES)[number];

export const setupSchemas: Record<SetupEntity, z.ZodTypeAny> = {
  'academic-years': academicYearSchema,
  classes: classSchema,
  shifts: shiftSchema,
  sections: sectionSchema,
  groups: groupSchema,
  categories: categorySchema,
  subjects: subjectSchema,
  'teacher-assignments': teacherAssignmentSchema,
};

// ---------------------------------------------------------------- students

export const addressSchema = z
  .object({
    village: optionalText(150),
    postOffice: optionalText(100),
    upazila: optionalText(100),
    district: optionalText(100),
  })
  .partial();
export type Address = z.infer<typeof addressSchema>;

/** One row of the multi-row registration form (also one Excel row). */
export const studentRowSchema = z.object({
  studentCode: optionalText(30),
  name: z.string().trim().min(1, 'Name is required').max(150),
  nameBn: optionalText(150),
  mobile: optionalMobile,
  roll: z.coerce.number({ invalid_type_error: 'Roll must be a number' }).int().min(1, 'Roll must be 1 or more').max(9999),
  registrationNo: optionalText(30),
  fatherName: optionalText(150),
  motherName: optionalText(150),
  religion: z.enum(RELIGIONS, { errorMap: () => ({ message: 'Choose a religion' }) }),
  gender: z.enum(GENDERS, { errorMap: () => ({ message: 'Choose a gender' }) }),
  /** This student's own category (e.g. Full Free, Sponsored); empty = the batch category. */
  categoryId: nullableId.optional(),
});
export type StudentRowInput = z.input<typeof studentRowSchema>;

export const placementSchema = z.object({
  academicYearId: z.string().uuid(),
  sectionId: z.string().uuid(),
  groupId: nullableId.optional(),
  categoryId: nullableId.optional(),
});
export type PlacementInput = z.infer<typeof placementSchema>;

export const ID_MODES = ['AUTO', 'CUSTOM'] as const;

export const registerStudentsSchema = placementSchema.extend({
  idMode: z.enum(ID_MODES).default('AUTO'),
  rows: z.array(studentRowSchema).min(1, 'Add at least one student').max(300),
});
export type RegisterStudentsInput = z.input<typeof registerStudentsSchema>;

/** Puts students in a category for one year, e.g. Full Free or Sponsored (they then pay no fees). */
export const setCategorySchema = z.object({
  academicYearId: z.string().uuid(),
  studentIds: z.array(z.string().uuid()).min(1, 'Choose at least one student').max(500),
  categoryId: nullableId,
});
export type SetCategoryInput = z.input<typeof setCategorySchema>;

export const updateStudentSchema = z.object({
  studentCode: z.string().trim().min(1).max(30).optional(),
  name: z.string().trim().min(1).max(150).optional(),
  nameBn: optionalText(150),
  gender: z.enum(GENDERS).optional(),
  religion: z.enum(RELIGIONS).optional(),
  dateOfBirth: optionalDate,
  bloodGroup: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.enum(BLOOD_GROUPS).optional()),
  birthRegNo: optionalText(30),
  mobile: optionalMobile,
  email: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().trim().email().optional()),
  fatherName: optionalText(150),
  motherName: optionalText(150),
  guardianName: optionalText(150),
  guardianRelation: optionalText(50),
  guardianMobile: optionalMobile,
  presentAddress: addressSchema.optional(),
  permanentAddress: addressSchema.optional(),
});
export type UpdateStudentInput = z.input<typeof updateStudentSchema>;

export const updateEnrollmentSchema = placementSchema.extend({
  roll: z.coerce.number().int().min(1).max(9999),
  registrationNo: optionalText(30),
});
export type UpdateEnrollmentInput = z.input<typeof updateEnrollmentSchema>;

export const studentStatusSchema = z.object({ isActive: z.boolean() });

// ---------------------------------------------------------------- promotion

export const ROLL_MODES = ['KEEP', 'SEQUENTIAL', 'CUSTOM', 'MERIT'] as const;

export const promoteSchema = z
  .object({
    fromYearId: z.string().uuid(),
    toYearId: z.string().uuid(),
    toSectionId: z.string().uuid(),
    toGroupId: nullableId.optional(),
    /** KEEP: same roll; SEQUENTIAL: 1..n in the order given; CUSTOM: roll per student; MERIT: 1..n by exam result. */
    rollMode: z.enum(ROLL_MODES).default('KEEP'),
    meritExamId: z.string().uuid().optional(),
    students: z
      .array(z.object({ studentId: z.string().uuid(), roll: z.coerce.number().int().min(1).max(9999).optional() }))
      .min(1, 'Select at least one student')
      .max(500),
  })
  .refine((v) => v.fromYearId !== v.toYearId, { path: ['toYearId'], message: 'Choose a different year to promote into' })
  .refine((v) => v.rollMode !== 'MERIT' || v.meritExamId, { path: ['meritExamId'], message: 'Choose the exam to rank by' })
  .refine((v) => v.rollMode !== 'CUSTOM' || v.students.every((s) => s.roll), {
    path: ['students'],
    message: 'Every student needs a new roll',
  });
export type PromoteInput = z.input<typeof promoteSchema>;

// ---------------------------------------------------------------- student ID cards

/** Card designs: classic and minimal are landscape, modern and elegant are portrait. */
export const ID_CARD_TEMPLATES = ['classic', 'modern', 'minimal', 'elegant'] as const;
export type IdCardTemplate = (typeof ID_CARD_TEMPLATES)[number];
export const ID_CARD_COLORS = ['teal', 'blue', 'green', 'maroon', 'purple', 'orange'] as const;
export type IdCardColor = (typeof ID_CARD_COLORS)[number];
/** Most cards in one PDF: photos are embedded, so very large files get slow to make and print. */
export const ID_CARD_MAX = 400;

const flag = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());

/** How the cards look. Also accepted as query parameters (strings) for a single student's card. */
export const idCardOptionsSchema = z.object({
  template: z.enum(ID_CARD_TEMPLATES).default('classic'),
  color: z.enum(ID_CARD_COLORS).default('teal'),
  lang: z.enum(['en', 'bn']).default('en'),
  backSide: flag.default(true),
  /** Printed "valid until" date (YYYY-MM-DD). Default: the end of the academic year. */
  validUntil: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional()),
});
export type IdCardOptions = z.output<typeof idCardOptionsSchema>;

/** Cards for chosen students, or for every student matching the list filters. */
export const idCardExportSchema = idCardOptionsSchema.extend({
  studentIds: z.array(z.string().uuid()).max(ID_CARD_MAX).optional(),
  filters: z
    .object({
      academicYearId: z.string().uuid().optional(),
      classId: z.string().uuid().optional(),
      shiftId: z.string().uuid().optional(),
      sectionId: z.string().uuid().optional(),
      groupId: z.string().uuid().optional(),
      categoryId: z.string().uuid().optional(),
      gender: z.enum(GENDERS).optional(),
      search: z.string().max(100).optional(),
      isActive: flag.optional(),
    })
    .optional(),
});
export type IdCardExportInput = z.input<typeof idCardExportSchema>;
