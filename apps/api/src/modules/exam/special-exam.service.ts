import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { SpecialExam } from '@prisma/client';
import type { AuthUser, specialExamSchema, specialMarksSchema } from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { dateKey, dateOnly } from '../../common/dates';
import { PrismaService } from '../../common/prisma/prisma.service';
import { meritPositions } from './grading';
import { MarksService } from './marks.service';

const present = (e: SpecialExam) => ({
  ...e,
  fullMark: Number(e.fullMark),
  passMark: Number(e.passMark),
  subjectIds: e.subjectIds as string[],
  examDate: e.examDate ? dateKey(e.examDate) : null,
});

/** Special exams: one mark per subject, separate from the regular exam/GPA system. */
@Injectable()
export class SpecialExamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly marks: MarksService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.db;
  }

  async list(academicYearId?: string) {
    const rows = await this.db.specialExam.findMany({ where: academicYearId ? { academicYearId } : {}, orderBy: { createdAt: 'desc' } });
    return rows.map(present);
  }

  async get(id: string) {
    const e = await this.db.specialExam.findFirst({ where: { id } });
    if (!e) throw new NotFoundException('Special exam not found');
    return e;
  }

  async save(data: z.output<typeof specialExamSchema>, id?: string) {
    const count = await this.db.subject.count({ where: { id: { in: data.subjectIds }, classId: data.classId } });
    if (count !== data.subjectIds.length) throw new BadRequestException('A subject does not belong to this class');
    const values = { ...data, examDate: data.examDate ? dateOnly(data.examDate) : null };
    if (id) await this.get(id);
    const row = id
      ? await this.db.specialExam.update({ where: { id }, data: values })
      : await this.db.specialExam.create({ data: { ...values, instituteId: RequestContext.requireInstituteId() } });
    await this.audit.log({ module: 'special_exam', entity: 'SpecialExam', entityId: row.id, action: id ? 'UPDATE' : 'CREATE', after: row });
    return present(row);
  }

  async remove(id: string) {
    const before = await this.get(id);
    await this.db.specialMark.deleteMany({ where: { specialExamId: id } });
    await this.db.specialExam.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log({ module: 'special_exam', entity: 'SpecialExam', entityId: id, action: 'DELETE', before });
  }

  async grid(user: AuthUser, id: string, sectionId: string) {
    const exam = present(await this.get(id));
    const section = await this.db.section.findFirst({ where: { id: sectionId } });
    if (!section || section.classId !== exam.classId) throw new BadRequestException('Choose a section of the exam class');
    await this.assertClassAccess(user, exam.academicYearId, sectionId);
    const [students, subjects, marks] = await Promise.all([
      this.marks.students(exam.academicYearId, { sectionId }),
      this.db.subject.findMany({ where: { id: { in: exam.subjectIds } }, orderBy: [{ serial: 'asc' }, { code: 'asc' }] }),
      this.db.specialMark.findMany({ where: { specialExamId: id } }),
    ]);
    return {
      exam,
      subjects: subjects.map((s) => ({ id: s.id, code: s.code, name: s.name })),
      students: students.map((s) => ({
        studentId: s.studentId,
        studentCode: s.studentCode,
        name: s.name,
        roll: s.roll,
        marks: Object.fromEntries(marks.filter((m) => m.studentId === s.studentId).map((m) => [m.subjectId, { obtained: m.obtained === null ? null : Number(m.obtained), isAbsent: m.isAbsent }])),
      })),
    };
  }

  async saveMarks(user: AuthUser, id: string, data: z.output<typeof specialMarksSchema>) {
    const exam = present(await this.get(id));
    const section = await this.db.section.findFirst({ where: { id: data.sectionId } });
    if (!section || section.classId !== exam.classId) throw new BadRequestException('Choose a section of the exam class');
    await this.assertClassAccess(user, exam.academicYearId, data.sectionId);
    const roster = new Set((await this.marks.students(exam.academicYearId, { sectionId: data.sectionId })).map((s) => s.studentId));
    const errors: Record<string, string[]> = {};
    data.marks.forEach((m, i) => {
      if (!exam.subjectIds.includes(m.subjectId)) (errors[`marks.${i}.subjectId`] ??= []).push('Subject is not in this exam');
      if (!roster.has(m.studentId)) (errors[`marks.${i}.studentId`] ??= []).push('Student is not in this section');
      if (m.obtained !== null && m.obtained > exam.fullMark) (errors[`marks.${i}.obtained`] ??= []).push(`Cannot be more than ${exam.fullMark}`);
    });
    if (Object.keys(errors).length) throw new BadRequestException({ statusCode: 400, message: 'Some marks are not valid', errors });
    const instituteId = RequestContext.requireInstituteId();
    await this.db.$transaction(
      data.marks.map((m) =>
        !m.isAbsent && m.obtained === null
          ? this.db.specialMark.deleteMany({ where: { specialExamId: id, studentId: m.studentId, subjectId: m.subjectId } })
          : this.db.specialMark.upsert({
              where: { specialExamId_studentId_subjectId: { specialExamId: id, studentId: m.studentId, subjectId: m.subjectId } },
              create: { instituteId, specialExamId: id, studentId: m.studentId, subjectId: m.subjectId, obtained: m.isAbsent ? null : m.obtained, isAbsent: m.isAbsent, enteredBy: user.id },
              update: { obtained: m.isAbsent ? null : m.obtained, isAbsent: m.isAbsent, enteredBy: user.id },
            }),
      ),
    );
    await this.audit.log({ module: 'special_exam', entity: 'SpecialMarks', entityId: id, action: 'UPDATE', after: { sectionId: data.sectionId, marks: data.marks.length } });
    return { saved: data.marks.length };
  }

  /** Mark sheet / result list: total, pass/fail per subject, position. */
  async results(id: string, sectionId?: string) {
    const exam = present(await this.get(id));
    const [students, subjects, marks] = await Promise.all([
      this.marks.students(exam.academicYearId, { classId: exam.classId, ...(sectionId ? { sectionId } : {}) }),
      this.db.subject.findMany({ where: { id: { in: exam.subjectIds } }, orderBy: [{ serial: 'asc' }, { code: 'asc' }] }),
      this.db.specialMark.findMany({ where: { specialExamId: id } }),
    ]);
    const rows = students.map((s) => {
      const mine = subjects.map((sub) => {
        const m = marks.find((x) => x.studentId === s.studentId && x.subjectId === sub.id);
        const obtained = m && !m.isAbsent && m.obtained !== null ? Number(m.obtained) : 0;
        return { code: sub.code, name: sub.name, obtained: m ? (m.isAbsent ? null : Number(m.obtained)) : null, absent: Boolean(m?.isAbsent), passed: Boolean(m && !m.isAbsent && obtained >= exam.passMark), value: obtained };
      });
      const total = mine.reduce((t, x) => t + x.value, 0);
      return { studentId: s.studentId, studentCode: s.studentCode, name: s.name, roll: s.roll, subjects: mine.map(({ value: _v, ...x }) => x), total, passed: mine.every((x) => x.passed) };
    });
    const pos = meritPositions(rows.map((r) => ({ key: r.studentId, passed: r.passed, gpa: 0, total: r.total, roll: r.roll })));
    return { exam, subjects: subjects.map((s) => ({ id: s.id, code: s.code, name: s.name })), rows: rows.map((r) => ({ ...r, position: pos.get(r.studentId) })).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)) };
  }

  /** Teachers may enter special-exam marks only for sections they are assigned to. */
  private async assertClassAccess(user: AuthUser, academicYearId: string, sectionId: string) {
    if (user.isSuperAdmin || user.userType !== 'TEACHER') return;
    if (!(await this.db.teacherAssignment.count({ where: { teacherId: user.id, sectionId, academicYearId } }))) {
      throw new ForbiddenException('You are not assigned to this section');
    }
  }
}
