import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { WeekDay } from '@prisma/client';
import { WEEK_DAYS, type AuthUser, type routinePeriodSchema, type routineSaveSchema } from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { assertSectionAccess } from '../../common/auth/section-access';
import { RequestContext } from '../../common/context/request-context';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface Clash {
  day: string;
  periodId: string;
  kind: 'teacher' | 'room';
  message: string;
}

@Injectable()
export class RoutineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.db;
  }

  /** Active users who can be put in the routine. */
  teachers() {
    return this.db.user.findMany({
      where: { isActive: true, userType: { in: ['TEACHER', 'ADMIN'] } },
      orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true },
    });
  }

  // ---------------------------------------------------------------- periods

  periods(shiftId?: string) {
    return this.db.routinePeriod.findMany({
      where: shiftId ? { OR: [{ shiftId }, { shiftId: null }] } : {},
      orderBy: [{ startTime: 'asc' }, { serial: 'asc' }],
    });
  }

  async savePeriod(data: z.output<typeof routinePeriodSchema>, id?: string) {
    if (data.shiftId && !(await this.db.shift.findFirst({ where: { id: data.shiftId } }))) throw new BadRequestException('Shift not found');
    const values = { ...data, shiftId: data.shiftId ?? null };
    let row;
    if (id) {
      if (!(await this.db.routinePeriod.findFirst({ where: { id } }))) throw new NotFoundException('Period not found');
      row = await this.db.routinePeriod.update({ where: { id }, data: values });
    } else {
      row = await this.db.routinePeriod.create({ data: { ...values, instituteId: RequestContext.requireInstituteId() } });
    }
    await this.audit.log({ module: 'routine', entity: 'RoutinePeriod', entityId: row.id, action: id ? 'UPDATE' : 'CREATE', after: row });
    return row;
  }

  async removePeriod(id: string) {
    const row = await this.db.routinePeriod.findFirst({ where: { id } });
    if (!row) throw new NotFoundException('Period not found');
    const used = await this.db.routineSlot.count({ where: { periodId: id } });
    if (used) throw new ConflictException(`This period is used in ${used} routine cell(s). Clear them first.`);
    await this.db.routinePeriod.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log({ module: 'routine', entity: 'RoutinePeriod', entityId: id, action: 'DELETE', before: row });
  }

  // ---------------------------------------------------------------- class routine

  async classRoutine(academicYearId: string, sectionId: string) {
    const section = await this.db.section.findFirst({ where: { id: sectionId }, include: { class: true, shift: true } });
    if (!section) throw new NotFoundException('Section not found');
    const [periods, slots, subjects] = await Promise.all([
      this.periods(section.shiftId),
      this.db.routineSlot.findMany({ where: { academicYearId, sectionId } }),
      this.db.subject.findMany({ where: { classId: section.classId }, orderBy: [{ serial: 'asc' }, { code: 'asc' }], include: { group: { select: { name: true } } } }),
    ]);
    const teacherIds = [...new Set(slots.map((s) => s.teacherId).filter((v): v is string => Boolean(v)))];
    const teachers = await this.db.user.findMany({ where: { id: { in: teacherIds } }, select: { id: true, fullName: true } });
    const teacherName = new Map(teachers.map((t) => [t.id, t.fullName]));
    const subjectName = new Map(subjects.map((s) => [s.id, s.name]));
    return {
      section: { id: section.id, label: `${section.class.name} / ${section.shift.name} / ${section.name}`, classId: section.classId, shiftId: section.shiftId },
      days: WEEK_DAYS,
      periods,
      subjects: subjects.map((s) => ({ id: s.id, code: s.code, name: s.name, group: s.group?.name ?? null })),
      slots: slots.map((s) => ({
        day: s.day,
        periodId: s.periodId,
        subjectId: s.subjectId,
        subjectName: s.subjectId ? (subjectName.get(s.subjectId) ?? null) : null,
        teacherId: s.teacherId,
        teacherName: s.teacherId ? (teacherName.get(s.teacherId) ?? null) : null,
        room: s.room,
      })),
    };
  }

  /** Teacher or room booked in another section at the same day + period. */
  async findClashes(input: z.output<typeof routineSaveSchema>): Promise<Clash[]> {
    const filled = input.slots.filter((s) => s.teacherId || s.room);
    if (!filled.length) return [];
    const others = await this.db.routineSlot.findMany({
      where: {
        academicYearId: input.academicYearId,
        sectionId: { not: input.sectionId },
        OR: [
          { teacherId: { in: filled.map((s) => s.teacherId).filter((v): v is string => Boolean(v)) } },
          { room: { in: filled.map((s) => s.room).filter((v): v is string => Boolean(v)) } },
        ],
      },
    });
    const sectionIds = [...new Set(others.map((o) => o.sectionId))];
    const sections = await this.db.section.findMany({ where: { id: { in: sectionIds } }, include: { class: true } });
    const label = new Map(sections.map((s) => [s.id, `${s.class.name} ${s.name}`]));
    const clashes: Clash[] = [];
    for (const s of filled) {
      for (const o of others) {
        if (o.day !== s.day || o.periodId !== s.periodId) continue;
        if (s.teacherId && o.teacherId === s.teacherId) {
          clashes.push({ day: s.day, periodId: s.periodId, kind: 'teacher', message: `Teacher already has ${label.get(o.sectionId)} at this time` });
        }
        if (s.room && o.room && o.room.toLowerCase() === s.room.toLowerCase()) {
          clashes.push({ day: s.day, periodId: s.periodId, kind: 'room', message: `Room ${s.room} is used by ${label.get(o.sectionId)} at this time` });
        }
      }
    }
    return clashes;
  }

  /** Replaces the routine of one section. Refuses to save when a teacher or room clashes. */
  async save(user: AuthUser, input: z.output<typeof routineSaveSchema>) {
    const section = await this.db.section.findFirst({ where: { id: input.sectionId } });
    if (!section) throw new BadRequestException('Section not found');
    if (!(await this.db.academicYear.findFirst({ where: { id: input.academicYearId } }))) throw new BadRequestException('Academic year not found');
    await assertSectionAccess(this.db, user, input.sectionId, input.academicYearId);

    const seen = new Set<string>();
    for (const s of input.slots) {
      const k = `${s.day}|${s.periodId}`;
      if (seen.has(k)) throw new BadRequestException(`${s.day} has the same period twice`);
      seen.add(k);
    }
    const periodIds = [...new Set(input.slots.map((s) => s.periodId))];
    const periods = await this.db.routinePeriod.findMany({ where: { id: { in: periodIds } } });
    if (periods.length !== periodIds.length) throw new BadRequestException('Unknown period');
    if (periods.some((p) => p.isBreak) && input.slots.some((s) => periods.find((p) => p.id === s.periodId)?.isBreak && (s.subjectId || s.teacherId))) {
      throw new BadRequestException('Break periods cannot have a subject or teacher');
    }
    const subjectIds = [...new Set(input.slots.map((s) => s.subjectId).filter((v): v is string => Boolean(v)))];
    const okSubjects = await this.db.subject.count({ where: { id: { in: subjectIds }, classId: section.classId } });
    if (okSubjects !== subjectIds.length) throw new BadRequestException('A subject does not belong to this class');
    const teacherIds = [...new Set(input.slots.map((s) => s.teacherId).filter((v): v is string => Boolean(v)))];
    const okTeachers = await this.db.user.count({ where: { id: { in: teacherIds }, isActive: true } });
    if (okTeachers !== teacherIds.length) throw new BadRequestException('A teacher was not found or is disabled');

    const clashes = await this.findClashes(input);
    if (clashes.length) throw new ConflictException({ statusCode: 409, message: `${clashes.length} clash(es) found`, clashes });

    const instituteId = RequestContext.requireInstituteId();
    const keep = input.slots.filter((s) => s.subjectId || s.teacherId || s.room);
    await this.db.$transaction([
      this.db.routineSlot.deleteMany({ where: { academicYearId: input.academicYearId, sectionId: input.sectionId } }),
      this.db.routineSlot.createMany({
        data: keep.map((s) => ({
          instituteId,
          academicYearId: input.academicYearId,
          sectionId: input.sectionId,
          day: s.day as WeekDay,
          periodId: s.periodId,
          subjectId: s.subjectId ?? null,
          teacherId: s.teacherId ?? null,
          room: s.room ?? null,
        })),
      }),
    ]);
    await this.audit.log({ module: 'routine', entity: 'ClassRoutine', entityId: input.sectionId, action: 'UPDATE', after: { academicYearId: input.academicYearId, cells: keep.length } });
    return { saved: keep.length };
  }

  /** One teacher's week across all sections. */
  async teacherRoutine(academicYearId: string, teacherId: string) {
    const teacher = await this.db.user.findFirst({ where: { id: teacherId }, select: { id: true, fullName: true } });
    if (!teacher) throw new NotFoundException('Teacher not found');
    const slots = await this.db.routineSlot.findMany({ where: { academicYearId, teacherId } });
    const [periods, sections, subjects] = await Promise.all([
      this.db.routinePeriod.findMany({ where: { id: { in: [...new Set(slots.map((s) => s.periodId))] } }, orderBy: { startTime: 'asc' } }),
      this.db.section.findMany({ where: { id: { in: [...new Set(slots.map((s) => s.sectionId))] } }, include: { class: true } }),
      this.db.subject.findMany({ where: { id: { in: slots.map((s) => s.subjectId).filter((v): v is string => Boolean(v)) } } }),
    ]);
    const sec = new Map(sections.map((s) => [s.id, `${s.class.name} ${s.name}`]));
    const sub = new Map(subjects.map((s) => [s.id, s.name]));
    return {
      teacher,
      days: WEEK_DAYS,
      periods,
      slots: slots.map((s) => ({ day: s.day, periodId: s.periodId, section: sec.get(s.sectionId), subject: s.subjectId ? sub.get(s.subjectId) : null, room: s.room })),
    };
  }
}
