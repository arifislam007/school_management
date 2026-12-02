import { GENDERS, RELIGIONS, SUBJECT_TYPES, bdMobile } from '@school/shared';
import { z } from 'zod';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface MigrationColumn {
  key: string;
  label: string;
  required?: boolean;
  hint?: string;
  aliases?: string[];
}

/** legacy_id → our id, per referenced entity. */
export type Lookups = Record<'academicYear' | 'classLevel' | 'shift' | 'section' | 'studyGroup' | 'studentCategory', Map<string, string>>;

export interface EntityDef {
  key: string;
  label: string;
  /** Position in the enforced import order. */
  order: number;
  /** Entities that must be imported (committed) first. */
  requires: string[];
  model: string;
  columns: MigrationColumn[];
  schema: z.ZodTypeAny;
  /** Turns a parsed row into model data, resolving legacy references. Throws an Error with a message for bad references. */
  toData: (row: any, lookups: Lookups) => Record<string, any>;
}

// ---------------------------------------------------------------- value parsing

const text = (max: number) => z.preprocess((v) => (v === '' || v == null ? undefined : String(v).trim()), z.string().max(max).optional());
const reqText = (max: number) => z.preprocess((v) => (v == null ? '' : String(v).trim()), z.string().min(1, 'Required').max(max));
const int = (opts: { required?: boolean; min?: number; max?: number } = {}) => {
  const base = z.coerce.number({ invalid_type_error: 'Must be a number' }).int('Must be a whole number').min(opts.min ?? 0).max(opts.max ?? 99999);
  return z.preprocess((v) => (v === '' || v == null ? undefined : v), opts.required ? base : base.optional());
};
const bool = (fallback: boolean) =>
  z.preprocess((v) => {
    if (v === '' || v == null) return fallback;
    const s = String(v).trim().toLowerCase();
    if (['1', 'true', 'yes', 'y', 'active', 'enabled', 'হ্যাঁ'].includes(s)) return true;
    if (['0', 'false', 'no', 'n', 'inactive', 'disabled', 'না'].includes(s)) return false;
    return s;
  }, z.boolean({ invalid_type_error: 'Use yes or no' }));

/** Accepts 2024-01-31, 31/01/2024, 31-01-2024 and Excel dates. */
export function parseDate(v: unknown): Date | undefined | 'invalid' {
  if (v === '' || v == null) return undefined;
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return safeDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return safeDate(+m[3], +m[2], +m[1]);
  return 'invalid';
}
function safeDate(y: number, mo: number, d: number): Date | 'invalid' {
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? date : 'invalid';
}
const date = () =>
  z.preprocess((v) => parseDate(v), z.union([z.date(), z.undefined()], { errorMap: () => ({ message: 'Use a date like 2024-01-31 or 31/01/2024' }) }));

const enumWord = <T extends readonly [string, ...string[]]>(values: T, words: Record<string, string>, required: boolean) => {
  const e = z.enum(values, { errorMap: () => ({ message: `Use one of: ${values.join(', ')}` }) });
  return z.preprocess((v) => {
    if (v === '' || v == null) return undefined;
    const s = String(v).trim();
    return words[s.toLowerCase()] ?? s.toUpperCase();
  }, required ? e : e.optional());
};

const GENDER_WORDS: Record<string, string> = { m: 'MALE', male: 'MALE', boy: 'MALE', 'ছাত্র': 'MALE', 'ছেলে': 'MALE', f: 'FEMALE', female: 'FEMALE', girl: 'FEMALE', 'ছাত্রী': 'FEMALE', 'মেয়ে': 'FEMALE' };
const RELIGION_WORDS: Record<string, string> = { muslim: 'ISLAM', 'ইসলাম': 'ISLAM', hindu: 'HINDUISM', 'হিন্দু': 'HINDUISM', buddhist: 'BUDDHISM', 'বৌদ্ধ': 'BUDDHISM', christian: 'CHRISTIANITY', 'খ্রিস্টান': 'CHRISTIANITY' };

const mobile = z.preprocess((v) => {
  if (v === '' || v == null) return undefined;
  let s = String(v).replace(/[\s-]/g, '');
  if (/^1[3-9]\d{8}$/.test(s)) s = `0${s}`;
  return s;
}, bdMobile.optional());

/** Resolves a legacy reference or throws a clear message. */
function ref(map: Map<string, string>, legacyId: string | undefined, what: string, required: boolean): string | null {
  if (!legacyId) {
    if (required) throw new Error(`${what} legacy id is required`);
    return null;
  }
  const id = map.get(legacyId);
  if (!id) throw new Error(`${what} with legacy id "${legacyId}" was not found. Import ${what.toLowerCase()}s first.`);
  return id;
}

