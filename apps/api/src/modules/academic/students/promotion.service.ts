import { BadRequestException, Injectable } from '@nestjs/common';
import type { promoteSchema } from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../../common/audit/audit.service';
import { parseSpreadsheet } from '../../../common/excel/excel';
import { RequestContext } from '../../../common/context/request-context';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { meritPositions } from '../../exam/grading';
import { StudentsService } from './students.service';

type PromoteInput = z.output<typeof promoteSchema>;

export interface PromotionPlanRow {
  studentId: string;
  studentCode: string;
  name: string;
  fromClass: string;
  fromRoll: number | null;
  toRoll: number | null;
  errors: string[];
}

/**
 * Moves students into a class/section for a new academic year. The old enrollment is kept
 * (marked PROMOTED) so class history stays complete.
 */
@Injectable()
export class PromotionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentsService,
    private readonly audit: AuditService,
  ) {}

  /** Works out and validates every move. Nothing is saved. */
  async plan(input: PromoteInput): Promise<{ rows: PromotionPlanRow[]; errorCount: number }> {
    const db = this.prisma.db;
    const fromYear = await db.academicYear.findFirst({ where: { id: input.fromYearId } });
    if (!fromYear) throw new BadRequestException('From year not found');
    const target = await this.students.resolvePlacement({
      academicYearId: input.toYearId,
      sectionId: input.toSectionId,
      groupId: input.toGroupId ?? null,
    });

    const ids = input.students.map((s) => s.studentId);
    const [fromEnrollments, alreadyThere, takenRolls] = await Promise.all([
      db.studentEnrollment.findMany({
        where: { studentId: { in: ids }, academicYearId: input.fromYearId, student: { deletedAt: null } },
        include: { student: true, class: true },
      }),
      db.studentEnrollment.findMany({
        where: { studentId: { in: ids }, academicYearId: input.toYearId },
        include: { class: true, section: true },
      }),
      db.studentEnrollment.findMany({
        where: {
          academicYearId: input.toYearId,
          sectionId: input.toSectionId,
          student: { deletedAt: null },
          studentId: { notIn: ids },
        },
        select: { roll: true },
      }),
    ]);
    const fromById = new Map(fromEnrollments.map((e) => [e.studentId, e]));
    const thereById = new Map(alreadyThere.map((e) => [e.studentId, e]));
    const taken = new Set(takenRolls.map((r) => r.roll));
    const used = new Map<number, string>();
    // MERIT: rank the selected students by their result in the chosen exam (no result = last).
    let meritRank = new Map<string, number>();
    if (input.rollMode === 'MERIT') {
      const results = await db.resultSummary.findMany({ where: { examId: input.meritExamId!, studentId: { in: ids } } });
      if (!results.length) throw new BadRequestException('No results found for that exam. Process it first.');
      meritRank = meritPositions(results.map((r) => ({ key: r.studentId, passed: r.passed, gpa: Number(r.gpa), total: Number(r.totalObtained), roll: r.roll })));
      const unranked = ids.filter((id) => !meritRank.has(id)).sort((a, b) => (fromById.get(a)?.roll ?? 0) - (fromById.get(b)?.roll ?? 0));
      unranked.forEach((id, i) => meritRank.set(id, results.length + i + 1));
    }

    const rows = input.students.map((s, i): PromotionPlanRow => {
      const from = fromById.get(s.studentId);
      const errors: string[] = [];
      if (!from) errors.push('Not enrolled in the selected year');
      const existing = thereById.get(s.studentId);
      if (existing) errors.push(`Already in ${existing.class.name} ${existing.section.name} for that year`);
      if (from && from.class.numericValue > target.classNumber) errors.push('Target class is lower than the current class');

      const toRoll =
        input.rollMode === 'KEEP' ? (from?.roll ?? null) : input.rollMode === 'SEQUENTIAL' ? i + 1 : input.rollMode === 'MERIT' ? (meritRank.get(s.studentId) ?? null) : (s.roll ?? null);
      if (toRoll !== null) {
        if (taken.has(toRoll)) errors.push(`Roll ${toRoll} is already taken in the target section`);
        const other = used.get(toRoll);
        if (other) errors.push(`Roll ${toRoll} is also given to ${other}`);
        else used.set(toRoll, from?.student.name ?? s.studentId);
      }
      return {
        studentId: s.studentId,
        studentCode: from?.student.studentCode ?? '',
        name: from?.student.name ?? '',
        fromClass: from ? from.class.name : '',
        fromRoll: from?.roll ?? null,
        toRoll,
        errors,
      };
    });
    return { rows, errorCount: rows.filter((r) => r.errors.length).length };
  }

  /** Promotes all students, or none if any move is invalid. */
  async promote(input: PromoteInput, type: 'GENERAL' | 'EXCEL' = 'GENERAL') {
    const { rows, errorCount } = await this.plan(input);
    if (errorCount) {
      throw new BadRequestException({ statusCode: 400, message: `${errorCount} student(s) cannot be promoted`, rows });
    }
    const target = await this.students.resolvePlacement({
      academicYearId: input.toYearId,
      sectionId: input.toSectionId,
      groupId: input.toGroupId ?? null,
    });
    const instituteId = RequestContext.requireInstituteId();

    await this.prisma.db.$transaction(
      async (tx) => {
        for (const row of rows) {
          const from = await tx.studentEnrollment.findFirstOrThrow({
            where: { studentId: row.studentId, academicYearId: input.fromYearId },
          });
          await tx.studentEnrollment.create({
            data: {
              instituteId,
              studentId: row.studentId,
              academicYearId: target.academicYearId,
              classId: target.classId,
              shiftId: target.shiftId,
              sectionId: target.sectionId,
              groupId: target.groupId ?? from.groupId,
              categoryId: from.categoryId,
              roll: row.toRoll!,
              registrationNo: from.registrationNo,
            },
          });
          await tx.studentEnrollment.update({ where: { id: from.id }, data: { status: 'PROMOTED' } });
        }
      },
      { timeout: 60_000 },
    );

    await this.audit.log({
      module: 'students',
      entity: 'Promotion',
      action: 'CREATE',
      after: { type, fromYearId: input.fromYearId, toYearId: input.toYearId, toSectionId: input.toSectionId, count: rows.length, students: rows.map((r) => r.studentCode) },
    });
    return { count: rows.length };
  }

  /**
   * Excel promotion: the file lists Student ID and New Roll; the target year/section comes from
   * the page. Returns the plan; saves only when `commit` is true.
   */
  async fromExcel(file: Express.Multer.File | undefined, base: Omit<PromoteInput, 'students' | 'rollMode'>, commit: boolean) {
    if (!file) throw new BadRequestException('Choose an Excel file');
    const sheet = await parseSpreadsheet(file.buffer, file.originalname, 1000);
    const find = (...names: string[]) => sheet.headers.find((h) => names.includes(h.toLowerCase().replace(/[^a-z]/g, '')));
    const idCol = find('studentid', 'id', 'studentcode');
    const rollCol = find('newroll', 'roll');
    if (!idCol || !rollCol) throw new BadRequestException('The file needs "Student ID" and "New Roll" columns');

    const codes = sheet.rows.map((r) => r.values[idCol]);
    const found = await this.prisma.db.student.findMany({ where: { studentCode: { in: codes } }, select: { id: true, studentCode: true } });
    const byCode = new Map(found.map((s) => [s.studentCode, s.id]));
    const unknown = sheet.rows.filter((r) => !byCode.has(r.values[idCol]));
    if (unknown.length) {
      throw new BadRequestException(
        `Unknown student ID(s) on row(s) ${unknown.slice(0, 10).map((r) => `${r.rowNumber} (${r.values[idCol] || 'empty'})`).join(', ')}`,
      );
    }
    const badRoll = sheet.rows.find((r) => !/^\d+$/.test(r.values[rollCol]));
    if (badRoll) throw new BadRequestException(`Row ${badRoll.rowNumber}: "New Roll" must be a number`);

    const input: PromoteInput = {
      ...base,
      rollMode: 'CUSTOM',
      students: sheet.rows.map((r) => ({ studentId: byCode.get(r.values[idCol])!, roll: Number(r.values[rollCol]) })),
    };
    return commit ? this.promote(input, 'EXCEL') : this.plan(input);
  }
}
