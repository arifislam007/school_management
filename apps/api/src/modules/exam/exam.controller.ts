import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  admitSettingsSchema,
  EXAM_REPORTS,
  examConfigSchema,
  examRoutineSchema,
  examSchema,
  fourthSubjectSaveSchema,
  gradeScaleSchema,
  marksSaveSchema,
  processSchema,
  publishSchema,
  shortCodeSchema,
  specialExamSchema,
  specialMarksSchema,
  weightsSchema,
  type AuthUser,
} from '@school/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { examPdfSchema, type ExamPdfInput } from '@school/shared';
import { CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { ApiZodBody, ZodPipe } from '../../common/validation/zod';
import { JobsService } from '../jobs/jobs.service';
import { ExamSettingsService } from './exam-settings.service';
import { MarksService } from './marks.service';
import { EXAM_PDF_JOB, ExamPdfService } from './exam-pdf.service';
import { EXAM_REPORT_JOB, ResultService } from './result.service';
import { SpecialExamService } from './special-exam.service';

const uuid = z.string().uuid();
const classQuery = z.object({ classId: uuid });
const gridQuery = z.object({ sectionId: uuid, subjectId: uuid });
const yearSectionQuery = z.object({ academicYearId: uuid, sectionId: uuid });
const resultQuery = z.object({ classId: uuid, sectionId: uuid.optional(), groupId: uuid.optional(), shiftId: uuid.optional() });
const reportParams = z.object({
  classId: uuid.optional(),
  sectionId: uuid.optional(),
  groupId: uuid.optional(),
  shiftId: uuid.optional(),
  scope: z.enum(['class', 'section', 'group', 'shift']).optional(),
});
const copySchema = z.object({ fromClassId: uuid, toClassIds: z.array(uuid).min(1).max(20) });
const exportSchema = z.object({ report: z.enum(EXAM_REPORTS), params: reportParams.default({}) });

@ApiTags('Exams')
@ApiBearerAuth()
@Controller('exams')
export class ExamController {
  constructor(
    private readonly settings: ExamSettingsService,
    private readonly marks: MarksService,
    private readonly results: ResultService,
    private readonly jobs: JobsService,
    private readonly pdfs: ExamPdfService,
  ) {}

  // ---------------------------------------------------------------- short codes & grade scale (before :id routes)

  @Get('short-codes')
  @RequirePermissions('exam:view')
  shortCodes() {
    return this.settings.shortCodes();
  }
  @Post('short-codes')
  @RequirePermissions('exam:create')
  createShortCode(@Body(new ZodPipe(shortCodeSchema)) body: z.output<typeof shortCodeSchema>) {
    return this.settings.saveShortCode(body);
  }
  @Patch('short-codes/:id')
  @RequirePermissions('exam:update')
  updateShortCode(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(shortCodeSchema)) body: z.output<typeof shortCodeSchema>) {
    return this.settings.saveShortCode(body, id);
  }
  @Delete('short-codes/:id')
  @HttpCode(204)
  @RequirePermissions('exam:delete')
  removeShortCode(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.removeShortCode(id);
  }

  @Get('grade-scale')
  @RequirePermissions('exam:view')
  gradeScale() {
    return this.settings.gradeScale();
  }
  @Put('grade-scale')
  @RequirePermissions('exam:update')
  @ApiZodBody(gradeScaleSchema)
  saveGradeScale(@Body(new ZodPipe(gradeScaleSchema)) body: z.output<typeof gradeScaleSchema>) {
    return this.settings.saveGradeScale(body);
  }

  @Get('fourth-subjects')
  @RequirePermissions('exam:view')
  fourthSubjects(@Query(new ZodPipe(yearSectionQuery)) q: z.infer<typeof yearSectionQuery>) {
    return this.settings.fourthSubjects(q.academicYearId, q.sectionId);
  }
  @Put('fourth-subjects')
  @RequirePermissions('exam:update')
  @ApiZodBody(fourthSubjectSaveSchema)
  saveFourthSubjects(@Body(new ZodPipe(fourthSubjectSaveSchema)) body: z.output<typeof fourthSubjectSaveSchema>) {
    return this.settings.saveFourthSubjects(body);
  }
  @Post('fourth-subjects/import')
  @RequirePermissions('exam:update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  importFourth(@UploadedFile() file: Express.Multer.File | undefined, @Body(new ZodPipe(z.object({ academicYearId: uuid }))) body: { academicYearId: string }) {
    return this.settings.importFourthSubjects(body.academicYearId, file);
  }

  /** Result cards / tabulation for many students: built in the background, then in My downloads. */
  @Post('pdf/export')
  @RequirePermissions('exam:export')
  @ApiZodBody(examPdfSchema)
  exportPdf(@Body(new ZodPipe(examPdfSchema)) body: ExamPdfInput) {
    const what = { 'result-cards': 'Result cards', tabulation: 'Tabulation sheet', 'admit-cards': 'Admit cards' }[body.kind];
    return this.jobs.enqueue(EXAM_PDF_JOB, body as unknown as Record<string, unknown>, { title: `${what} (PDF)` });
  }

  @Post('reports/export')
  @RequirePermissions('exam:export')
  exportReport(@Query('examId', ParseUUIDPipe) examId: string, @Body(new ZodPipe(exportSchema)) body: z.output<typeof exportSchema>) {
    return this.jobs.enqueue(EXAM_REPORT_JOB, { examId, report: body.report, params: body.params }, { title: `Exam report (${body.report})` });
  }

  // ---------------------------------------------------------------- exams

  @Get()
  @RequirePermissions('exam:view')
  list(@Query('academicYearId') academicYearId?: string) {
    return this.settings.exams(academicYearId && /^[0-9a-f-]{36}$/i.test(academicYearId) ? academicYearId : undefined);
  }
  @Post()
  @RequirePermissions('exam:create')
  @ApiZodBody(examSchema)
  create(@Body(new ZodPipe(examSchema)) body: z.output<typeof examSchema>) {
    return this.settings.saveExam(body);
  }
  @Patch(':id')
  @RequirePermissions('exam:update')
  @ApiZodBody(examSchema)
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(examSchema)) body: z.output<typeof examSchema>) {
    return this.settings.saveExam(body, id);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('exam:delete')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.removeExam(id);
  }

  // ---------------------------------------------------------------- configuration

  @Get(':id/config')
  @RequirePermissions('exam:view')
  config(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(classQuery)) q: z.infer<typeof classQuery>) {
    return this.settings.config(id, q.classId);
  }
  @Put(':id/config')
  @RequirePermissions('exam:update')
  @ApiZodBody(examConfigSchema)
  saveConfig(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(examConfigSchema)) body: z.output<typeof examConfigSchema>) {
    return this.settings.saveConfig(id, body);
  }
  @Post(':id/config/copy')
  @RequirePermissions('exam:update')
  copyConfig(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(copySchema)) body: z.infer<typeof copySchema>) {
    return this.settings.copyConfig(id, body.fromClassId, body.toClassIds);
  }
  @Get(':id/weights')
  @RequirePermissions('exam:view')
  weights(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.weights(id);
  }
  @Put(':id/weights')
  @RequirePermissions('exam:update')
  saveWeights(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(weightsSchema)) body: z.output<typeof weightsSchema>) {
    return this.settings.saveWeights(id, body);
  }
  @Get(':id/routine')
  @RequirePermissions('exam:view')
  routine(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(classQuery)) q: z.infer<typeof classQuery>) {
    return this.settings.routine(id, q.classId);
  }
  @Put(':id/routine')
  @RequirePermissions('exam:update')
  saveRoutine(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(examRoutineSchema)) body: z.output<typeof examRoutineSchema>) {
    return this.settings.saveRoutine(id, body);
  }
  @Put(':id/admit')
  @RequirePermissions('exam:update')
  saveAdmit(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(admitSettingsSchema)) body: z.output<typeof admitSettingsSchema>) {
    return this.settings.saveAdmit(id, body);
  }

  // ---------------------------------------------------------------- marks

  @Get(':id/marks')
  @RequirePermissions('exam:mark_entry')
  markGrid(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(gridQuery)) q: z.infer<typeof gridQuery>) {
    return this.marks.grid(user, id, q.sectionId, q.subjectId);
  }
  @Put(':id/marks')
  @RequirePermissions('exam:mark_entry')
  @ApiZodBody(marksSaveSchema)
  saveMarks(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(marksSaveSchema)) body: z.output<typeof marksSaveSchema>) {
    return this.marks.save(user, id, body);
  }
  @Delete(':id/marks')
  @RequirePermissions('exam:mark_entry')
  deleteMarks(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(gridQuery)) q: z.infer<typeof gridQuery>) {
    return this.marks.remove(user, id, q.sectionId, q.subjectId);
  }
  @Get(':id/mark-problems')
  @RequirePermissions('exam:view')
  problems(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(classQuery.extend({ sectionId: uuid.optional() }))) q: { classId: string; sectionId?: string }) {
    return this.marks.problems(id, q.classId, q.sectionId);
  }

  // ---------------------------------------------------------------- processing, results, publishing

  @Post(':id/process')
  @RequirePermissions('exam:process')
  process(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(processSchema)) body: z.infer<typeof processSchema>) {
    return this.results.process(id, body.classId);
  }
  @Get(':id/results')
  @RequirePermissions('exam:view')
  resultList(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(resultQuery)) q: z.infer<typeof resultQuery>) {
    return this.results.results(id, q);
  }
  @Get(':id/results/:studentId')
  @RequirePermissions('exam:view')
  markSheet(@Param('id', ParseUUIDPipe) id: string, @Param('studentId', ParseUUIDPipe) studentId: string) {
    return this.results.markSheet(id, studentId);
  }
  @Get(':id/reports/:type')
  @RequirePermissions('exam:view')
  report(@Param('id', ParseUUIDPipe) id: string, @Param('type', new ZodPipe(z.enum(EXAM_REPORTS))) type: (typeof EXAM_REPORTS)[number], @Query(new ZodPipe(reportParams)) q: z.infer<typeof reportParams>) {
    return this.results.report(id, type, q);
  }
  /** One student's result card or tabulation row as a PDF, straight away. */
  @Get(':id/pdf')
  @RequirePermissions('exam:view')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Query() q: Record<string, string>, @Res({ passthrough: true }) res: Response) {
    const input = examPdfSchema.safeParse({ ...q, examId: id });
    if (!input.success) throw new BadRequestException(input.error.issues[0]?.message ?? 'Invalid request');
    if (!input.data.studentId) throw new BadRequestException('Use Export PDF for a class or section');
    const out = await this.pdfs.build(input.data);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(out.buffer, { type: 'application/pdf', disposition: `inline; filename="${encodeURIComponent(out.fileName)}"` });
  }

  @Get(':id/publish')
  @RequirePermissions('exam:view')
  publishState(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.publishState(id);
  }
  @Put(':id/publish')
  @RequirePermissions('exam:publish')
  publish(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(publishSchema)) body: z.infer<typeof publishSchema>) {
    return this.settings.setPublished(id, body.classId, body.isPublished);
  }
}

