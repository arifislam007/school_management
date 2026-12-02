import { BadRequestException, ConflictException } from '@nestjs/common';
import { setupSchemas, type SetupEntity } from '@school/shared';
import type { ZodTypeAny } from 'zod';
import type { ScopedPrisma } from '../../../common/prisma/prisma.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = ScopedPrisma | any;
type Data = Record<string, any>;

export interface EntityConfig {
  /** Prisma model delegate name, e.g. `classLevel`. */
  model: string;
  label: string;
  schema: ZodTypeAny;
  orderBy: unknown;
  include?: unknown;
  /** Query-string filters this list accepts (exact match on the column). */
  filters?: string[];
  searchFields?: string[];
  /** Rename `name` on soft delete so the name can be reused. */
  renameOnDelete?: boolean;
  /** Validates references and business rules before create/update; may adjust data. */
  validate?: (db: Db, data: Data, id?: string) => Promise<void>;
  /** Runs inside the save transaction (e.g. keep a single current year). */
  afterSave?: (tx: Db, saved: Data) => Promise<void>;
  /** Returns a message if the record is still referenced and must not be deleted. */
  inUse?: (db: Db, id: string, row: Data) => Promise<string | null>;
}

export async function assertExists(db: Db, model: string, id: string | null | undefined, label: string) {
  if (!id) return null;
  const row = await db[model].findFirst({ where: { id } });
  if (!row) throw new BadRequestException(`${label} not found`);
  return row;
}

