import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  GENDERS,
  ID_MODES,
  idCardExportSchema,
  idCardOptionsSchema,
  paginationSchema,
  placementSchema,
  promoteSchema,
  registerStudentsSchema,
  setCategorySchema,
  studentStatusSchema,
  updateEnrollmentSchema,
  updateStudentSchema,
} from '@school/shared';
import type { Response } from 'express';
import path from 'node:path';
import { z } from 'zod';
import { RequirePermissions } from '../../../common/auth/decorators';
import { StorageService } from '../../../common/storage/storage.service';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../../../common/validation/zod';
import { buildWorkbook } from '../../../common/excel/excel';
import { JobsService } from '../../jobs/jobs.service';
import { FeeExemptReportService } from './fee-exempt-report.service';
import { IdCardService, STUDENT_ID_CARD_JOB, type IdCardExport } from './id-card.service';
import { PromotionService } from './promotion.service';
import { STUDENT_EXPORT_JOB } from './student-export.job';
import { IMPORT_MAX_BYTES, StudentImportService } from './student-import.service';
import { PHOTO_MAX_BYTES, StudentsService, type StudentListQuery } from './students.service';

const uuid = z.string().uuid().optional();
const listQuerySchema = paginationSchema.extend({
  academicYearId: uuid,
  classId: uuid,
  shiftId: uuid,
  sectionId: uuid,
  groupId: uuid,
  categoryId: uuid,
  gender: z.enum(GENDERS).optional(),
  religion: z.string().optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

const importFieldsSchema = placementSchema.extend({ idMode: z.enum(ID_MODES).default('AUTO') });
const promoteExcelFields = z.object({
  fromYearId: z.string().uuid(),
  toYearId: z.string().uuid(),
  toSectionId: z.string().uuid(),
  toGroupId: z.preprocess((v) => (v === '' ? null : v), z.string().uuid().nullable().optional()),
});
type ImportFields = z.infer<typeof importFieldsSchema>;

/** Student fields that may be cleared by sending an empty value. */
const CLEARABLE = [
  'nameBn', 'dateOfBirth', 'bloodGroup', 'birthRegNo', 'mobile', 'email',
  'fatherName', 'motherName', 'guardianName', 'guardianRelation', 'guardianMobile',
] as const;

const freeReportQuery = z.object({
  academicYearId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  format: z.enum(['json', 'pdf', 'xlsx']).default('json'),
  lang: z.enum(['en', 'bn']).default('en'),
});

const MIME_BY_EXT: Record<string, string> = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('Students')
@ApiBearerAuth()
@Controller('students')
export class StudentsController {
  constructor(
    private readonly students: StudentsService,
    private readonly importer: StudentImportService,
    private readonly promotion: PromotionService,
    private readonly jobs: JobsService,
    private readonly storage: StorageService,
    private readonly idCards: IdCardService,
    private readonly freeReport: FeeExemptReportService,
  ) {}

  @Get()
  @RequirePermissions('students:view')
  @ApiZodQuery(listQuerySchema)
  list(@Query(new ZodPipe(listQuerySchema)) q: StudentListQuery) {
    return this.students.list(q);
  }

  /** Quick search across all students by ID, name or mobile. */
  /** Full Free and Sponsored students of a year: as JSON, a printable PDF or Excel. */
  @Get('reports/free')
  @RequirePermissions('students:view')
  async freeStudents(@Query(new ZodPipe(freeReportQuery)) q: z.output<typeof freeReportQuery>, @Res({ passthrough: true }) res: Response) {
    if (q.format === 'json') return this.freeReport.data(q);
    const { buffer, fileName } = q.format === 'pdf' ? await this.freeReport.pdfFile(q, q.lang) : await this.freeReport.excelFile(q);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(buffer, {
      type: q.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `${q.format === 'pdf' ? 'inline' : 'attachment'}; filename="${fileName}"`,
    });
  }

  @Get('search')
  @RequirePermissions('students:view')
  search(@Query('q') q = '') {
    return this.students.search(q);
  }

  /** Queues an Excel export of the list (same filters as GET /students). See GET /jobs. */
  @Post('export')
  @RequirePermissions('students:export')
  export(@Query(new ZodPipe(listQuerySchema)) q: StudentListQuery) {
    const { page: _p, pageSize: _s, ...filters } = q;
    return this.jobs.enqueue(STUDENT_EXPORT_JOB, filters as Record<string, unknown>, { title: 'Student list (Excel)' });
  }

  // ---------------------------------------------------------------- ID cards

  /** Queues a PDF of ID cards for chosen students or for the list filters. See GET /jobs. */
  @Post('id-cards/export')
  @RequirePermissions('students:export')
  @ApiZodBody(idCardExportSchema)
  async exportIdCards(@Body(new ZodPipe(idCardExportSchema)) body: IdCardExport) {
    // Check the choice now, so a mistake shows at once instead of as a failed download.
    await this.idCards.check(body);
    const n = body.studentIds?.length;
    return this.jobs.enqueue(STUDENT_ID_CARD_JOB, body as unknown as Record<string, unknown>, {
      title: n === 1 ? 'Student ID card (PDF)' : 'Student ID cards (PDF)',
    });
  }

  // ---------------------------------------------------------------- promotion

  @Post('promote/plan')
  @RequirePermissions('students:promote')
  @ApiZodBody(promoteSchema)
  promotionPlan(@Body(new ZodPipe(promoteSchema)) body: z.output<typeof promoteSchema>) {
    return this.promotion.plan(body);
  }

  @Post('promote')
  @RequirePermissions('students:promote')
  @ApiZodBody(promoteSchema)
  promote(@Body(new ZodPipe(promoteSchema)) body: z.output<typeof promoteSchema>) {
    return this.promotion.promote(body);
  }

  @Get('promote/template')
  @RequirePermissions('students:promote')
  async promotionTemplate(@Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    res.setHeader('Content-Type', XLSX);
    res.setHeader('Content-Disposition', 'attachment; filename="promotion-template.xlsx"');
    const buffer = await buildWorkbook<{ id: string; roll: number }>(
      'Promotion',
      [
        { header: 'Student ID', width: 16, value: (r) => r.id },
        { header: 'New Roll', width: 10, value: (r) => r.roll },
      ],
      [{ id: '2606001', roll: 1 }],
    );
    return new StreamableFile(buffer);
  }

  /** Excel promotion. `?commit=true` saves; otherwise returns the checked plan. */
  @Post('promote/excel')
  @RequirePermissions('students:promote')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: IMPORT_MAX_BYTES + 1 } }))
  promoteExcel(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodPipe(promoteExcelFields)) fields: z.output<typeof promoteExcelFields>,
    @Query('commit') commit?: string,
  ) {
    return this.promotion.fromExcel(file, fields, commit === 'true');
  }

  @Post('category')
  @HttpCode(200)
  @RequirePermissions('students:update')
  @ApiZodBody(setCategorySchema)
  setCategory(@Body(new ZodPipe(setCategorySchema)) body: z.output<typeof setCategorySchema>) {
    return this.students.setCategory(body);
  }

  @Post('register')
  @RequirePermissions('students:create')
  @ApiZodBody(registerStudentsSchema)
  register(@Body(new ZodPipe(registerStudentsSchema)) body: z.output<typeof registerStudentsSchema>) {
    return this.students.register(body);
  }

  // ---------------------------------------------------------------- Excel import

  @Get('import/template')
  @RequirePermissions('students:create')
  async template(@Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    res.setHeader('Content-Type', XLSX);
    res.setHeader('Content-Disposition', 'attachment; filename="student-registration-template.xlsx"');
    return new StreamableFile(await this.importer.template());
  }

  @Post('import/preview')
  @RequirePermissions('students:create')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: IMPORT_MAX_BYTES + 1 } }))
  preview(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodPipe(importFieldsSchema)) fields: ImportFields,
  ) {
    return this.importer.preview(file, fields, fields.idMode);
  }

  @Post('import')
  @RequirePermissions('students:create')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: IMPORT_MAX_BYTES + 1 } }))
  commit(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodPipe(importFieldsSchema)) fields: ImportFields,
  ) {
    return this.importer.commit(file, fields, fields.idMode);
  }

  // ---------------------------------------------------------------- one student

  @Get(':id')
  @RequirePermissions('students:view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.students.get(id);
  }

  @Patch(':id')
  @RequirePermissions('students:update')
  @ApiZodBody(updateStudentSchema)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() raw: Record<string, unknown>) {
    const data: Record<string, unknown> = new ZodPipe(updateStudentSchema).transform(raw) as Record<string, unknown>;
    for (const key of CLEARABLE) {
      if (key in raw && (raw[key] === '' || raw[key] === null)) data[key] = null;
    }
    return this.students.update(id, data);
  }

  @Patch(':id/enrollment')
  @RequirePermissions('students:update')
  @ApiZodBody(updateEnrollmentSchema)
  updateEnrollment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateEnrollmentSchema)) body: z.output<typeof updateEnrollmentSchema>,
  ) {
    return this.students.updateEnrollment(id, body);
  }

  @Patch(':id/status')
  @RequirePermissions('students:update')
  @ApiZodBody(studentStatusSchema)
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(studentStatusSchema)) body: { isActive: boolean }) {
    return this.students.setStatus(id, body.isActive);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('students:delete')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.students.remove(id);
  }

  /** One student's ID card as a PDF, shown in the browser. Options as query parameters. */
  @Get(':id/id-card')
  @RequirePermissions('students:view')
  async idCard(@Param('id', ParseUUIDPipe) id: string, @Query() q: Record<string, string>, @Res({ passthrough: true }) res: Response) {
    const opts = idCardOptionsSchema.safeParse(q);
    if (!opts.success) throw new BadRequestException(opts.error.issues[0]?.message ?? 'Invalid request');
    const out = await this.idCards.forStudent(id, opts.data);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(out.buffer, { type: 'application/pdf', disposition: `inline; filename="${encodeURIComponent(out.fileName)}"` });
  }

  @Post(':id/photo')
  @RequirePermissions('students:update')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PHOTO_MAX_BYTES + 1 } }))
  uploadPhoto(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.students.setPhoto(id, file);
  }

  @Get(':id/photo')
  @RequirePermissions('students:view')
  async photo(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const key = await this.students.photoKey(id);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(this.storage.open(key), { type: MIME_BY_EXT[path.extname(key)] ?? 'application/octet-stream' });
  }
}
