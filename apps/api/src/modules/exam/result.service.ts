import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import type { ExamReport } from '@school/shared';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { dateOnly, dhakaDateString } from '../../common/dates';
import { buildWorkbook } from '../../common/excel/excel';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JobRegistry } from '../jobs/job-registry';
import { ExamSettingsService } from './exam-settings.service';
import {
  grandFinalSubject,
  meritPositions,
  studentOutcome,
  subjectOutcome,
  type GradeBand,
  type StudentOutcome,
  type SubjectOutcome,
} from './grading';
import { appliesTo, MarksService, type ExamStudent } from './marks.service';

export const EXAM_REPORT_JOB = 'exam.report';

export interface ReportTable {
  title: string;
  columns: { key: string; label: string }[];
  rows: Record<string, unknown>[];
}

const num = (v: unknown) => Number(v ?? 0);

@Injectable()
export class ResultService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: ExamSettingsService,
    private readonly marks: MarksService,
    private readonly registry: JobRegistry,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.registry.register(EXAM_REPORT_JOB, async (job) => {
      const { examId, report, params } = job.payload as { examId: string; report: ExamReport; params: Record<string, string> };
      const table = await this.report(examId, report, params);
      const buffer = await buildWorkbook(
        'Report',
        table.columns.map((c) => ({ header: c.label, width: Math.max(10, c.label.length + 2), value: (r: Record<string, unknown>) => r[c.key] as string })),
        table.rows,
        { title: table.title },
      );
      return { result: { rows: table.rows.length }, file: { buffer, name: `${report}.xlsx`, extension: 'xlsx' } };
    });
  }

  private get db() {
    return this.prisma.db;
  }

  // ---------------------------------------------------------------- processing

  /** Calculates and stores results for every student of a class. Safe to re-run. */
  async process(examId: string, classId: string) {
    const exam = await this.settings.exam(examId);
    const cls = await this.db.classLevel.findFirst({ where: { id: classId } });
    if (!cls) throw new NotFoundException('Class not found');
    const scale = await this.settings.gradeScale();
    const students = await this.marks.students(exam.academicYearId, { classId });
    if (!students.length) throw new BadRequestException('No students in this class for the exam year');

    const outcomes =
      exam.kind === 'GRAND_FINAL'
        ? await this.grandFinalOutcomes(examId, classId, students, scale.ranges)
        : await this.regularOutcomes(examId, classId, students, scale.ranges);

    // Attendance from the start of the year until the exam ends (or today).
    const year = await this.db.academicYear.findFirst({ where: { id: exam.academicYearId } });
    const from = year?.startDate ?? dateOnly(`${year?.name.slice(0, 4) ?? new Date().getFullYear()}-01-01`);
    const to = exam.endDate ?? dateOnly(dhakaDateString());
    const att = await this.db.attendanceRecord.findMany({
      where: { studentId: { in: students.map((s) => s.studentId) }, periodKey: '', date: { gte: from, lte: to } },
      select: { studentId: true, sectionId: true, date: true, status: true },
    });
    const sectionDays = new Map<string, Set<string>>();
    const present = new Map<string, number>();
    for (const a of att) {
      const key = a.date.toISOString().slice(0, 10);
      if (!sectionDays.has(a.sectionId)) sectionDays.set(a.sectionId, new Set());
      sectionDays.get(a.sectionId)!.add(key);
      if (a.status === 'PRESENT' || a.status === 'LATE') present.set(a.studentId, (present.get(a.studentId) ?? 0) + 1);
    }

    // Merit positions per class, section, group and shift.
    const items = students.map((s) => ({ s, o: outcomes.get(s.studentId)! })).filter((x) => x.o);
    const rank = (pick: (s: ExamStudent) => string) => {
      const groups = new Map<string, typeof items>();
      for (const it of items) {
        const k = pick(it.s);
        groups.set(k, [...(groups.get(k) ?? []), it]);
      }
      const out = new Map<string, number>();
      for (const list of groups.values()) {
        meritPositions(list.map((x) => ({ key: x.s.studentId, passed: x.o.result.passed, gpa: x.o.result.gpa, total: x.o.result.totalObtained, roll: x.s.roll }))).forEach((v, k) => out.set(k, v));
      }
      return out;
    };
    const mClass = rank(() => 'all');
    const mSection = rank((s) => s.sectionId);
    const mGroup = rank((s) => s.groupId ?? 'none');
    const mShift = rank((s) => s.shiftId);

    const instituteId = RequestContext.requireInstituteId();
    const lastRun = await this.db.resultRun.findFirst({ where: { examId, classId }, orderBy: { version: 'desc' } });
    const version = (lastRun?.version ?? 0) + 1;

    await this.db.$transaction(
      async (tx) => {
        await tx.resultSummary.deleteMany({ where: { examId, classId } });
        for (const { s, o } of items) {
          await tx.resultSummary.create({
            data: {
              instituteId,
              examId,
              academicYearId: exam.academicYearId,
              classId,
              sectionId: s.sectionId,
              shiftId: s.shiftId,
              groupId: s.groupId,
              studentId: s.studentId,
              roll: s.roll,
              totalObtained: o.result.totalObtained,
              totalFull: o.result.totalFull,
              percentage: o.result.percentage,
              gpa: o.result.gpa,
              gpaWithoutFourth: o.result.gpaWithoutFourth,
              letter: o.result.letter,
              passed: o.result.passed,
              failedSubjects: o.result.failedSubjects,
              missingMarks: o.result.missingMarks,
              meritClass: mClass.get(s.studentId),
              meritSection: mSection.get(s.studentId),
              meritGroup: mGroup.get(s.studentId),
              meritShift: mShift.get(s.studentId),
              workingDays: sectionDays.get(s.sectionId)?.size ?? 0,
              presentDays: present.get(s.studentId) ?? 0,
              remarks: o.result.remark,
              version,
              subjects: {
                create: o.subjects.map((x) => ({
                  instituteId,
                  subjectId: x.subjectId,
                  subjectCode: x.code,
                  subjectName: x.name,
                  serial: x.serial,
                  obtained: x.obtained,
                  fullMark: x.full,
                  percentage: x.percentage,
                  gp: x.gp,
                  letter: x.letter,
                  passed: x.passed,
                  isFourth: x.isFourth,
                  isMissing: x.missing,
                  parts: x.parts as never,
                })),
              },
            },
          });
        }
        await tx.resultRun.create({ data: { instituteId, examId, classId, version, studentCount: items.length, processedBy: RequestContext.get()?.userId } });
      },
      { timeout: 120_000 },
    );

    const passed = items.filter((x) => x.o.result.passed).length;
    const missing = items.reduce((n, x) => n + x.o.result.missingMarks, 0);
    await this.audit.log({ module: 'exam', entity: 'ResultRun', entityId: examId, action: 'CREATE', after: { classId, version, students: items.length, passed, missingSubjectMarks: missing } });
    return { version, students: items.length, passed, failed: items.length - passed, missingSubjectMarks: missing };
  }

  private async regularOutcomes(examId: string, classId: string, students: ExamStudent[], bands: GradeBand[]) {
    const examSubjects = await this.db.examSubject.findMany({ where: { examId, classId }, include: { configs: true }, orderBy: { serial: 'asc' } });
    if (!examSubjects.length) throw new BadRequestException('No subjects are configured for this class in this exam');
    const [subjects, codes, marks] = await Promise.all([
      this.db.subject.findMany({ where: { id: { in: examSubjects.map((e) => e.subjectId) } } }),
      this.db.shortCode.findMany(),
      this.db.mark.findMany({ where: { examId, examSubjectId: { in: examSubjects.map((e) => e.id) } } }),
    ]);
    const markOf = new Map(marks.map((m) => [`${m.studentId}|${m.examSubjectId}|${m.shortCodeId}`, m]));
    const out = new Map<string, { subjects: SubjectOutcome[]; result: StudentOutcome }>();
    for (const s of students) {
      const subs: SubjectOutcome[] = [];
      for (const es of examSubjects) {
        const subject = subjects.find((x) => x.id === es.subjectId)!;
        if (!appliesTo(subject, s)) continue;
        subs.push(
          subjectOutcome(
            {
              subjectId: subject.id,
              code: subject.code,
              name: subject.name,
              serial: es.serial,
              isFourth: s.fourthSubjectId === subject.id,
              parts: es.configs.map((c) => {
                const m = markOf.get(`${s.studentId}|${es.id}|${c.shortCodeId}`);
                return {
                  config: {
                    shortCodeId: c.shortCodeId,
                    code: codes.find((x) => x.id === c.shortCodeId)?.code ?? '',
                    total: num(c.totalMark),
                    pass: num(c.passMark),
                    acceptance: num(c.acceptance),
                  },
                  mark: m ? { obtained: m.obtained === null ? null : Number(m.obtained), absent: m.isAbsent } : undefined,
                };
              }),
            },
            bands,
          ),
        );
      }
      out.set(s.studentId, { subjects: subs, result: studentOutcome(subs, bands) });
    }
    return out;
  }

  private async grandFinalOutcomes(examId: string, classId: string, students: ExamStudent[], bands: GradeBand[]) {
    const weights = await this.db.grandFinalWeight.findMany({ where: { grandExamId: examId } });
    if (!weights.length) throw new BadRequestException('Set the Grand Final weights first');
    const sourceIds = weights.map((w) => w.sourceExamId);
    const processed = await this.db.resultSummary.groupBy({ by: ['examId'], where: { examId: { in: sourceIds }, classId }, _count: { _all: true } });
    const missingExams = sourceIds.filter((id) => !processed.some((p) => p.examId === id));
    if (missingExams.length) {
      const names = (await this.db.exam.findMany({ where: { id: { in: missingExams } } })).map((e) => e.name).join(', ');
      throw new BadRequestException(`Process these exams for this class first: ${names}`);
    }
    const sources = await this.db.resultSummary.findMany({ where: { examId: { in: sourceIds }, classId }, include: { subjects: true } });
    const weightOf = new Map(weights.map((w) => [w.sourceExamId, num(w.percent)]));
    const out = new Map<string, { subjects: SubjectOutcome[]; result: StudentOutcome }>();
    for (const s of students) {
      const mine = sources.filter((r) => r.studentId === s.studentId);
      if (!mine.length) continue;
      const bySubject = new Map<string, { base: { subjectId: string; code: string; name: string; serial: number; isFourth: boolean }; parts: Parameters<typeof grandFinalSubject>[1] }>();
      for (const r of mine) {
        for (const sub of r.subjects) {
          const entry = bySubject.get(sub.subjectId) ?? {
            base: { subjectId: sub.subjectId, code: sub.subjectCode, name: sub.subjectName, serial: sub.serial, isFourth: sub.isFourth },
            parts: [],
          };
          entry.parts.push({ percent: num(sub.percentage), weight: weightOf.get(r.examId) ?? 0, passed: sub.passed, missing: sub.isMissing, obtained: num(sub.obtained), full: num(sub.fullMark) });
          bySubject.set(sub.subjectId, entry);
        }
      }
      const subs = [...bySubject.values()].map((e) => grandFinalSubject(e.base, e.parts, bands)).sort((a, b) => a.serial - b.serial);
      out.set(s.studentId, { subjects: subs, result: studentOutcome(subs, bands) });
    }
    return out;
  }

  // ---------------------------------------------------------------- reading results

  private async studentInfo(ids: string[]) {
    const students = await this.db.student.findMany({ where: { id: { in: ids }, deletedAt: undefined }, select: { id: true, studentCode: true, name: true, guardianMobile: true } });
    return new Map(students.map((s) => [s.id, s]));
  }

  private async lookups(classId?: string) {
    const [sections, groups, shifts, classes] = await Promise.all([
      this.db.section.findMany({ where: classId ? { classId } : {} }),
      this.db.studyGroup.findMany(),
      this.db.shift.findMany(),
      this.db.classLevel.findMany(),
    ]);
    return {
      section: (id: string) => sections.find((s) => s.id === id)?.name ?? '',
      group: (id: string | null) => (id ? (groups.find((g) => g.id === id)?.name ?? '') : ''),
      shift: (id: string) => shifts.find((s) => s.id === id)?.name ?? '',
      cls: (id: string) => classes.find((c) => c.id === id)?.name ?? '',
    };
  }

  async results(examId: string, f: { classId: string; sectionId?: string; groupId?: string; shiftId?: string }) {
    const rows = await this.db.resultSummary.findMany({
      where: { examId, classId: f.classId, sectionId: f.sectionId, groupId: f.groupId, shiftId: f.shiftId },
      orderBy: [{ meritClass: 'asc' }],
      include: { subjects: { orderBy: { serial: 'asc' } } },
    });
    const info = await this.studentInfo(rows.map((r) => r.studentId));
    const l = await this.lookups(f.classId);
    return rows.map((r) => ({
      studentId: r.studentId,
      studentCode: info.get(r.studentId)?.studentCode ?? '',
      name: info.get(r.studentId)?.name ?? '',
      roll: r.roll,
      sectionId: r.sectionId,
      section: l.section(r.sectionId),
      group: l.group(r.groupId),
      shift: l.shift(r.shiftId),
      totalObtained: num(r.totalObtained),
      totalFull: num(r.totalFull),
      percentage: num(r.percentage),
      gpa: num(r.gpa),
      gpaWithoutFourth: num(r.gpaWithoutFourth),
      letter: r.letter,
      passed: r.passed,
      failedSubjects: r.failedSubjects,
      missingMarks: r.missingMarks,
      meritClass: r.meritClass,
      meritSection: r.meritSection,
      meritGroup: r.meritGroup,
      meritShift: r.meritShift,
      workingDays: r.workingDays,
      presentDays: r.presentDays,
      remarks: r.remarks,
      subjects: r.subjects.map((s) => ({
        subjectId: s.subjectId,
        code: s.subjectCode,
        name: s.subjectName,
        obtained: num(s.obtained),
        fullMark: num(s.fullMark),
        percentage: num(s.percentage),
        gp: num(s.gp),
        letter: s.letter,
        passed: s.passed,
        isFourth: s.isFourth,
        isMissing: s.isMissing,
        parts: s.parts,
      })),
    }));
  }

  /** One student's mark sheet. */
  async markSheet(examId: string, studentId: string) {
    const exam = await this.settings.exam(examId);
    const r = await this.db.resultSummary.findFirst({ where: { examId, studentId } });
    if (!r) throw new NotFoundException('No result for this student. Process the exam first.');
    const full = (await this.results(examId, { classId: r.classId, sectionId: r.sectionId })).find((x) => x.studentId === studentId)!;
    const l = await this.lookups(r.classId);
    const [published, sectionSize, classSize] = await Promise.all([
      this.settings.isPublished(examId, r.classId),
      this.db.resultSummary.count({ where: { examId, sectionId: r.sectionId } }),
      this.db.resultSummary.count({ where: { examId, classId: r.classId } }),
    ]);
    const institute = await this.db.institute.findFirst({ select: { name: true, nameBn: true, eiin: true, address: true } });
    return { institute, exam: { id: exam.id, name: exam.name }, className: l.cls(r.classId), published, sectionSize, classSize, ...full };
  }

  // ---------------------------------------------------------------- reports

  async report(examId: string, type: ExamReport, p: Record<string, string | undefined>): Promise<ReportTable> {
    const exam = await this.settings.exam(examId);
    const scale = await this.settings.gradeScale();
    const letters = scale.ranges.map((r) => r.letter);
    const classIds = p.classId ? [p.classId] : (await this.db.resultSummary.groupBy({ by: ['classId'], where: { examId } })).map((g) => g.classId);
    const l = await this.lookups();
    const title = (what: string) => `${exam.name}: ${what}${p.classId ? ` (${l.cls(p.classId)})` : ''}`;

    if (type === 'unassigned') {
      if (!p.classId) throw new BadRequestException('Choose a class');
      const rows = await this.marks.problems(examId, p.classId, p.sectionId);
      return {
        title: title('missing marks'),
        columns: [
          { key: 'section', label: 'Section' },
          { key: 'roll', label: 'Roll' },
          { key: 'studentCode', label: 'Student ID' },
          { key: 'name', label: 'Name' },
          { key: 'subject', label: 'Subject' },
          { key: 'part', label: 'Part' },
        ],
        rows,
      };
    }

    const all = (await Promise.all(classIds.map((classId) => this.results(examId, { classId, sectionId: p.sectionId, groupId: p.groupId, shiftId: p.shiftId }).then((rs) => rs.map((r) => ({ ...r, className: l.cls(classId) })))))).flat();
    const baseCols = [
      { key: 'className', label: 'Class' },
      { key: 'section', label: 'Section' },
      { key: 'roll', label: 'Roll' },
      { key: 'studentCode', label: 'Student ID' },
      { key: 'name', label: 'Name' },
    ];

    switch (type) {
      case 'results':
        return {
          title: title('results'),
          columns: [...baseCols, { key: 'group', label: 'Group' }, { key: 'totalObtained', label: 'Total' }, { key: 'gpa', label: 'GPA' }, { key: 'letter', label: 'Grade' }, { key: 'meritClass', label: 'Position' }, { key: 'status', label: 'Status' }],
          rows: all.sort((a, b) => a.className.localeCompare(b.className) || a.section.localeCompare(b.section) || a.roll - b.roll).map((r) => ({ ...r, status: r.passed ? 'Passed' : 'Failed' })),
        };
      case 'merit': {
        const scope = (p.scope ?? 'class') as 'class' | 'section' | 'group' | 'shift';
        const key = { class: 'meritClass', section: 'meritSection', group: 'meritGroup', shift: 'meritShift' }[scope] as 'meritClass';
        const scopeLabel = { class: 'class', section: 'section', group: 'group', shift: 'shift' }[scope];
        return {
          title: title(`merit list by ${scopeLabel}`),
          columns: [{ key: 'position', label: 'Position' }, ...baseCols, { key: 'group', label: 'Group' }, { key: 'shift', label: 'Shift' }, { key: 'gpa', label: 'GPA' }, { key: 'totalObtained', label: 'Total' }, { key: 'letter', label: 'Grade' }],
          rows: all
            .map((r) => ({ ...r, position: r[key] }))
            .sort((a, b) => a.className.localeCompare(b.className) || (scope === 'section' ? a.section.localeCompare(b.section) : 0) || (scope === 'group' ? a.group.localeCompare(b.group) : 0) || (scope === 'shift' ? a.shift.localeCompare(b.shift) : 0) || num(a.position) - num(b.position)),
        };
      }
      case 'failed':
        return {
          title: title('failed students'),
          columns: [...baseCols, { key: 'failedSubjects', label: 'Failed subjects' }, { key: 'failedList', label: 'Subjects' }, { key: 'missingMarks', label: 'Missing marks' }],
          rows: all.filter((r) => !r.passed).map((r) => ({ ...r, failedList: r.subjects.filter((s) => !s.passed && !s.isFourth).map((s) => s.name).join(', ') })),
        };
      case 'at-a-glance':
      case 'grading':
      case 'pass-fail': {
        const bySection = type !== 'at-a-glance' || Boolean(p.classId);
        const groups = new Map<string, typeof all>();
        for (const r of all) {
          const k = bySection ? `${r.className}|${r.section}` : r.className;
          groups.set(k, [...(groups.get(k) ?? []), r]);
        }
        const rows = [...groups.entries()].map(([k, rs]) => {
          const [className, section] = k.split('|');
          const passed = rs.filter((r) => r.passed).length;
          const counts = Object.fromEntries(letters.map((g) => [g, rs.filter((r) => r.letter === g).length]));
          return { className, section: section ?? '', total: rs.length, passed, failed: rs.length - passed, passRate: rs.length ? Math.round((passed / rs.length) * 1000) / 10 : 0, ...counts };
        });
        const cols = [{ key: 'className', label: 'Class' }, ...(bySection ? [{ key: 'section', label: 'Section' }] : []), { key: 'total', label: 'Students' }];
        if (type === 'pass-fail') {
          return { title: title('pass / fail summary'), columns: [...cols, { key: 'passed', label: 'Passed' }, { key: 'failed', label: 'Failed' }, { key: 'passRate', label: 'Pass %' }], rows };
        }
        return {
          title: title(type === 'grading' ? 'grading summary' : 'result at a glance'),
          columns: [...cols, ...(type === 'at-a-glance' ? [{ key: 'passed', label: 'Passed' }, { key: 'failed', label: 'Failed' }, { key: 'passRate', label: 'Pass %' }] : []), ...letters.map((g) => ({ key: g, label: g }))],
          rows,
        };
      }
      case 'subject-grading': {
        const bySubject = new Map<string, { name: string; rows: { letter: string; passed: boolean }[] }>();
        for (const r of all) {
          for (const s of r.subjects) {
            const e = bySubject.get(s.code) ?? { name: `${s.code} ${s.name}`, rows: [] };
            e.rows.push({ letter: s.letter, passed: s.passed });
            bySubject.set(s.code, e);
          }
        }
        return {
          title: title('subject-wise grading'),
          columns: [{ key: 'subject', label: 'Subject' }, { key: 'total', label: 'Students' }, { key: 'passed', label: 'Passed' }, { key: 'failed', label: 'Failed' }, ...letters.map((g) => ({ key: g, label: g }))],
          rows: [...bySubject.values()].map((e) => ({
            subject: e.name,
            total: e.rows.length,
            passed: e.rows.filter((x) => x.passed).length,
            failed: e.rows.filter((x) => !x.passed).length,
            ...Object.fromEntries(letters.map((g) => [g, e.rows.filter((x) => x.letter === g).length])),
          })),
        };
      }
      case 'tabulation': {
        if (!p.classId) throw new BadRequestException('Choose a class');
        const subjectCols = new Map<string, string>();
        all.forEach((r) => r.subjects.forEach((s) => subjectCols.set(s.code, s.name)));
        const codes = [...subjectCols.keys()];
        return {
          title: title('tabulation sheet'),
          columns: [
            ...baseCols.slice(1),
            ...codes.flatMap((c) => [{ key: `${c}_m`, label: `${subjectCols.get(c)} (marks)` }, { key: `${c}_g`, label: `${subjectCols.get(c)} (grade)` }]),
            { key: 'totalObtained', label: 'Total' },
            { key: 'gpa', label: 'GPA' },
            { key: 'letter', label: 'Grade' },
            { key: 'meritSection', label: 'Position' },
          ],
          rows: all
            .sort((a, b) => a.section.localeCompare(b.section) || a.roll - b.roll)
            .map((r) => ({
              ...r,
              ...Object.fromEntries(r.subjects.flatMap((s) => [[`${s.code}_m`, s.obtained], [`${s.code}_g`, `${s.letter}${s.isFourth ? ' (4th)' : ''}`]])),
            })),
        };
      }
      default:
        throw new BadRequestException('Unknown report');
    }
  }

  /** GPA rank among a list of students, for merit-based promotion. */
  async rankFor(examId: string, studentIds: string[]): Promise<Map<string, number>> {
    const rows = await this.db.resultSummary.findMany({ where: { examId, studentId: { in: studentIds } } });
    return meritPositions(rows.map((r) => ({ key: r.studentId, passed: r.passed, gpa: num(r.gpa), total: num(r.totalObtained), roll: r.roll })));
  }
}