function usage(parts: [number, string][]): string | null {
  const used = parts.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`);
  return used.length ? `It is still used by ${used.join(', ')}. Remove or move those first.` : null;
}

const activeStudent = { student: { deletedAt: null } };

export const SETUP: Record<SetupEntity, EntityConfig> = {
  'academic-years': {
    model: 'academicYear',
    label: 'Academic year',
    schema: setupSchemas['academic-years'],
    orderBy: [{ serial: 'desc' }, { name: 'desc' }],
    searchFields: ['name'],
    renameOnDelete: true,
    validate: async (db, data, id) => {
      if (!id) return;
      const current = await db.academicYear.findFirst({ where: { id } });
      if (current?.isCurrent && data.isCurrent === false) {
        throw new BadRequestException('Mark another year as current instead of unsetting this one');
      }
      if ((current?.isCurrent || data.isCurrent) && data.isActive === false) {
        throw new BadRequestException('The current academic year cannot be disabled');
      }
    },
    afterSave: async (tx, saved) => {
      if (saved.isCurrent) {
        await tx.academicYear.updateMany({
          where: { id: { not: saved.id }, isCurrent: true },
          data: { isCurrent: false },
        });
      } else if ((await tx.academicYear.count({ where: { isCurrent: true } })) === 0) {
        // The first year created becomes current automatically.
        await tx.academicYear.update({ where: { id: saved.id }, data: { isCurrent: true, isActive: true } });
      }
    },
    inUse: async (db, id, row) => {
      if (row.isCurrent) return 'The current academic year cannot be deleted.';
      return usage([
        [await db.studentEnrollment.count({ where: { academicYearId: id, ...activeStudent } }), 'student enrollment(s)'],
        [await db.teacherAssignment.count({ where: { academicYearId: id } }), 'teacher assignment(s)'],
      ]);
    },
  },

  classes: {
    model: 'classLevel',
    label: 'Class',
    schema: setupSchemas.classes,
    orderBy: [{ numericValue: 'asc' }, { serial: 'asc' }],
    searchFields: ['name', 'nameBn'],
    renameOnDelete: true,
    inUse: async (db, id) =>
      usage([
        [await db.section.count({ where: { classId: id } }), 'section(s)'],
        [await db.subject.count({ where: { classId: id } }), 'subject(s)'],
        [await db.studentEnrollment.count({ where: { classId: id, ...activeStudent } }), 'student enrollment(s)'],
      ]),
  },

  shifts: {
    model: 'shift',
    label: 'Shift',
    schema: setupSchemas.shifts,
    orderBy: [{ serial: 'asc' }, { name: 'asc' }],
    searchFields: ['name', 'nameBn'],
    renameOnDelete: true,
    inUse: async (db, id) => usage([[await db.section.count({ where: { shiftId: id } }), 'section(s)']]),
  },

  sections: {
    model: 'section',
    label: 'Section',
    schema: setupSchemas.sections,
    orderBy: [{ class: { numericValue: 'asc' } }, { shift: { serial: 'asc' } }, { serial: 'asc' }, { name: 'asc' }],
    include: {
      class: { select: { id: true, name: true, numericValue: true } },
      shift: { select: { id: true, name: true } },
    },
    filters: ['classId', 'shiftId'],
    searchFields: ['name'],
    renameOnDelete: true,
    validate: async (db, data) => {
      await assertExists(db, 'classLevel', data.classId, 'Class');
      await assertExists(db, 'shift', data.shiftId, 'Shift');
    },
    inUse: async (db, id) =>
      usage([
        [await db.studentEnrollment.count({ where: { sectionId: id, ...activeStudent } }), 'student enrollment(s)'],
        [await db.teacherAssignment.count({ where: { sectionId: id } }), 'teacher assignment(s)'],
      ]),
  },

  groups: {
    model: 'studyGroup',
    label: 'Group',
    schema: setupSchemas.groups,
    orderBy: [{ serial: 'asc' }, { name: 'asc' }],
    searchFields: ['name', 'nameBn'],
    renameOnDelete: true,
    inUse: async (db, id) =>
      usage([
        [await db.subject.count({ where: { groupId: id } }), 'subject(s)'],
        [await db.studentEnrollment.count({ where: { groupId: id, ...activeStudent } }), 'student enrollment(s)'],
      ]),
  },

  categories: {
    model: 'studentCategory',
    label: 'Student category',
    schema: setupSchemas.categories,
    orderBy: [{ serial: 'asc' }, { name: 'asc' }],
    searchFields: ['name', 'nameBn'],
    renameOnDelete: true,
    inUse: async (db, id) =>
      usage([[await db.studentEnrollment.count({ where: { categoryId: id, ...activeStudent } }), 'student enrollment(s)']]),
  },

  subjects: {
    model: 'subject',
    label: 'Subject',
    schema: setupSchemas.subjects,
    orderBy: [{ class: { numericValue: 'asc' } }, { serial: 'asc' }, { code: 'asc' }],
    include: {
      class: { select: { id: true, name: true } },
      group: { select: { id: true, name: true } },
    },
    filters: ['classId', 'groupId'],
    searchFields: ['name', 'nameBn', 'code'],
    validate: async (db, data, id) => {
      await assertExists(db, 'classLevel', data.classId, 'Class');
      await assertExists(db, 'studyGroup', data.groupId, 'Group');
      const dup = await db.subject.findFirst({
        where: {
          classId: data.classId,
          groupId: data.groupId ?? null,
          code: { equals: data.code, mode: 'insensitive' },
          ...(id ? { id: { not: id } } : {}),
        },
      });
      if (dup) throw new ConflictException(`Subject code ${data.code} already exists for this class/group`);
      if (data.type === 'OPTIONAL') data.canBeFourth = true;
    },
    inUse: async (db, id) =>
      usage([[await db.teacherAssignment.count({ where: { subjectId: id } }), 'teacher assignment(s)']]),
  },

  'teacher-assignments': {
    model: 'teacherAssignment',
    label: 'Teacher assignment',
    schema: setupSchemas['teacher-assignments'],
    orderBy: [{ section: { class: { numericValue: 'asc' } } }, { section: { name: 'asc' } }, { isClassTeacher: 'desc' }],
    include: {
      academicYear: { select: { id: true, name: true } },
      teacher: { select: { id: true, fullName: true, username: true } },
      section: {
        select: {
          id: true,
          name: true,
          class: { select: { id: true, name: true } },
          shift: { select: { id: true, name: true } },
        },
      },
      subject: { select: { id: true, name: true, code: true } },
    },
    filters: ['academicYearId', 'sectionId', 'teacherId', 'subjectId'],
    validate: async (db, data, id) => {
      await assertExists(db, 'academicYear', data.academicYearId, 'Academic year');
      const teacher = await db.user.findFirst({ where: { id: data.teacherId, isActive: true } });
      if (!teacher) throw new BadRequestException('Teacher not found or disabled');
      const section = await assertExists(db, 'section', data.sectionId, 'Section');
      if (data.isClassTeacher) data.subjectId = null;

      const notSelf = id ? { id: { not: id } } : {};
      if (data.isClassTeacher) {
        const other = await db.teacherAssignment.findFirst({
          where: { academicYearId: data.academicYearId, sectionId: data.sectionId, isClassTeacher: true, ...notSelf },
          include: { teacher: { select: { fullName: true } } },
        });
        if (other) throw new ConflictException(`${other.teacher.fullName} is already the class teacher of this section`);
      } else {
        const subject = await assertExists(db, 'subject', data.subjectId, 'Subject');
        if (subject.classId !== section.classId) {
          throw new BadRequestException('This subject does not belong to the section class');
        }
        const other = await db.teacherAssignment.findFirst({
          where: { academicYearId: data.academicYearId, sectionId: data.sectionId, subjectId: data.subjectId, ...notSelf },
          include: { teacher: { select: { fullName: true } } },
        });
        if (other) throw new ConflictException(`${other.teacher.fullName} already teaches this subject in this section`);
      }
    },
  },
};
