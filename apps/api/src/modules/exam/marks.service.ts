import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { AuthUser, marksSaveSchema } from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface ExamStudent {
  studentId: string;
  studentCode: string;
  name: string;
  roll: number;
  sectionId: string;
  shiftId: string;
  groupId: string | null;
  fourthSubjectId: string | null;
}

/** Subjects a student sits: shared + own group, and an optional subject only if it is their 4th. */
export function appliesTo(subject: { id: string; groupId: string | null; type: string }, student: Pick<ExamStudent, 'groupId' | 'fourthSubjectId'>): boolean {
  if (subject.groupId && subject.groupId !== student.groupId) return false;
  if (subject.type === 'OPTIONAL') return student.fourthSubjectId === subject.id;
  return true;
}

@Injectable()
export class MarksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.db;
  }

  async exam(examId: string) {
    const exam = await this.db.exam.findFirst({ where: { id: examId } });
    if (!exam) throw new NotFoundException('Exam not found');
    return exam;
  }

  /**
   * Class teachers may enter every subject of their section; subject teachers only their own
   * subjects. Admins and other staff with the permission are not limited.
   */
  async assertAccess(user: AuthUser, academicYearId: string, sectionId: string, subjectId: string) {
    if (user.isSuperAdmin || user.userType !== 'TEACHER') return;
    const assignments = await this.db.teacherAssignment.findMany({ where: { teacherId: user.id, sectionId, academicYearId } });
    if (assignments.some((a) => a.isClassTeacher || a.subjectId === subjectId)) return;
    throw new ForbiddenException('You can only enter marks for subjects you teach in this section');
  }

  /** Active students of the year in a class (optionally one section), with group and 4th subject. */
  async students(academicYearId: string, where: Prisma.StudentEnrollmentWhereInput): Promise<ExamStudent[]> {
    const enrollments = await this.db.studentEnrollment.findMany({
      where: { ...where, academicYearId, student: { deletedAt: null, isActive: true } },
      include: { student: { select: { id: true, studentCode: true, name: true } } },
      orderBy: [{ section: { name: 'asc' } }, { roll: 'asc' }],
    });
    const fourth = await this.db.fourthSubject.findMany({ where: { academicYearId, studentId: { in: enrollments.map((e) => e.studentId) } } });
    const fourthOf = new Map(fourth.map((f) => [f.studentId, f.subjectId]));
    return enrollments.map((e) => ({
      studentId: e.studentId,
      studentCode: e.student.studentCode,
      name: e.student.name,
      roll: e.roll,
      sectionId: e.sectionId,
      shiftId: e.shiftId,
      groupId: e.groupId,
      fourthSubjectId: fourthOf.get(e.studentId) ?? null,
    }));
  }

  private async examSubject(examId: string, classId: string, subjectId: string) {
    const es = await this.db.examSubject.findFirst({ where: { examId, classId, subjectId }, include: { configs: true } });
    if (!es || !es.configs.length) throw new BadRequestException('This subject is not set up for this exam. Configure it first.');
    return es;
  }

  /** Mark entry grid: students who sit the subject × the subject's parts, with saved marks. */
  async grid(user: AuthUser, examId: string, sectionId: string, subjectId: string) {
    const exam = await this.exam(examId);
    const section = await this.db.section.findFirst({ where: { id: sectionId }, include: { class: true, shift: true } });
    if (!section) throw new NotFoundException('Section not found');
    await this.assertAccess(user, exam.academicYearId, sectionId, subjectId);
    const subject = await this.db.subject.findFirst({ where: { id: subjectId, classId: section.classId } });
    if (!subject) throw new BadRequestException('This subject does not belong to the section class');
    const es = await this.examSubject(examId, section.classId, subjectId);
    const codes = await this.db.shortCode.findMany({ where: { id: { in: es.configs.map((c) => c.shortCodeId) } } });
    const students = (await this.students(exam.academicYearId, { sectionId })).filter((s) => appliesTo(subject, s));
    const marks = await this.db.mark.findMany({ where: { examId, examSubjectId: es.id, studentId: { in: students.map((s) => s.studentId) } } });
    return {
      exam: { id: exam.id, name: exam.name },
      section: { id: section.id, label: `${section.class.name} / ${section.shift.name} / ${section.name}` },
      subject: { id: subject.id, code: subject.code, name: subject.name },
      parts: es.configs
        .map((c) => {
          const code = codes.find((x) => x.id === c.shortCodeId);
          return { shortCodeId: c.shortCodeId, code: code?.code ?? '?', name: code?.name ?? '', serial: code?.serial ?? 0, totalMark: Number(c.totalMark), passMark: Number(c.passMark) };
        })
        .sort((a, b) => a.serial - b.serial),
      students: students.map((s) => ({
        studentId: s.studentId,
        studentCode: s.studentCode,
        name: s.name,
        roll: s.roll,
        marks: Object.fromEntries(
          marks.filter((m) => m.studentId === s.studentId).map((m) => [m.shortCodeId, { obtained: m.obtained === null ? null : Number(m.obtained), isAbsent: m.isAbsent }]),
        ),
      })),
    };
  }

  async save(user: AuthUser, examId: string, data: z.output<typeof marksSaveSchema>) {
    const exam = await this.exam(examId);
    const section = await this.db.section.findFirst({ where: { id: data.sectionId } });
    if (!section) throw new NotFoundException('Section not found');
    await this.assertAccess(user, exam.academicYearId, data.sectionId, data.subjectId);
    const subject = await this.db.subject.findFirst({ where: { id: data.subjectId, classId: section.classId } });
    if (!subject) throw new BadRequestException('This subject does not belong to the section class');
    const es = await this.examSubject(examId, section.classId, data.subjectId);
    const limits = new Map(es.configs.map((c) => [c.shortCodeId, Number(c.totalMark)]));
    const allowed = new Set((await this.students(exam.academicYearId, { sectionId: data.sectionId })).filter((s) => appliesTo(subject, s)).map((s) => s.studentId));

    const errors: Record<string, string[]> = {};
    data.marks.forEach((m, i) => {
      const max = limits.get(m.shortCodeId);
      if (max === undefined) (errors[`marks.${i}.shortCodeId`] ??= []).push('This part is not set up for the subject');
      else if (m.obtained !== null && m.obtained > max) (errors[`marks.${i}.obtained`] ??= []).push(`Cannot be more than ${max}`);
      if (!allowed.has(m.studentId)) (errors[`marks.${i}.studentId`] ??= []).push('Student does not sit this subject in this section');
    });
    if (Object.keys(errors).length) throw new BadRequestException({ statusCode: 400, message: 'Some marks are not valid', errors });

    const instituteId = RequestContext.requireInstituteId();
    const toSave = data.marks.filter((m) => m.isAbsent || m.obtained !== null);
    const toClear = data.marks.filter((m) => !m.isAbsent && m.obtained === null);
    await this.db.$transaction([
      ...toSave.map((m) =>
        this.db.mark.upsert({
          where: { instituteId_examId_studentId_examSubjectId_shortCodeId: { instituteId, examId, studentId: m.studentId, examSubjectId: es.id, shortCodeId: m.shortCodeId } },
          create: { instituteId, examId, studentId: m.studentId, examSubjectId: es.id, shortCodeId: m.shortCodeId, obtained: m.isAbsent ? null : m.obtained, isAbsent: m.isAbsent, enteredBy: user.id },
          update: { obtained: m.isAbsent ? null : m.obtained, isAbsent: m.isAbsent, enteredBy: user.id },
        }),
      ),
      ...toClear.map((m) => this.db.mark.deleteMany({ where: { examId, studentId: m.studentId, examSubjectId: es.id, shortCodeId: m.shortCodeId } })),
    ]);
    await this.audit.log({
      module: 'exam',
      entity: 'Marks',
      entityId: examId,
      action: 'UPDATE',
      after: { sectionId: data.sectionId, subject: subject.code, saved: toSave.length, cleared: toClear.length },
    });
    return { saved: toSave.length, cleared: toClear.length };
  }

  async remove(user: AuthUser, examId: string, sectionId: string, subjectId: string) {
    const exam = await this.exam(examId);
    const section = await this.db.section.findFirst({ where: { id: sectionId } });
    if (!section) throw new NotFoundException('Section not found');
    await this.assertAccess(user, exam.academicYearId, sectionId, subjectId);
    const es = await this.examSubject(examId, section.classId, subjectId);
    const studentIds = (await this.students(exam.academicYearId, { sectionId })).map((s) => s.studentId);
    const { count } = await this.db.mark.deleteMany({ where: { examId, examSubjectId: es.id, studentId: { in: studentIds } } });
    await this.audit.log({ module: 'exam', entity: 'Marks', entityId: examId, action: 'DELETE', before: { sectionId, subjectId, marks: count } });
    return { deleted: count };
  }

  /**
   * Mark problems for a class: students missing a mark for a part of a subject they sit.
   * (Marks above the limit cannot be saved, so missing marks are the remaining problem.)
   */
  async problems(examId: string, classId: string, sectionId?: string) {
    const exam = await this.exam(examId);
    const [examSubjects, students] = await Promise.all([
      this.db.examSubject.findMany({ where: { examId, classId }, include: { configs: true } }),
      this.students(exam.academicYearId, { classId, ...(sectionId ? { sectionId } : {}) }),
    ]);
    const subjects = await this.db.subject.findMany({ where: { id: { in: examSubjects.map((e) => e.subjectId) } } });
    const codes = await this.db.shortCode.findMany();
    const sections = await this.db.section.findMany({ where: { classId } });
    const marks = await this.db.mark.findMany({ where: { examId, examSubjectId: { in: examSubjects.map((e) => e.id) } } });
    const have = new Set(marks.map((m) => `${m.studentId}|${m.examSubjectId}|${m.shortCodeId}`));
    const rows: { studentCode: string; name: string; roll: number; section: string; subject: string; part: string }[] = [];
    for (const s of students) {
      for (const es of examSubjects) {
        const subject = subjects.find((x) => x.id === es.subjectId)!;
        if (!appliesTo(subject, s)) continue;
        for (const c of es.configs) {
          if (!have.has(`${s.studentId}|${es.id}|${c.shortCodeId}`)) {
            rows.push({
              studentCode: s.studentCode,
              name: s.name,
              roll: s.roll,
              section: sections.find((x) => x.id === s.sectionId)?.name ?? '',
              subject: `${subject.code} ${subject.name}`,
              part: codes.find((x) => x.id === c.shortCodeId)?.code ?? '',
            });
          }
        }
      }
    }
    return rows;
  }
}