const LEGACY: MigrationColumn = { key: 'legacy_id', label: 'Legacy ID', required: true, hint: 'The ID in the old system; used to update on re-import' };
const NAME_COLS: MigrationColumn[] = [
  LEGACY,
  { key: 'name', label: 'Name', required: true },
  { key: 'name_bn', label: 'Name (Bangla)', aliases: ['bangla name'] },
  { key: 'serial', label: 'Serial', aliases: ['order', 'sl'] },
];
const nameSchema = z.object({ legacy_id: reqText(64), name: reqText(100), name_bn: text(100), serial: int() });
const nameData = (r: any) => ({ name: r.name, nameBn: r.name_bn ?? null, serial: r.serial ?? 0 });

// ---------------------------------------------------------------- entities

export const MIGRATION_ENTITIES: EntityDef[] = [
  {
    key: 'academic_years',
    label: 'Academic years',
    order: 1,
    requires: [],
    model: 'academicYear',
    columns: [
      LEGACY,
      { key: 'name', label: 'Name', required: true, hint: 'e.g. 2025', aliases: ['year', 'session'] },
      { key: 'serial', label: 'Serial' },
      { key: 'start_date', label: 'Start date' },
      { key: 'end_date', label: 'End date' },
      { key: 'is_active', label: 'Active', hint: 'yes / no', aliases: ['status', 'enabled'] },
    ],
    schema: z.object({ legacy_id: reqText(64), name: reqText(20), serial: int(), start_date: date(), end_date: date(), is_active: bool(true) }),
    toData: (r) => ({
      name: r.name,
      serial: r.serial ?? (Number(String(r.name).replace(/\D/g, '').slice(0, 4)) || 0),
      startDate: r.start_date ?? null,
      endDate: r.end_date ?? null,
      isActive: r.is_active,
    }),
  },
  {
    key: 'classes',
    label: 'Classes',
    order: 2,
    requires: [],
    model: 'classLevel',
    columns: [
      ...NAME_COLS,
      { key: 'numeric_value', label: 'Class number', required: true, hint: '1 to 12', aliases: ['class no', 'level'] },
      { key: 'has_groups', label: 'Uses groups', hint: 'yes for classes 9-10' },
    ],
    schema: nameSchema.extend({ numeric_value: int({ required: true, max: 20 }), has_groups: bool(false) }),
    toData: (r) => ({ ...nameData(r), numericValue: r.numeric_value, hasGroups: r.has_groups }),
  },
  { key: 'shifts', label: 'Shifts', order: 3, requires: [], model: 'shift', columns: NAME_COLS, schema: nameSchema, toData: nameData },
  { key: 'groups', label: 'Groups', order: 4, requires: [], model: 'studyGroup', columns: NAME_COLS, schema: nameSchema, toData: nameData },
  { key: 'categories', label: 'Student categories', order: 5, requires: [], model: 'studentCategory', columns: NAME_COLS, schema: nameSchema, toData: nameData },
  {
    key: 'sections',
    label: 'Sections',
    order: 6,
    requires: ['classes', 'shifts'],
    model: 'section',
    columns: [
      LEGACY,
      { key: 'class_legacy_id', label: 'Class legacy ID', required: true, aliases: ['class id'] },
      { key: 'shift_legacy_id', label: 'Shift legacy ID', required: true, aliases: ['shift id'] },
      { key: 'name', label: 'Section name', required: true, aliases: ['section'] },
      { key: 'capacity', label: 'Capacity' },
      { key: 'serial', label: 'Serial' },
    ],
    schema: z.object({ legacy_id: reqText(64), class_legacy_id: reqText(64), shift_legacy_id: reqText(64), name: reqText(30), capacity: int({ max: 500 }), serial: int() }),
    toData: (r, l) => ({
      classId: ref(l.classLevel, r.class_legacy_id, 'Class', true),
      shiftId: ref(l.shift, r.shift_legacy_id, 'Shift', true),
      name: r.name,
      capacity: r.capacity ?? null,
      serial: r.serial ?? 0,
    }),
  },
  {
    key: 'subjects',
    label: 'Subjects',
    order: 7,
    requires: ['classes'],
    model: 'subject',
    columns: [
      LEGACY,
      { key: 'class_legacy_id', label: 'Class legacy ID', required: true },
      { key: 'group_legacy_id', label: 'Group legacy ID', hint: 'empty = all groups' },
      { key: 'code', label: 'Subject code', required: true },
      { key: 'name', label: 'Subject name', required: true },
      { key: 'name_bn', label: 'Name (Bangla)' },
      { key: 'type', label: 'Type', hint: 'COMPULSORY / ELECTIVE / OPTIONAL' },
      { key: 'can_be_fourth', label: 'Can be 4th subject', hint: 'yes / no' },
      { key: 'serial', label: 'Serial' },
    ],
    schema: z.object({
      legacy_id: reqText(64),
      class_legacy_id: reqText(64),
      group_legacy_id: text(64),
      code: reqText(20),
      name: reqText(100),
      name_bn: text(100),
      type: z.preprocess((v) => (v === '' || v == null ? 'COMPULSORY' : String(v).trim().toUpperCase()), z.enum(SUBJECT_TYPES)),
      can_be_fourth: bool(false),
      serial: int(),
    }),
    toData: (r, l) => ({
      classId: ref(l.classLevel, r.class_legacy_id, 'Class', true),
      groupId: ref(l.studyGroup, r.group_legacy_id, 'Group', false),
      code: r.code,
      name: r.name,
      nameBn: r.name_bn ?? null,
      type: r.type,
      canBeFourth: r.type === 'OPTIONAL' ? true : r.can_be_fourth,
      serial: r.serial ?? 0,
    }),
  },
  {
    key: 'students',
    label: 'Students',
    order: 8,
    requires: ['academic_years', 'sections'],
    model: 'student',
    columns: [
      LEGACY,
      { key: 'student_id', label: 'Student ID', required: true, hint: 'The ID printed on cards', aliases: ['student code', 'id no'] },
      { key: 'name', label: 'Name', required: true, aliases: ['student name'] },
      { key: 'name_bn', label: 'Name (Bangla)' },
      { key: 'gender', label: 'Gender', required: true, aliases: ['sex'] },
      { key: 'religion', label: 'Religion', required: true },
      { key: 'date_of_birth', label: 'Date of birth', aliases: ['dob', 'birth date'] },
      { key: 'blood_group', label: 'Blood group' },
      { key: 'mobile', label: 'Mobile', aliases: ['phone'] },
      { key: 'father_name', label: 'Father name', aliases: ["father's name"] },
      { key: 'mother_name', label: 'Mother name', aliases: ["mother's name"] },
      { key: 'guardian_mobile', label: 'Guardian mobile', aliases: ['parent mobile'] },
      { key: 'academic_year_legacy_id', label: 'Academic year legacy ID', required: true, aliases: ['year id', 'session id'] },
      { key: 'section_legacy_id', label: 'Section legacy ID', required: true, aliases: ['section id'] },
      { key: 'group_legacy_id', label: 'Group legacy ID' },
      { key: 'category_legacy_id', label: 'Category legacy ID' },
      { key: 'roll', label: 'Roll', required: true, aliases: ['roll no', 'class roll'] },
      { key: 'registration_no', label: 'Registration no.', aliases: ['reg no'] },
      { key: 'is_active', label: 'Active', hint: 'yes / no' },
      { key: 'village', label: 'Village / road', aliases: ['address'] },
      { key: 'post_office', label: 'Post office' },
      { key: 'upazila', label: 'Upazila / thana', aliases: ['thana'] },
      { key: 'district', label: 'District' },
    ],
    schema: z.object({
      legacy_id: reqText(64),
      student_id: reqText(30),
      name: reqText(150),
      name_bn: text(150),
      gender: enumWord(GENDERS, GENDER_WORDS, true),
      religion: enumWord(RELIGIONS, RELIGION_WORDS, true),
      date_of_birth: date(),
      blood_group: text(5),
      mobile,
      father_name: text(150),
      mother_name: text(150),
      guardian_mobile: mobile,
      academic_year_legacy_id: reqText(64),
      section_legacy_id: reqText(64),
      group_legacy_id: text(64),
      category_legacy_id: text(64),
      roll: int({ required: true, min: 1, max: 9999 }),
      registration_no: text(30),
      is_active: bool(true),
      village: text(150),
      post_office: text(100),
      upazila: text(100),
      district: text(100),
    }),
    toData: (r, l) => ({
      student: {
        studentCode: r.student_id,
        name: r.name,
        nameBn: r.name_bn ?? null,
        gender: r.gender,
        religion: r.religion,
        dateOfBirth: r.date_of_birth ?? null,
        bloodGroup: r.blood_group ?? null,
        mobile: r.mobile ?? null,
        guardianMobile: r.guardian_mobile ?? r.mobile ?? null,
        fatherName: r.father_name ?? null,
        motherName: r.mother_name ?? null,
        isActive: r.is_active,
        presentAddress:
          r.village || r.post_office || r.upazila || r.district
            ? { village: r.village, postOffice: r.post_office, upazila: r.upazila, district: r.district }
            : undefined,
      },
      enrollment: {
        academicYearId: ref(l.academicYear, r.academic_year_legacy_id, 'Academic year', true),
        sectionId: ref(l.section, r.section_legacy_id, 'Section', true),
        groupId: ref(l.studyGroup, r.group_legacy_id, 'Group', false),
        categoryId: ref(l.studentCategory, r.category_legacy_id, 'Category', false),
        roll: r.roll,
        registrationNo: r.registration_no ?? null,
      },
    }),
  },
];

export const ENTITY_BY_KEY = new Map(MIGRATION_ENTITIES.map((e) => [e.key, e]));

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9ঀ-৿]/g, '');

/** Suggests file header → column key, by key, label or alias. */
export function suggestMapping(entity: EntityDef, headers: string[]): Record<string, string | null> {
  const mapping: Record<string, string | null> = {};
  for (const col of entity.columns) {
    const names = [col.key, col.label, ...(col.aliases ?? [])].map(norm);
    mapping[col.key] = headers.find((h) => names.includes(norm(h))) ?? null;
  }
  return mapping;
}
