import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Exam } from '@prisma/client';
import {
  EVENTS,
  type admitSettingsSchema,
  type examConfigSchema,
  type examRoutineSchema,
  type examSchema,
  type fourthSubjectSaveSchema,
  type gradeScaleSchema,
  type ResultPublishedEvent,
  type shortCodeSchema,
  type weightsSchema,
} from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { dateKey, dateOnly } from '../../common/dates';
import { parseSpreadsheet } from '../../common/excel/excel';
import { PrismaService } from '../../common/prisma/prisma.service';
import { DEFAULT_GRADE_SCALE, type GradeBand } from './grading';

const presentExam = (e: Exam) => ({ ...e, startDate: e.startDate ? dateKey(e.startDate) : null, endDate: e.endDate ? dateKey(e.endDate) : null });

@Injectable()
export class ExamSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  private get db() {
    return this.prisma.db;
  }
  private inst() {
    return RequestContext.requireInstituteId();
  }
  private log(entity: string, entityId: string | undefined, action: 'CREATE' | 'UPDATE' | 'DELETE', before?: unknown, after?: unknown) {
    return this.audit.log({ module: 'exam', entity, entityId, action, before, after });
  }

  // ---------------------------------------------------------------- exams

  async exams(academicYearId?: string) {
    const rows = await this.db.exam.findMany({
      where: academicYearId ? { academicYearId } : {},
      orderBy: [{ serial: 'asc' }, { name: 'asc' }],
    });
    return rows.map(presentExam);
  }

  async exam(id: string) {
    const e = await this.db.exam.findFirst({ where: { id } });
    if (!e) throw new NotFoundException('Exam not found');
    return e;
  }

  async saveExam(data: z.output<typeof examSchema>, id?: string) {
    if (!(await this.db.academicYear.findFirst({ where: { id: data.academicYearId } }))) throw new BadRequestException('Academic year not found');
    const values = {
      ...data,
      nameBn: data.nameBn ?? null,
      startDate: data.startDate ? dateOnly(data.startDate) : null,
      endDate: data.endDate ? dateOnly(data.endDate) : null,
    };
    const before = id ? await this.exam(id) : null;
    const row = id ? await this.db.exam.update({ where: { id }, data: values }) : await this.db.exam.create({ data: { ...values, instituteId: this.inst() } });
    await this.log('Exam', row.id, id ? 'UPDATE' : 'CREATE', before, row);
    return presentExam(row);
  }

  async removeExam(id: string) {
    const before = await this.exam(id);
    const [marks, results] = await Promise.all([this.db.mark.count({ where: { examId: id } }), this.db.resultSummary.count({ where: { examId: id } })]);
    if (marks || results) throw new ConflictException(`This exam has ${marks} mark(s) and ${results} result(s). Delete those first.`);
    await this.db.exam.update({ where: { id }, data: { deletedAt: new Date(), name: `${before.name}__deleted__${Date.now()}` } });
    await this.log('Exam', id, 'DELETE', before);
  }

  // ---------------------------------------------------------------- short codes

  shortCodes() {
    return this.db.shortCode.findMany({ orderBy: [{ serial: 'asc' }, { code: 'asc' }] });
  }
  async saveShortCode(data: z.output<typeof shortCodeSchema>, id?: string) {
    const values = { ...data, code: data.code.toUpperCase() };
    const row = id
      ? await this.db.shortCode.update({ where: { id: (await this.findOr404('shortCode', id)).id }, data: values })
      : await this.db.shortCode.create({ data: { ...values, instituteId: this.inst() } });
    await this.log('ShortCode', row.id, id ? 'UPDATE' : 'CREATE', undefined, row);
    return row;
  }
  async removeShortCode(id: string) {
    const row = await this.findOr404('shortCode', id);
    if (await this.db.markConfig.count({ where: { shortCodeId: id } })) throw new ConflictException('This short code is used in exam configurations');
    await this.db.shortCode.update({ where: { id }, data: { deletedAt: new Date(), code: `${row.code}__deleted__${Date.now()}` } });
    await this.log('ShortCode', id, 'DELETE', row);
  }

  // ---------------------------------------------------------------- grade scale

  async gradeScale(): Promise<{ id: string | null; name: string; ranges: GradeBand[] }> {
    const scale = await this.db.gradeScale.findFirst({ where: { isDefault: true }, include: { ranges: true } });
    if (!scale) return { id: null, name: 'Bangladesh GPA (default)', ranges: DEFAULT_GRADE_SCALE };
    return {
      id: scale.id,
      name: scale.name,
      ranges: scale.ranges
        .map((r) => ({ min: Number(r.minPercent), max: Number(r.maxPercent), letter: r.letter, gp: Number(r.gp), remark: r.remark }))
        .sort((a, b) => b.min - a.min),
    };
  }

  async saveGradeScale(data: z.output<typeof gradeScaleSchema>) {
    const instituteId = this.inst();
    const before = await this.gradeScale();
    await this.db.$transaction(async (tx) => {
      let scale = await tx.gradeScale.findFirst({ where: { isDefault: true } });
      if (scale) {
        await tx.gradeScale.update({ where: { id: scale.id }, data: { name: data.name } });
        await tx.gradeRange.deleteMany({ where: { scaleId: scale.id } });
      } else {
        scale = await tx.gradeScale.create({ data: { instituteId, name: data.name, isDefault: true } });
      }
      await tx.gradeRange.createMany({
        data: data.ranges.map((r) => ({ instituteId, scaleId: scale!.id, minPercent: r.minPercent, maxPercent: r.maxPercent, letter: r.letter, gp: r.gp, remark: r.remark })),
      });
    });
    const after = await this.gradeScale();
    await this.log('GradeScale', after.id ?? undefined, 'UPDATE', before, after);
    return after;
  }

  // ---------------------------------------------------------------- subjects & mark configuration

  async config(examId: string, classId: string) {
    const exam = await this.exam(examId);
    const [subjects, examSubjects, shortCodes] = await Promise.all([
      this.db.subject.findMany({ where: { classId }, include: { group: { select: { name: true } } }, orderBy: [{ serial: 'asc' }, { code: 'asc' }] }),
      this.db.examSubject.findMany({ where: { examId, classId }, include: { configs: true }, orderBy: { serial: 'asc' } }),
      this.shortCodes(),
    ]);
    return {
      exam: presentExam(exam),
      shortCodes,
      subjects: subjects.map((s) => {
        const es = examSubjects.find((x) => x.subjectId === s.id);
        return {
          subjectId: s.id,
          code: s.code,
          name: s.name,
          type: s.type,
          group: s.group?.name ?? null,
          included: Boolean(es),
          serial: es?.serial ?? s.serial,
          parts: (es?.configs ?? []).map((c) => ({ shortCodeId: c.shortCodeId, totalMark: Number(c.totalMark), passMark: Number(c.passMark), acceptance: Number(c.acceptance) })),
        };
      }),
    };
  }

  /** Replaces the subjects and mark parts of an exam for a class. Parts that already have marks cannot be removed. */
  async saveConfig(examId: string, data: z.output<typeof examConfigSchema>) {
    await this.exam(examId);
    const instituteId = this.inst();
    const subjectIds = data.subjects.map((s) => s.subjectId);
    if (new Set(subjectIds).size !== subjectIds.length) throw new BadRequestException('A subject is listed twice');
    if ((await this.db.subject.count({ where: { id: { in: subjectIds }, classId: data.classId } })) !== subjectIds.length) {
      throw new BadRequestException('A subject does not belong to this class');
    }
    const codes = new Set((await this.shortCodes()).map((c) => c.id));
    for (const s of data.subjects) {
      for (const p of s.parts) if (!codes.has(p.shortCodeId)) throw new BadRequestException('Unknown short code');
      if (new Set(s.parts.map((p) => p.shortCodeId)).size !== s.parts.length) throw new BadRequestException('A part is listed twice in a subject');
    }

    const existing = await this.db.examSubject.findMany({ where: { examId, classId: data.classId }, include: { configs: true } });
    // Keep marks safe: refuse to drop a subject or part that already has marks.
    for (const es of existing) {
      const wanted = data.subjects.find((s) => s.subjectId === es.subjectId);
      const dropped = wanted ? es.configs.filter((c) => !wanted.parts.some((p) => p.shortCodeId === c.shortCodeId)).map((c) => c.shortCodeId) : es.configs.map((c) => c.shortCodeId);
      if (dropped.length && (await this.db.mark.count({ where: { examSubjectId: es.id, shortCodeId: { in: dropped } } }))) {
        throw new ConflictException('Some subjects or parts you removed already have marks. Delete those marks first.');
      }
    }

    await this.db.$transaction(async (tx) => {
      for (const es of existing) {
        if (!data.subjects.some((s) => s.subjectId === es.subjectId)) await tx.examSubject.delete({ where: { id: es.id } });
      }
      for (const s of data.subjects) {
        const es =
          existing.find((x) => x.subjectId === s.subjectId) ??
          (await tx.examSubject.create({ data: { instituteId, examId, classId: data.classId, subjectId: s.subjectId, serial: s.serial } }));
        await tx.examSubject.update({ where: { id: es.id }, data: { serial: s.serial } });
        await tx.markConfig.deleteMany({ where: { examSubjectId: es.id, shortCodeId: { notIn: s.parts.map((p) => p.shortCodeId) } } });
        for (const p of s.parts) {
          await tx.markConfig.upsert({
            where: { examSubjectId_shortCodeId: { examSubjectId: es.id, shortCodeId: p.shortCodeId } },
            create: { instituteId, examSubjectId: es.id, shortCodeId: p.shortCodeId, totalMark: p.totalMark, passMark: p.passMark, acceptance: p.acceptance },
            update: { totalMark: p.totalMark, passMark: p.passMark, acceptance: p.acceptance },
          });
        }
      }
    });
    await this.log('ExamConfig', examId, 'UPDATE', undefined, { classId: data.classId, subjects: data.subjects.length });
    return this.config(examId, data.classId);
  }

  /** Copies one class configuration to other classes of the same exam (subjects matched by code). */
  async copyConfig(examId: string, fromClassId: string, toClassIds: string[]) {
    const source = await this.config(examId, fromClassId);
    const included = source.subjects.filter((s) => s.included);
    const copied: string[] = [];
    for (const classId of toClassIds) {
      const target = await this.db.subject.findMany({ where: { classId } });
      const subjects = included
        .map((s) => ({ s, t: target.find((x) => x.code === s.code) }))
        .filter((x) => x.t)
        .map(({ s, t }) => ({ subjectId: t!.id, serial: s.serial, parts: s.parts }));
      await this.saveConfig(examId, { classId, subjects });
      copied.push(classId);
    }
    return { copied: copied.length };
  }

  // ---------------------------------------------------------------- Grand Final weights

  async weights(examId: string) {
    await this.exam(examId);
    const rows = await this.db.grandFinalWeight.findMany({ where: { grandExamId: examId } });
    return rows.map((w) => ({ sourceExamId: w.sourceExamId, percent: Number(w.percent) }));
  }

  async saveWeights(examId: string, data: z.output<typeof weightsSchema>) {
    const exam = await this.exam(examId);
    if (exam.kind !== 'GRAND_FINAL') throw new BadRequestException('Weights apply only to a Grand Final exam');
    const sources = await this.db.exam.findMany({ where: { id: { in: data.weights.map((w) => w.sourceExamId) }, academicYearId: exam.academicYearId } });
    if (sources.length !== data.weights.length || sources.some((s) => s.kind === 'GRAND_FINAL')) {
      throw new BadRequestException('Choose regular exams from the same academic year');
    }
    const instituteId = this.inst();
    await this.db.$transaction([
      this.db.grandFinalWeight.deleteMany({ where: { grandExamId: examId } }),
      this.db.grandFinalWeight.createMany({ data: data.weights.map((w) => ({ instituteId, grandExamId: examId, sourceExamId: w.sourceExamId, percent: w.percent })) }),
    ]);
    await this.log('GrandFinalWeight', examId, 'UPDATE', undefined, data.weights);
    return this.weights(examId);
  }

  // ---------------------------------------------------------------- 4th subject

  /** Students of a section with their 4th-subject choice and the subjects they may choose. */
  async fourthSubjects(academicYearId: string, sectionId: string) {
    const section = await this.db.section.findFirst({ where: { id: sectionId } });
    if (!section) throw new NotFoundException('Section not found');
    const [enrollments, options] = await Promise.all([
      this.db.studentEnrollment.findMany({
        where: { academicYearId, sectionId, student: { deletedAt: null, isActive: true } },
        include: { student: { select: { id: true, studentCode: true, name: true } }, group: { select: { name: true } } },
        orderBy: { roll: 'asc' },
      }),
      this.db.subject.findMany({ where: { classId: section.classId, canBeFourth: true }, include: { group: { select: { name: true } } } }),
    ]);
    const choices = await this.db.fourthSubject.findMany({ where: { academicYearId, studentId: { in: enrollments.map((e) => e.studentId) } } });
    const chosen = new Map(choices.map((c) => [c.studentId, c.subjectId]));
    return {
      options: options.map((o) => ({ id: o.id, code: o.code, name: o.name, groupId: o.groupId, group: o.group?.name ?? null })),
      students: enrollments.map((e) => ({
        studentId: e.studentId,
        studentCode: e.student.studentCode,
        name: e.student.name,
        roll: e.roll,
        groupId: e.groupId,
        group: e.group?.name ?? null,
        subjectId: chosen.get(e.studentId) ?? null,
      })),
    };
  }

  async saveFourthSubjects(data: z.output<typeof fourthSubjectSaveSchema>) {
    const instituteId = this.inst();
    const subjectIds = [...new Set(data.items.map((i) => i.subjectId).filter((v): v is string => Boolean(v)))];
    const subjects = await this.db.subject.findMany({ where: { id: { in: subjectIds } } });
    if (subjects.length !== subjectIds.length || subjects.some((s) => !s.canBeFourth)) throw new BadRequestException('Choose subjects marked "can be 4th subject"');
    const enrollments = await this.db.studentEnrollment.findMany({ where: { academicYearId: data.academicYearId, studentId: { in: data.items.map((i) => i.studentId) } } });
    const byStudent = new Map(enrollments.map((e) => [e.studentId, e]));
    for (const item of data.items) {
      const e = byStudent.get(item.studentId);
      if (!e) throw new BadRequestException('A student is not enrolled in that year');
      const s = subjects.find((x) => x.id === item.subjectId);
      if (s && (s.classId !== e.classId || (s.groupId && s.groupId !== e.groupId))) {
        throw new BadRequestException(`${s.name} is not available to one of the students (class or group differs)`);
      }
    }
    await this.db.$transaction(
      data.items.map((i) =>
        i.subjectId
          ? this.db.fourthSubject.upsert({
              where: { instituteId_academicYearId_studentId: { instituteId, academicYearId: data.academicYearId, studentId: i.studentId } },
              create: { instituteId, academicYearId: data.academicYearId, studentId: i.studentId, subjectId: i.subjectId },
              update: { subjectId: i.subjectId },
            })
          : this.db.fourthSubject.deleteMany({ where: { academicYearId: data.academicYearId, studentId: i.studentId } }),
      ),
    );
    await this.log('FourthSubject', undefined, 'UPDATE', undefined, { academicYearId: data.academicYearId, students: data.items.length });
    return { saved: data.items.length };
  }

  /** Excel with "Student ID" and "Subject Code" columns. */
  async importFourthSubjects(academicYearId: string, file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Choose an Excel file');
    const sheet = await parseSpreadsheet(file.buffer, file.originalname, 3000);
    const col = (...names: string[]) => sheet.headers.find((h) => names.includes(h.toLowerCase().replace(/[^a-z]/g, '')));
    const idCol = col('studentid', 'studentcode', 'id');
    const subCol = col('subjectcode', 'code', 'subject');
    if (!idCol || !subCol) throw new BadRequestException('The file needs "Student ID" and "Subject Code" columns');
    const students = await this.db.student.findMany({ where: { studentCode: { in: sheet.rows.map((r) => r.values[idCol]) } }, select: { id: true, studentCode: true } });
    const enrollments = await this.db.studentEnrollment.findMany({ where: { academicYearId, studentId: { in: students.map((s) => s.id) } } });
    const subjects = await this.db.subject.findMany({ where: { canBeFourth: true, classId: { in: [...new Set(enrollments.map((e) => e.classId))] } } });
    const errors: { row: number; message: string }[] = [];
    const items: { studentId: string; subjectId: string }[] = [];
    for (const r of sheet.rows) {
      const st = students.find((s) => s.studentCode === r.values[idCol]);
      const e = st && enrollments.find((x) => x.studentId === st.id);
      if (!st || !e) {
        errors.push({ row: r.rowNumber, message: `Student ${r.values[idCol]} not found in that year` });
        continue;
      }
      const sub = subjects.find((s) => s.classId === e.classId && s.code.toLowerCase() === r.values[subCol].toLowerCase() && (!s.groupId || s.groupId === e.groupId));
      if (!sub) {
        errors.push({ row: r.rowNumber, message: `Subject code ${r.values[subCol]} is not a 4th-subject option for ${r.values[idCol]}` });
        continue;
      }
      items.push({ studentId: st.id, subjectId: sub.id });
    }
    if (items.length) await this.saveFourthSubjects({ academicYearId, items });
    return { saved: items.length, errors };
  }

  // ---------------------------------------------------------------- exam routine & admit card

  async routine(examId: string, classId: string) {
    await this.exam(examId);
    const rows = await this.db.examRoutine.findMany({ where: { examId, classId }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }] });
    return rows.map((r) => ({ ...r, date: dateKey(r.date) }));
  }

  async saveRoutine(examId: string, data: z.output<typeof examRoutineSchema>) {
    await this.exam(examId);
    const examSubjects = await this.db.examSubject.findMany({ where: { examId, classId: data.classId } });
    const allowed = new Set(examSubjects.map((e) => e.subjectId));
    if (data.items.some((i) => !allowed.has(i.subjectId))) throw new BadRequestException('Add the subject to this exam (configuration) first');
    const instituteId = this.inst();
    await this.db.$transaction([
      this.db.examRoutine.deleteMany({ where: { examId, classId: data.classId } }),
      this.db.examRoutine.createMany({
        data: data.items.map((i) => ({ instituteId, examId, classId: data.classId, subjectId: i.subjectId, date: dateOnly(i.date), startTime: i.startTime, endTime: i.endTime, room: i.room })),
      }),
    ]);
    await this.log('ExamRoutine', examId, 'UPDATE', undefined, { classId: data.classId, items: data.items.length });
    return this.routine(examId, data.classId);
  }

  async saveAdmit(examId: string, data: z.output<typeof admitSettingsSchema>) {
    await this.exam(examId);
    const row = await this.db.exam.update({ where: { id: examId }, data: { admitInstructions: data.admitInstructions ?? null, admitOpen: data.admitOpen } });
    await this.log('Exam', examId, 'UPDATE', undefined, { admitOpen: data.admitOpen });
    return presentExam(row);
  }

  // ---------------------------------------------------------------- publish

  async publishState(examId: string) {
    const rows = await this.db.examPublish.findMany({ where: { examId } });
    return rows.map((r) => ({ classId: r.classId, isPublished: r.isPublished, publishedAt: r.publishedAt }));
  }

  async setPublished(examId: string, classId: string, isPublished: boolean) {
    await this.exam(examId);
    if (isPublished && !(await this.db.resultSummary.count({ where: { examId, classId } }))) {
      throw new BadRequestException('Process the results for this class before publishing');
    }
    const instituteId = this.inst();
    const before = await this.db.examPublish.findFirst({ where: { examId, classId } });
    await this.db.examPublish.upsert({
      where: { examId_classId: { examId, classId } },
      create: { instituteId, examId, classId, isPublished, publishedAt: isPublished ? new Date() : null },
      update: { isPublished, publishedAt: isPublished ? new Date() : null },
    });
    await this.log('ExamPublish', examId, 'UPDATE', before, { classId, isPublished });
    if (isPublished && !before?.isPublished) {
      const event: ResultPublishedEvent = { instituteId, examId, classId };
      this.events.emit(EVENTS.resultPublished, event);
    }
    return { isPublished };
  }

  async isPublished(examId: string, classId: string) {
    return Boolean((await this.db.examPublish.findFirst({ where: { examId, classId } }))?.isPublished);
  }

  private async findOr404(model: 'shortCode', id: string) {
    const row = await this.db[model].findFirst({ where: { id } });
    if (!row) throw new NotFoundException('Not found');
    return row;
  }
}