@ApiTags('Special Exams')
@ApiBearerAuth()
@Controller('special-exams')
export class SpecialExamController {
  constructor(private readonly special: SpecialExamService) {}

  @Get()
  @RequirePermissions('special_exam:view')
  list(@Query('academicYearId') academicYearId?: string) {
    return this.special.list(academicYearId && /^[0-9a-f-]{36}$/i.test(academicYearId) ? academicYearId : undefined);
  }
  @Post()
  @RequirePermissions('special_exam:create')
  create(@Body(new ZodPipe(specialExamSchema)) body: z.output<typeof specialExamSchema>) {
    return this.special.save(body);
  }
  @Patch(':id')
  @RequirePermissions('special_exam:update')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(specialExamSchema)) body: z.output<typeof specialExamSchema>) {
    return this.special.save(body, id);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('special_exam:delete')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.special.remove(id);
  }
  @Get(':id/marks')
  @RequirePermissions('special_exam:mark_entry')
  grid(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(z.object({ sectionId: uuid }))) q: { sectionId: string }) {
    return this.special.grid(user, id, q.sectionId);
  }
  @Put(':id/marks')
  @RequirePermissions('special_exam:mark_entry')
  saveMarks(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(specialMarksSchema)) body: z.output<typeof specialMarksSchema>) {
    return this.special.saveMarks(user, id, body);
  }
  @Get(':id/results')
  @RequirePermissions('special_exam:view')
  results(@Param('id', ParseUUIDPipe) id: string, @Query('sectionId') sectionId?: string) {
    return this.special.results(id, sectionId && /^[0-9a-f-]{36}$/i.test(sectionId) ? sectionId : undefined);
  }
}
