import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma, type MigrationRun } from '@prisma/client';
import ExcelJS from 'exceljs';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { buildWorkbook, parseSpreadsheet, type ParsedSheet } from '../../common/excel/excel';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { JobRegistry } from '../jobs/job-registry';
import { JobsService } from '../jobs/jobs.service';
import { ENTITY_BY_KEY, MIGRATION_ENTITIES, suggestMapping, type EntityDef, type Lookups } from './migration-entities';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const MIGRATION_JOB = 'migration.commit';
export const MIGRATION_MAX_BYTES = 10 * 1024 * 1024;
const MAX_ERRORS_STORED = 500;

export interface RowIssue {
  row: number;
  field: string;
  message: string;
}

interface CheckedRow {
  rowNumber: number;
  legacyId: string;
  data?: Record<string, any>;
  issues: RowIssue[];
}

interface Outcome {
  rowNumber: number;
  legacyId: string;
  status: 'created' | 'updated' | 'skipped' | 'failed';
  message?: string;
}

@Injectable()
export class MigrationService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly jobs: JobsService,
    private readonly registry: JobRegistry,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.registry.register(MIGRATION_JOB, async (job, ctx) => {
      const { runId } = job.payload as { runId: string };
      try {
        return await this.runCommit(runId, (p) => ctx.progress(p));
      } catch (err) {
        await this.prisma.db.migrationRun.update({
          where: { id: runId },
          data: { status: 'FAILED', errors: [{ row: 0, field: '', message: (err as Error).message }] },
        });
        throw err;
      }
    });
  }

  entity(key: string): EntityDef {
    const def = ENTITY_BY_KEY.get(key);
    if (!def) throw new NotFoundException(`Unknown migration entity: ${key}`);
    return def;
  }

  /** Every entity with its columns, prerequisites and latest runs, in import order. */
  async overview() {
    const runs = await this.prisma.db.migrationRun.findMany({ orderBy: { createdAt: 'desc' } });
    const committed = new Set(runs.filter((r) => r.status === 'COMMITTED').map((r) => r.entity));
    return MIGRATION_ENTITIES.map((e) => ({
      key: e.key,
      label: e.label,
      order: e.order,
      requires: e.requires,
      columns: e.columns,
      ready: e.requires.every((r) => committed.has(r)),
      missing: e.requires.filter((r) => !committed.has(r)),
      committed: committed.has(e.key),
      lastRun: runs.find((r) => r.entity === e.key) ? this.present(runs.find((r) => r.entity === e.key)!) : null,
    }));
  }

  async template(key: string): Promise<Buffer> {
    const def = this.entity(key);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(def.label);
    ws.addRow(def.columns.map((c) => c.key));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    def.columns.forEach((c, i) => {
      ws.getColumn(i + 1).width = Math.max(14, c.key.length + 4);
      ws.getColumn(i + 1).numFmt = '@';
    });
    const help = wb.addWorksheet('Columns');
    help.addRow(['Column', 'Description', 'Required', 'Notes']).font = { bold: true };
    for (const c of def.columns) help.addRow([c.key, c.label, c.required ? 'Yes' : '', c.hint ?? '']);
    [18, 28, 10, 50].forEach((w, i) => (help.getColumn(i + 1).width = w));
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  // ------------------------------------------------------------------ wizard steps

  /** Step 1: store the file and suggest a column mapping. */
  async upload(key: string, file: Express.Multer.File | undefined) {
    const def = this.entity(key);
    if (!file) throw new BadRequestException('Choose an .xlsx or .csv file');
    if (file.size > MIGRATION_MAX_BYTES) throw new BadRequestException('The file must be 10 MB or smaller');
    const sheet = await parseSpreadsheet(file.buffer, file.originalname);
    if (!sheet.rows.length) throw new BadRequestException('The file has no data rows');

    const ext = /\.csv$/i.test(file.originalname) ? 'csv' : 'xlsx';
    const fileKey = await this.storage.save(`migrations/${RequestContext.requireInstituteId()}`, file.buffer, ext);
    const run = await this.prisma.db.migrationRun.create({
      data: {
        instituteId: RequestContext.requireInstituteId(),
        entity: def.key,
        fileKey,
        fileName: file.originalname.slice(0, 200),
        headers: sheet.headers,
        totalRows: sheet.rows.length,
        mapping: suggestMapping(def, sheet.headers),
        createdBy: RequestContext.get()?.userId,
      },
    });
    return { run: this.present(run), sample: sheet.rows.slice(0, 5).map((r) => r.values) };
  }

  /** Step 2: save the mapping and check every row. Nothing is written to school data. */
  async validate(runId: string, mapping: Record<string, string | null>) {
    const run = await this.getRun(runId);
    if (run.status === 'COMMITTING' || run.status === 'COMMITTED') {
      throw new ConflictException('This file has already been imported. Upload it again to re-import.');
    }
    const def = this.entity(run.entity);
    await this.assertReady(def);

    const headers = run.headers as string[];
    for (const [col, header] of Object.entries(mapping)) {
      if (header && !headers.includes(header)) throw new BadRequestException(`Column "${header}" is not in the file`);
      if (!def.columns.some((c) => c.key === col)) throw new BadRequestException(`Unknown field: ${col}`);
    }
    const missing = def.columns.filter((c) => c.required && !mapping[c.key]).map((c) => c.label);
    if (missing.length) throw new BadRequestException(`Map these required fields: ${missing.join(', ')}`);

    const checked = await this.check(def, await this.loadSheet(run), mapping);
    const issues = checked.flatMap((r) => r.issues);
    const errorRows = checked.filter((r) => r.issues.length).length;
    const updated = await this.prisma.db.migrationRun.update({
      where: { id: runId },
      data: {
        mapping,
        status: 'VALIDATED',
        validRows: checked.length - errorRows,
        errorRows,
        errors: issues.slice(0, MAX_ERRORS_STORED) as unknown as Prisma.InputJsonValue,
      },
    });
    return { run: this.present(updated), issues: issues.slice(0, 200) };
  }

  /** Step 3: import the valid rows in the background. */
  async commit(runId: string) {
    const run = await this.getRun(runId);
    if (run.status !== 'VALIDATED') throw new BadRequestException('Check the file before importing it');
    if (!run.validRows) throw new BadRequestException('There are no valid rows to import');
    await this.assertReady(this.entity(run.entity));

    // Claim the run so a double click cannot start two imports.
    const { count } = await this.prisma.db.migrationRun.updateMany({
      where: { id: runId, status: 'VALIDATED' },
      data: { status: 'COMMITTING' },
    });
    if (!count) throw new ConflictException('This import has already started');
    const job = await this.jobs.enqueue(MIGRATION_JOB, { runId }, { title: `Data migration: ${this.entity(run.entity).label}` });
    await this.prisma.db.migrationRun.update({ where: { id: runId }, data: { jobId: job.id } });
    return { job, run: this.present(await this.getRun(runId)) };
  }

  async list(entity?: string) {
    const runs = await this.prisma.db.migrationRun.findMany({
      where: entity ? { entity } : {},
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return runs.map((r) => this.present(r));
  }

  async get(runId: string) {
    const run = await this.getRun(runId);
    return { ...this.present(run), issues: (run.errors as RowIssue[] | null) ?? [] };
  }

  /** Report: the stored outcome file after import, or a fresh validation report before it. */
  async report(runId: string): Promise<{ buffer: Buffer; name: string } | { key: string; name: string }> {
    const run = await this.getRun(runId);
    const name = `migration-${run.entity}-report.xlsx`;
    if (run.reportKey) return { key: run.reportKey, name };
    const issues = (run.errors as RowIssue[] | null) ?? [];
    const buffer = await buildWorkbook<RowIssue>(
      'Errors',
      [
        { header: 'Row', width: 8, value: (i) => i.row },
        { header: 'Field', width: 22, value: (i) => i.field },
        { header: 'Problem', width: 70, value: (i) => i.message },
      ],
      issues,
      { title: `${run.fileName}: ${run.validRows} valid, ${run.errorRows} with errors` },
    );
    return { buffer, name };
  }

  // ------------------------------------------------------------------ internals

  private async runCommit(runId: string, progress: (p: number) => Promise<void>) {
    const run = await this.getRun(runId);
    const def = this.entity(run.entity);
    // Re-check against current data: things may have changed since validation.
    const checked = await this.check(def, await this.loadSheet(run), run.mapping as Record<string, string | null>);
    const outcomes: Outcome[] = [];
    let created = 0;
    let updated = 0;

    const sectionInfo =
      def.key === 'students'
        ? new Map((await this.prisma.db.section.findMany({ select: { id: true, classId: true, shiftId: true } })).map((s) => [s.id, s]))
        : new Map();

    for (let i = 0; i < checked.length; i++) {
      const row = checked[i];
      if (row.issues.length) {
        outcomes.push({ rowNumber: row.rowNumber, legacyId: row.legacyId, status: 'skipped', message: row.issues.map((x) => `${x.field}: ${x.message}`).join('; ') });
        continue;
      }
      try {
        const result = await this.prisma.db.$transaction((tx) =>
          def.key === 'students' ? this.upsertStudent(tx, row, sectionInfo) : this.upsertSimple(tx, def, row),
        );
        if (result === 'created') created++;
        else updated++;
        outcomes.push({ rowNumber: row.rowNumber, legacyId: row.legacyId, status: result });
      } catch (err) {
        outcomes.push({ rowNumber: row.rowNumber, legacyId: row.legacyId, status: 'failed', message: friendlyError(err) });
      }
      if (i % 20 === 0) await progress((i / checked.length) * 95);
    }

    const buffer = await buildWorkbook<Outcome>(
      'Report',
      [
        { header: 'Row', width: 8, value: (o) => o.rowNumber },
        { header: 'Legacy ID', width: 18, value: (o) => o.legacyId },
        { header: 'Result', width: 12, value: (o) => o.status },
        { header: 'Details', width: 80, value: (o) => o.message },
      ],
      outcomes,
      { title: `${run.fileName}: ${created} created, ${updated} updated, ${outcomes.length - created - updated} not imported` },
    );
    const reportKey = await this.storage.save(`migrations/${run.instituteId}`, buffer, 'xlsx');
    const problems: RowIssue[] = outcomes
      .filter((o) => o.status === 'failed' || o.status === 'skipped')
      .map((o) => ({ row: o.rowNumber, field: o.status, message: o.message ?? '' }));

    await this.prisma.db.migrationRun.update({
      where: { id: runId },
      data: {
        status: 'COMMITTED',
        createdCount: created,
        updatedCount: updated,
        errorRows: problems.length,
        errors: problems.slice(0, MAX_ERRORS_STORED) as unknown as Prisma.InputJsonValue,
        reportKey,
      },
    });
    await this.audit.log({
      module: 'migration',
      entity: def.model,
      action: 'CREATE',
      after: { entity: def.key, file: run.fileName, created, updated, notImported: problems.length },
    });
    return {
      result: { created, updated, notImported: problems.length },
      file: { buffer, name: `migration-${def.key}-report.xlsx`, extension: 'xlsx' },
    };
  }

  /** Validates every row (schema, references, duplicates, entity rules). */
  private async check(def: EntityDef, sheet: ParsedSheet, mapping: Record<string, string | null>): Promise<CheckedRow[]> {
    const lookups = await this.lookups();
    const seenLegacy = new Map<string, number>();
    const rows: CheckedRow[] = sheet.rows.map(({ rowNumber, values }) => {
      const raw: Record<string, string> = {};
      for (const col of def.columns) raw[col.key] = mapping[col.key] ? (values[mapping[col.key]!] ?? '') : '';
      const issues: RowIssue[] = [];
      const parsed = def.schema.safeParse(raw);
      let data: Record<string, any> | undefined;
      if (!parsed.success) {
        for (const i of parsed.error.issues) issues.push({ row: rowNumber, field: String(i.path[0] ?? ''), message: i.message });
      } else {
        try {
          data = def.toData(parsed.data, lookups);
        } catch (err) {
          issues.push({ row: rowNumber, field: 'reference', message: (err as Error).message });
        }
      }
      const legacyId = raw.legacy_id?.trim() ?? '';
      if (legacyId) {
        const first = seenLegacy.get(legacyId);
        if (first) issues.push({ row: rowNumber, field: 'legacy_id', message: `Duplicate of row ${first}` });
        else seenLegacy.set(legacyId, rowNumber);
      }
      return { rowNumber, legacyId, data, issues };
    });
    if (def.key === 'students') await this.checkStudents(rows);
    return rows;
  }

  /** Student IDs and rolls must not clash with other students (in the file or already saved). */
  private async checkStudents(rows: CheckedRow[]) {
    const ok = rows.filter((r) => r.data);
    const legacyIds = ok.map((r) => r.legacyId);
    const codes = ok.map((r) => r.data!.student.studentCode as string);
    const [codeOwners, existingByLegacy] = await Promise.all([
      this.prisma.db.student.findMany({ where: { studentCode: { in: codes } }, select: { id: true, studentCode: true, legacyId: true } }),
      this.prisma.db.student.findMany({ where: { legacyId: { in: legacyIds } }, select: { id: true, legacyId: true } }),
    ]);
    const ownIds = new Set(existingByLegacy.map((s) => s.id));
    const legacyOfCode = new Map(codeOwners.map((s) => [s.studentCode, s.legacyId]));

    const yearIds = [...new Set(ok.map((r) => r.data!.enrollment.academicYearId as string))];
    const taken = await this.prisma.db.studentEnrollment.findMany({
      where: { academicYearId: { in: yearIds }, student: { deletedAt: null }, studentId: { notIn: [...ownIds] } },
      select: { academicYearId: true, sectionId: true, roll: true },
    });
    const takenKeys = new Set(taken.map((t) => `${t.academicYearId}|${t.sectionId}|${t.roll}`));

    const seenCode = new Map<string, number>();
    const seenRoll = new Map<string, number>();
    for (const r of ok) {
      const code = r.data!.student.studentCode as string;
      const owner = legacyOfCode.get(code);
      if (owner !== undefined && owner !== r.legacyId) {
        r.issues.push({ row: r.rowNumber, field: 'student_id', message: `Student ID ${code} already belongs to another student` });
      }
      const firstCode = seenCode.get(code);
      if (firstCode) r.issues.push({ row: r.rowNumber, field: 'student_id', message: `Repeated (row ${firstCode})` });
      else seenCode.set(code, r.rowNumber);

      const e = r.data!.enrollment;
      const key = `${e.academicYearId}|${e.sectionId}|${e.roll}`;
      if (takenKeys.has(key)) r.issues.push({ row: r.rowNumber, field: 'roll', message: `Roll ${e.roll} is already taken in that section` });
      const firstRoll = seenRoll.get(key);
      if (firstRoll) r.issues.push({ row: r.rowNumber, field: 'roll', message: `Same roll and section as row ${firstRoll}` });
      else seenRoll.set(key, r.rowNumber);
    }
  }

  /**
   * Upsert by legacy id. A record created by hand (no legacy id) with the same natural key
   * (e.g. class name) is adopted instead of duplicated.
   */
  private async upsertSimple(tx: any, def: EntityDef, row: CheckedRow): Promise<'created' | 'updated'> {
    const delegate = tx[def.model];
    const data = row.data!;
    let existing = await delegate.findFirst({ where: { legacyId: row.legacyId, deletedAt: undefined } });
    if (!existing) {
      existing = await delegate.findFirst({ where: naturalKey(def.model, data) });
      if (existing?.legacyId && existing.legacyId !== row.legacyId) {
        throw new Error(`Matches an existing record already linked to legacy id ${existing.legacyId}`);
      }
    }
    if (existing) {
      await delegate.update({ where: { id: existing.id }, data: { ...data, legacyId: row.legacyId, deletedAt: null } });
      return 'updated';
    }
    await delegate.create({ data: { ...data, legacyId: row.legacyId, instituteId: RequestContext.requireInstituteId() } });
    return 'created';
  }

  private async upsertStudent(tx: any, row: CheckedRow, sections: Map<string, { classId: string; shiftId: string }>): Promise<'created' | 'updated'> {
    const { student, enrollment } = row.data!;
    const instituteId = RequestContext.requireInstituteId();
    const section = sections.get(enrollment.sectionId);
    if (!section) throw new Error('Section not found');

    let existing = await tx.student.findFirst({ where: { legacyId: row.legacyId, deletedAt: undefined } });
    existing ??= await tx.student.findFirst({ where: { studentCode: student.studentCode, legacyId: null } });
    const saved = existing
      ? await tx.student.update({ where: { id: existing.id }, data: { ...student, legacyId: row.legacyId, deletedAt: null } })
      : await tx.student.create({ data: { ...student, legacyId: row.legacyId, instituteId } });

    const enrollData = {
      classId: section.classId,
      shiftId: section.shiftId,
      sectionId: enrollment.sectionId,
      groupId: enrollment.groupId,
      categoryId: enrollment.categoryId,
      roll: enrollment.roll,
      registrationNo: enrollment.registrationNo,
      deletedAt: null,
    };
    const current = await tx.studentEnrollment.findFirst({
      where: { studentId: saved.id, academicYearId: enrollment.academicYearId, deletedAt: undefined },
    });
    if (current) await tx.studentEnrollment.update({ where: { id: current.id }, data: enrollData });
    else {
      await tx.studentEnrollment.create({
        data: { ...enrollData, instituteId, studentId: saved.id, academicYearId: enrollment.academicYearId, legacyId: `${row.legacyId}:${enrollment.academicYearId}` },
      });
    }
    return existing ? 'updated' : 'created';
  }

  private async lookups(): Promise<Lookups> {
    const db = this.prisma.db as any;
    const load = async (model: string) =>
      new Map<string, string>(
        ((await db[model].findMany({ where: { legacyId: { not: null } }, select: { id: true, legacyId: true } })) as { id: string; legacyId: string }[]).map(
          (r) => [r.legacyId, r.id],
        ),
      );
    const [academicYear, classLevel, shift, section, studyGroup, studentCategory] = await Promise.all(
      ['academicYear', 'classLevel', 'shift', 'section', 'studyGroup', 'studentCategory'].map(load),
    );
    return { academicYear, classLevel, shift, section, studyGroup, studentCategory };
  }

  private async assertReady(def: EntityDef) {
    const done = await this.prisma.db.migrationRun.findMany({
      where: { entity: { in: def.requires }, status: 'COMMITTED' },
      select: { entity: true },
    });
    const missing = def.requires.filter((r) => !done.some((d) => d.entity === r));
    if (missing.length) {
      const labels = missing.map((m) => ENTITY_BY_KEY.get(m)?.label ?? m).join(', ');
      throw new BadRequestException(`Import these first: ${labels}`);
    }
  }

  private async loadSheet(run: MigrationRun): Promise<ParsedSheet> {
    const chunks: Buffer[] = [];
    for await (const chunk of this.storage.open(run.fileKey)) chunks.push(chunk as Buffer);
    return parseSpreadsheet(Buffer.concat(chunks), run.fileName);
  }

  private async getRun(id: string): Promise<MigrationRun> {
    const run = await this.prisma.db.migrationRun.findFirst({ where: { id } });
    if (!run) throw new NotFoundException('Migration run not found');
    return run;
  }

  private present(run: MigrationRun) {
    const { fileKey: _f, reportKey, errors: _e, ...rest } = run;
    return { ...rest, hasReport: Boolean(reportKey) || run.status === 'VALIDATED' };
  }
}

function naturalKey(model: string, d: Record<string, any>): Record<string, any> {
  switch (model) {
    case 'section':
      return { classId: d.classId, shiftId: d.shiftId, name: d.name };
    case 'subject':
      return { classId: d.classId, groupId: d.groupId, code: d.code };
    default:
      return { name: d.name };
  }
}

function friendlyError(err: unknown): string {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const fields = ((err.meta?.target as string[]) ?? []).filter((f) => !/institute/i.test(f)).join(', ');
    return `Conflicts with an existing record (${fields || 'unique value'})`;
  }
  return err instanceof Error ? err.message : String(err);
}
