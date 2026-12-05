import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EVENTS, type setCategorySchema, type StudentPlacementChangedEvent, type StudentRegisteredEvent } from '@school/shared';
import { Prisma } from '@prisma/client';
import type {
  Paginated,
  PlacementInput,
  UpdateEnrollmentInput,
  UpdateStudentInput,
  registerStudentsSchema,
  updateEnrollmentSchema,
  updateStudentSchema,
} from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../../common/audit/audit.service';
import { RequestContext } from '../../../common/context/request-context';
import { paginated } from '../../../common/pagination';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { sniffImage } from '../../../common/storage/image-type';
import { StorageService } from '../../../common/storage/storage.service';
import { buildAutoCode, checkStudentRows, flattenRowErrors, type RowErrors, type RowKeys } from './student-rows';

export const PHOTO_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const PHOTO_MAX_BYTES = 1024 * 1024;

export interface StudentListQuery {
  page: number;
  pageSize: number;
  search?: string;
  academicYearId?: string;
  classId?: string;
  shiftId?: string;
  sectionId?: string;
  groupId?: string;
  categoryId?: string;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  religion?: string;
  isActive?: boolean;
}

export interface ResolvedPlacement {
  academicYearId: string;
  academicYearName: string;
  classId: string;
  classNumber: number;
  shiftId: string;
  sectionId: string;
  groupId: string | null;
  categoryId: string | null;
}

const enrollmentInclude = {
  academicYear: { select: { id: true, name: true, isCurrent: true } },
  class: { select: { id: true, name: true, numericValue: true } },
  shift: { select: { id: true, name: true } },
  section: { select: { id: true, name: true } },
  group: { select: { id: true, name: true } },
  category: { select: { id: true, name: true, feeExempt: true } },
} satisfies Prisma.StudentEnrollmentInclude;

/** Student list order: class, shift, section, roll. */
export const LIST_ORDER: Prisma.StudentEnrollmentOrderByWithRelationInput[] = [
  { class: { numericValue: 'asc' } },
  { shift: { serial: 'asc' } },
  { section: { name: 'asc' } },
  { roll: 'asc' },
];

/** Students in the given enrollment list must also be non-deleted (nested filters are not auto-scoped). */
const liveStudent = { deletedAt: null } as const;

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly events: EventEmitter2,
  ) {}

  // ------------------------------------------------------------------ placement

  async currentYear() {
    const db = this.prisma.db;
    const year =
      (await db.academicYear.findFirst({ where: { isCurrent: true } })) ??
      (await db.academicYear.findFirst({ where: { isActive: true }, orderBy: [{ serial: 'desc' }, { name: 'desc' }] }));
    if (!year) throw new BadRequestException('Create an academic year in Academic Setup first');
    return year;
  }

  /** Checks the chosen year/section/group/category exist and fit together. */
  async resolvePlacement(input: PlacementInput): Promise<ResolvedPlacement> {
    const db = this.prisma.db;
    const [year, section] = await Promise.all([
      db.academicYear.findFirst({ where: { id: input.academicYearId } }),
      db.section.findFirst({ where: { id: input.sectionId }, include: { class: true } }),
    ]);
    if (!year) throw new BadRequestException('Academic year not found');
    if (!year.isActive) throw new BadRequestException(`Academic year ${year.name} is disabled`);
    if (!section) throw new BadRequestException('Section not found');

    const groupId = input.groupId ?? null;
    if (section.class.hasGroups && !groupId) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Validation failed',
        errors: { groupId: [`${section.class.name} needs a group`] },
      });
    }
    if (groupId && !(await db.studyGroup.findFirst({ where: { id: groupId } }))) {
      throw new BadRequestException('Group not found');
    }
    const categoryId = input.categoryId ?? null;
    if (categoryId && !(await db.studentCategory.findFirst({ where: { id: categoryId } }))) {
      throw new BadRequestException('Student category not found');
    }
    return {
      academicYearId: year.id,
      academicYearName: year.name,
      classId: section.classId,
      classNumber: section.class.numericValue,
      shiftId: section.shiftId,
      sectionId: section.id,
      groupId,
      categoryId,
    };
  }

  // ------------------------------------------------------------------ registration

  /** Validates rows against each other and the database. Returns errors by row index. */
  async checkRows(placement: ResolvedPlacement, idMode: 'AUTO' | 'CUSTOM', rows: RowKeys[]): Promise<RowErrors> {
    const db = this.prisma.db;
    const regs = rows.map((r) => r.registrationNo).filter((v): v is string => Boolean(v));
    const codes = idMode === 'CUSTOM' ? rows.map((r) => r.studentCode).filter((v): v is string => Boolean(v)) : [];

    const [rollRows, regRows, codeRows] = await Promise.all([
      db.studentEnrollment.findMany({
        where: {
          academicYearId: placement.academicYearId,
          sectionId: placement.sectionId,
          roll: { in: rows.map((r) => r.roll).filter((n) => Number.isInteger(n)) },
          student: liveStudent,
        },
        select: { roll: true },
      }),
      regs.length
        ? db.studentEnrollment.findMany({
            where: { registrationNo: { in: regs, mode: 'insensitive' }, student: liveStudent },
            select: { registrationNo: true },
          })
        : [],
      codes.length
        ? db.student.findMany({ where: { studentCode: { in: codes, mode: 'insensitive' } }, select: { studentCode: true } })
        : [],
    ]);

    return checkStudentRows(rows, idMode, {
      takenRolls: new Set(rollRows.map((r) => r.roll)),
      takenRegistrationNos: new Set(regRows.map((r) => r.registrationNo!.toLowerCase())),
      takenCodes: new Set(codeRows.map((r) => r.studentCode.toLowerCase())),
    });
  }

  /** Registers a batch of students. All rows are saved, or none. */
  async register(input: z.output<typeof registerStudentsSchema>) {
    const placement = await this.resolvePlacement(input);
    const errors = await this.checkRows(placement, input.idMode, input.rows);
    if (Object.keys(errors).length) {
      throw new BadRequestException({
        statusCode: 400,
        message: Object.keys(errors).length === 1 ? "1 row needs fixing" : `${Object.keys(errors).length} rows need fixing`,
        errors: flattenRowErrors(errors),
      });
    }

    // A row may have its own category (e.g. Full Free); otherwise it takes the batch category.
    const rowCategories = [...new Set(input.rows.map((r) => r.categoryId).filter((v): v is string => Boolean(v)))];
    if (rowCategories.length) {
      const found = await this.prisma.db.studentCategory.findMany({ where: { id: { in: rowCategories } }, select: { id: true } });
      const known = new Set(found.map((c) => c.id));
      const bad = input.rows.flatMap((r, i) => (r.categoryId && !known.has(r.categoryId) ? [i] : []));
      if (bad.length) {
        throw new BadRequestException({ statusCode: 400, message: 'Unknown student category', errors: Object.fromEntries(bad.map((i) => [`rows.${i}.categoryId`, ['Unknown category']])) });
      }
    }

    const instituteId = RequestContext.requireInstituteId();
    const created = await this.prisma.db.$transaction(
      async (tx) => {
        const out: { id: string; studentCode: string; name: string; roll: number }[] = [];
        for (const row of input.rows) {
          const studentCode =
            input.idMode === 'CUSTOM' ? row.studentCode! : await this.nextAutoCode(tx, placement);
          const student = await tx.student.create({
            data: {
              instituteId,
              studentCode,
              name: row.name,
              nameBn: row.nameBn,
              mobile: row.mobile,
              guardianMobile: row.mobile,
              fatherName: row.fatherName,
              motherName: row.motherName,
              religion: row.religion,
              gender: row.gender,
              enrollments: {
                create: {
                  instituteId,
                  academicYearId: placement.academicYearId,
                  classId: placement.classId,
                  shiftId: placement.shiftId,
                  sectionId: placement.sectionId,
                  groupId: placement.groupId,
                  categoryId: row.categoryId ?? placement.categoryId,
                  roll: row.roll,
                  registrationNo: row.registrationNo,
                },
              },
            },
          });
          out.push({ id: student.id, studentCode, name: student.name, roll: row.roll });
        }
        return out;
      },
      { timeout: 60_000 },
    );

    await this.audit.log({
      module: 'students',
      entity: 'Student',
      action: 'CREATE',
      after: { registered: created.length, sectionId: placement.sectionId, students: created },
    });
    const event: StudentRegisteredEvent = { instituteId, studentIds: created.map((s) => s.id) };
    this.events.emit(EVENTS.studentRegistered, event);
    return { count: created.length, students: created };
  }

  /** Next unused auto ID. Skips values already taken by custom IDs. */
  private async nextAutoCode(tx: Prisma.TransactionClient | any, placement: ResolvedPlacement): Promise<string> {
    const prefix = buildAutoCode(placement.academicYearName, placement.classNumber, 0).slice(0, 4);
    for (let attempt = 0; attempt < 1000; attempt++) {
      const seq = await tx.idSequence.upsert({
        where: { instituteId_prefix: { instituteId: RequestContext.requireInstituteId(), prefix } },
        create: { instituteId: RequestContext.requireInstituteId(), prefix, lastValue: 1 },
        update: { lastValue: { increment: 1 } },
      });
      const code = buildAutoCode(placement.academicYearName, placement.classNumber, seq.lastValue);
      const taken = await tx.student.findFirst({ where: { studentCode: code, deletedAt: undefined } });
      if (!taken) return code;
    }
    throw new ConflictException('Could not generate a free student ID');
  }

  // ------------------------------------------------------------------ queries

  async list(q: StudentListQuery): Promise<Paginated<ReturnType<StudentsService['row']>>> {
    const where = await this.listWhere(q);
    const [rows, total] = await Promise.all([
      this.prisma.db.studentEnrollment.findMany({
        where,
        include: { student: true, ...enrollmentInclude },
        orderBy: LIST_ORDER,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.db.studentEnrollment.count({ where }),
    ]);
    return paginated(rows.map((r) => this.row(r)), total, q);
  }

  /** The enrollments the student list shows for these filters (the current year if none is given). */
  async listWhere(q: Omit<StudentListQuery, 'page' | 'pageSize'>): Promise<Prisma.StudentEnrollmentWhereInput> {
    const academicYearId = q.academicYearId ?? (await this.currentYear()).id;
    const search = q.search?.trim();
    const roll = search && /^\d+$/.test(search) ? Number(search) : undefined;

    const where: Prisma.StudentEnrollmentWhereInput = {
      academicYearId,
      classId: q.classId,
      shiftId: q.shiftId,
      sectionId: q.sectionId,
      groupId: q.groupId,
      categoryId: q.categoryId,
      student: {
        ...liveStudent,
        ...(q.gender ? { gender: q.gender } : {}),
        ...(q.religion ? { religion: q.religion as never } : {}),
        ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      },
      ...(search
        ? {
            OR: [
              { student: { name: { contains: search, mode: 'insensitive' } } },
              { student: { nameBn: { contains: search } } },
              { student: { studentCode: { contains: search, mode: 'insensitive' } } },
              { student: { mobile: { contains: search } } },
              { student: { guardianMobile: { contains: search } } },
              { registrationNo: { contains: search, mode: 'insensitive' } },
              ...(roll !== undefined ? [{ roll }] : []),
            ],
          }
        : {}),
    };
    return where;
  }

  private row(e: Prisma.StudentEnrollmentGetPayload<{ include: typeof enrollmentInclude & { student: true } }>) {
    const s = e.student;
    return {
      id: s.id,
      studentCode: s.studentCode,
      name: s.name,
      nameBn: s.nameBn,
      gender: s.gender,
      religion: s.religion,
      mobile: s.mobile,
      guardianMobile: s.guardianMobile,
      fatherName: s.fatherName,
      motherName: s.motherName,
      isActive: s.isActive,
      hasPhoto: Boolean(s.photoKey),
      enrollment: {
        id: e.id,
        roll: e.roll,
        registrationNo: e.registrationNo,
        academicYear: e.academicYear,
        class: e.class,
        shift: e.shift,
        section: e.section,
        group: e.group,
        category: e.category,
      },
    };
  }

  /** Quick search across all students by ID, name or mobile. */
  async search(term: string) {
    const q = term.trim();
    if (q.length < 2) return [];
    const students = await this.prisma.db.student.findMany({
      where: {
        OR: [
          { studentCode: { contains: q, mode: 'insensitive' } },
          { name: { contains: q, mode: 'insensitive' } },
          { nameBn: { contains: q } },
          { mobile: { contains: q } },
          { guardianMobile: { contains: q } },
        ],
      },
      take: 20,
      orderBy: { name: 'asc' },
      include: {
        enrollments: {
          where: { deletedAt: null },
          include: enrollmentInclude,
          orderBy: { academicYear: { serial: 'desc' } },
          take: 1,
        },
      },
    });
    return students.map(({ enrollments, photoKey, ...s }) => ({
      ...s,
      hasPhoto: Boolean(photoKey),
      enrollment: enrollments[0] ?? null,
    }));
  }

  async get(id: string) {
    const student = await this.prisma.db.student.findFirst({
      where: { id },
      include: {
        enrollments: {
          where: { deletedAt: null },
          include: enrollmentInclude,
          orderBy: [{ academicYear: { serial: 'desc' } }, { academicYear: { name: 'desc' } }],
        },
      },
    });
    if (!student) throw new NotFoundException('Student not found');
    const { photoKey, ...rest } = student;
    return { ...rest, hasPhoto: Boolean(photoKey) };
  }

  // ------------------------------------------------------------------ updates

  async update(id: string, input: z.output<typeof updateStudentSchema> | UpdateStudentInput) {
    const before = await this.get(id);
    const data = input as z.output<typeof updateStudentSchema>;
    if (data.studentCode && data.studentCode.toLowerCase() !== before.studentCode.toLowerCase()) {
      const taken = await this.prisma.db.student.findFirst({
        where: { studentCode: { equals: data.studentCode, mode: 'insensitive' }, id: { not: id } },
      });
      if (taken) {
        throw new ConflictException({ statusCode: 409, message: 'Student ID is already used', errors: { studentCode: ['Already used'] } });
      }
    }
    await this.prisma.db.student.update({
      where: { id },
      data: {
        ...data,
        presentAddress: data.presentAddress as Prisma.InputJsonValue | undefined,
        permanentAddress: data.permanentAddress as Prisma.InputJsonValue | undefined,
      },
    });
    const after = await this.get(id);
    await this.audit.log({ module: 'students', entity: 'Student', entityId: id, action: 'UPDATE', before, after });
    return after;
  }

  /** Changes (or creates) the student placement for a year: section, group, category, roll, reg. no. */
  async updateEnrollment(id: string, input: z.output<typeof updateEnrollmentSchema> | UpdateEnrollmentInput) {
    const data = input as z.output<typeof updateEnrollmentSchema>;
    const student = await this.get(id);
    const placement = await this.resolvePlacement(data);
    const existing = student.enrollments.find((e) => e.academicYearId === placement.academicYearId);

    const rollTaken = await this.prisma.db.studentEnrollment.findFirst({
      where: {
        academicYearId: placement.academicYearId,
        sectionId: placement.sectionId,
        roll: data.roll,
        student: liveStudent,
        ...(existing ? { id: { not: existing.id } } : {}),
      },
    });
    if (rollTaken) {
      throw new ConflictException({ statusCode: 409, message: 'Roll is already taken', errors: { roll: [`Roll ${data.roll} is already taken in this section`] } });
    }
    if (data.registrationNo) {
      const regTaken = await this.prisma.db.studentEnrollment.findFirst({
        where: {
          registrationNo: { equals: data.registrationNo, mode: 'insensitive' },
          student: liveStudent,
          studentId: { not: id },
        },
      });
      if (regTaken) {
        throw new ConflictException({ statusCode: 409, message: 'Registration no. is already used', errors: { registrationNo: ['Already used'] } });
      }
    }

    const fields = {
      classId: placement.classId,
      shiftId: placement.shiftId,
      sectionId: placement.sectionId,
      groupId: placement.groupId,
      categoryId: placement.categoryId,
      roll: data.roll,
      registrationNo: data.registrationNo ?? null,
    };
    if (existing) {
      await this.prisma.db.studentEnrollment.update({ where: { id: existing.id }, data: fields });
    } else {
      await this.prisma.db.studentEnrollment.create({
        data: { ...fields, studentId: id, academicYearId: placement.academicYearId, instituteId: RequestContext.requireInstituteId() },
      });
    }
    const after = await this.get(id);
    await this.audit.log({
      module: 'students',
      entity: 'StudentEnrollment',
      entityId: id,
      action: existing ? 'UPDATE' : 'CREATE',
      before: existing,
      after: after.enrollments.find((e) => e.academicYearId === placement.academicYearId),
    });
    this.placementChanged(placement.academicYearId, [id]);
    return after;
  }

  /** Puts students in a category for a year, e.g. Full Free or Sponsored. Returns how many changed. */
  async setCategory(input: z.output<typeof setCategorySchema>) {
    const db = this.prisma.db;
    const category = input.categoryId ? await db.studentCategory.findFirst({ where: { id: input.categoryId } }) : null;
    if (input.categoryId && !category) throw new BadRequestException({ statusCode: 400, message: 'Validation failed', errors: { categoryId: ['Unknown category'] } });
    const enrollments = await db.studentEnrollment.findMany({
      where: { academicYearId: input.academicYearId, studentId: { in: input.studentIds }, student: liveStudent },
      select: { id: true, studentId: true, categoryId: true },
    });
    const changing = enrollments.filter((e) => e.categoryId !== (input.categoryId ?? null));
    if (changing.length) {
      await db.studentEnrollment.updateMany({ where: { id: { in: changing.map((e) => e.id) } }, data: { categoryId: input.categoryId ?? null } });
      await this.audit.log({
        module: 'students',
        entity: 'StudentEnrollment',
        action: 'UPDATE',
        after: { academicYearId: input.academicYearId, category: category?.name ?? null, students: changing.map((e) => e.studentId) },
      });
      this.placementChanged(input.academicYearId, changing.map((e) => e.studentId));
    }
    return { updated: changing.length, notInYear: input.studentIds.length - enrollments.length };
  }

  /** Tells other modules (fees) that these students' class, group or category may have changed. */
  private placementChanged(academicYearId: string, studentIds: string[]) {
    const event: StudentPlacementChangedEvent = { instituteId: RequestContext.requireInstituteId(), academicYearId, studentIds };
    this.events.emit(EVENTS.studentPlacementChanged, event);
  }

  async setStatus(id: string, isActive: boolean) {
    const before = await this.get(id);
    await this.prisma.db.student.update({ where: { id }, data: { isActive } });
    await this.audit.log({
      module: 'students',
      entity: 'Student',
      entityId: id,
      action: 'UPDATE',
      before: { isActive: before.isActive },
      after: { isActive },
    });
    return { id, isActive };
  }

  /** Soft delete. Frees the student ID, rolls and registration numbers for reuse. */
  async remove(id: string) {
    const before = await this.get(id);
    const now = new Date();
    await this.prisma.db.$transaction([
      this.prisma.db.studentEnrollment.updateMany({ where: { studentId: id }, data: { deletedAt: now } }),
      this.prisma.db.student.update({
        where: { id },
        data: { deletedAt: now, isActive: false, studentCode: `${before.studentCode}__deleted__${now.getTime()}` },
      }),
    ]);
    await this.audit.log({ module: 'students', entity: 'Student', entityId: id, action: 'DELETE', before });
  }

  // ------------------------------------------------------------------ photo

  async setPhoto(id: string, file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Choose an image file');
    // Trust the file's content, not the name or type the browser reports.
    const ext = PHOTO_TYPES[file.mimetype] && sniffImage(file.buffer);
    if (!ext) throw new BadRequestException('Photo must be JPG, PNG or WEBP');
    if (file.size > PHOTO_MAX_BYTES) throw new BadRequestException('Photo must be 1 MB or smaller');
    const student = await this.prisma.db.student.findFirst({ where: { id } });
    if (!student) throw new NotFoundException('Student not found');

    const key = await this.storage.save(`students/${RequestContext.requireInstituteId()}`, file.buffer, ext);
    await this.prisma.db.student.update({ where: { id }, data: { photoKey: key } });
    await this.storage.remove(student.photoKey);
    await this.audit.log({
      module: 'students',
      entity: 'Student',
      entityId: id,
      action: 'UPDATE',
      before: { photoKey: student.photoKey },
      after: { photoKey: key },
    });
    return { hasPhoto: true };
  }

  async photoKey(id: string): Promise<string> {
    const student = await this.prisma.db.student.findFirst({ where: { id }, select: { photoKey: true } });
    if (!student?.photoKey) throw new NotFoundException('No photo');
    return student.photoKey;
  }

  // ------------------------------------------------------------------ dashboard

  async summary() {
    const db = this.prisma.db;
    const year = await db.academicYear.findFirst({ where: { isCurrent: true } });
    const base: Prisma.StudentEnrollmentWhereInput = year
      ? { academicYearId: year.id, student: { ...liveStudent, isActive: true } }
      : { id: '00000000-0000-0000-0000-000000000000' };

    const [total, male, female, classCount, sectionCount, byClass, classes] = await Promise.all([
      db.studentEnrollment.count({ where: base }),
      db.studentEnrollment.count({ where: { ...base, student: { ...liveStudent, isActive: true, gender: 'MALE' } } }),
      db.studentEnrollment.count({ where: { ...base, student: { ...liveStudent, isActive: true, gender: 'FEMALE' } } }),
      db.classLevel.count(),
      db.section.count(),
      db.studentEnrollment.groupBy({ by: ['classId'], where: base, _count: { _all: true } }),
      db.classLevel.findMany({ orderBy: { numericValue: 'asc' }, select: { id: true, name: true, nameBn: true } }),
    ]);
    const counts = new Map(byClass.map((r) => [r.classId, r._count._all]));
    return {
      academicYear: year?.name ?? null,
      totalStudents: total,
      maleStudents: male,
      femaleStudents: female,
      classCount,
      sectionCount,
      classWiseStudents: classes.map((c) => ({ className: c.name, classNameBn: c.nameBn, total: counts.get(c.id) ?? 0 })),
    };
  }
}
