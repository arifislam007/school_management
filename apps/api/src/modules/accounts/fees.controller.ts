import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  cancelSchema,
  collectSchema,
  dateRangeSchema,
  dueReportSchema,
  feeHeadSchema,
  feeRatesSchema,
  generateDuesSchema,
  PAYMENT_METHODS,
  receiptListSchema,
  waiverSchema,
} from '@school/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../../common/auth/decorators';
import { buildWorkbook } from '../../common/excel/excel';
import { ApiZodBody, ZodPipe } from '../../common/validation/zod';
import { sendFile } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { FeesService } from './fees.service';
import { PrintService } from './print.service';
import { ReportsService } from './reports.service';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const format = z.object({ format: z.enum(['json', 'xlsx']).default('json') });
const dueFormat = z.object({
  format: z.enum(['json', 'xlsx', 'pdf']).default('json'),
  lang: z.enum(['en', 'bn']).default('en'),
  detailed: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
});
const ratesQuery = z.object({ academicYearId: z.string().uuid(), classId: z.string().uuid().optional() });
const waiverQuery = z.object({ academicYearId: z.string().uuid().optional(), studentId: z.string().uuid().optional() });
const accountQuery = z.object({ academicYearId: z.string().uuid().optional() });
const langQuery = z.object({ lang: z.enum(['en', 'bn']).default('en') });

@ApiTags('Fees')
@ApiBearerAuth()
@Controller('fees')
export class FeesController {
  constructor(
    private readonly fees: FeesService,
    private readonly accounts: AccountsService,
    private readonly reports: ReportsService,
    private readonly print: PrintService,
  ) {}

  /** Lists the collection screen needs: active fee heads, cash and bank accounts, payment methods. */
  @Get('options')
  @RequirePermissions('fees:view')
  async options() {
    const [heads, ledgers] = await Promise.all([this.fees.heads(false), this.accounts.ledgers({ cashBank: true })]);
    return { heads, cashLedgers: ledgers, methods: PAYMENT_METHODS };
  }

  // ---------------------------------------------------------------- setup

  @Get('heads')
  @RequirePermissions('fees:view')
  heads() {
    return this.fees.heads(true);
  }

  @Post('heads')
  @RequirePermissions('fees:setup')
  @ApiZodBody(feeHeadSchema)
  createHead(@Body(new ZodPipe(feeHeadSchema)) body: z.output<typeof feeHeadSchema>) {
    return this.fees.saveHead(body);
  }

  @Patch('heads/:id')
  @RequirePermissions('fees:setup')
  @ApiZodBody(feeHeadSchema)
  updateHead(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(feeHeadSchema)) body: z.output<typeof feeHeadSchema>) {
    return this.fees.saveHead(body, id);
  }

  @Delete('heads/:id')
  @HttpCode(204)
  @RequirePermissions('fees:setup')
  removeHead(@Param('id', ParseUUIDPipe) id: string) {
    return this.fees.removeHead(id);
  }

  @Get('rates')
  @RequirePermissions('fees:view')
  rates(@Query(new ZodPipe(ratesQuery)) q: z.output<typeof ratesQuery>) {
    return this.fees.rates(q.academicYearId, q.classId);
  }

  @Put('rates')
  @RequirePermissions('fees:setup')
  @ApiZodBody(feeRatesSchema)
  saveRates(@Body(new ZodPipe(feeRatesSchema)) body: z.output<typeof feeRatesSchema>) {
    return this.fees.saveRates(body);
  }

  /** Creates or refreshes students' dues from the fee table (all classes when none are given). */
  @Post('dues/generate')
  @HttpCode(200)
  @RequirePermissions('fees:setup')
  @ApiZodBody(generateDuesSchema)
  generate(@Body(new ZodPipe(generateDuesSchema)) body: z.output<typeof generateDuesSchema>) {
    return this.fees.syncDues({ academicYearId: body.academicYearId, classIds: body.classIds });
  }

  // ---------------------------------------------------------------- waivers

  @Get('waivers')
  @RequirePermissions('fees:view')
  waivers(@Query(new ZodPipe(waiverQuery)) q: z.output<typeof waiverQuery>) {
    return this.fees.waivers(q);
  }

  @Post('waivers')
  @RequirePermissions('fees:waiver')
  @ApiZodBody(waiverSchema)
  createWaiver(@Body(new ZodPipe(waiverSchema)) body: z.output<typeof waiverSchema>) {
    return this.fees.saveWaiver(body);
  }

  @Patch('waivers/:id')
  @RequirePermissions('fees:waiver')
  @ApiZodBody(waiverSchema)
  updateWaiver(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(waiverSchema)) body: z.output<typeof waiverSchema>) {
    return this.fees.saveWaiver(body, id);
  }

  @Delete('waivers/:id')
  @HttpCode(204)
  @RequirePermissions('fees:waiver')
  removeWaiver(@Param('id', ParseUUIDPipe) id: string) {
    return this.fees.removeWaiver(id);
  }

  // ---------------------------------------------------------------- collection

  @Get('students/:id')
  @RequirePermissions('fees:view')
  student(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(accountQuery)) q: z.output<typeof accountQuery>) {
    return this.fees.studentAccount(id, q.academicYearId);
  }

  @Post('collect')
  @RequirePermissions('fees:collect')
  @ApiZodBody(collectSchema)
  collect(@Body(new ZodPipe(collectSchema)) body: z.output<typeof collectSchema>) {
    return this.fees.collect(body);
  }

  @Get('receipts')
  @RequirePermissions('fees:view')
  receipts(@Query(new ZodPipe(receiptListSchema)) q: z.output<typeof receiptListSchema>) {
    return this.fees.receipts(q);
  }

  @Get('receipts/:id')
  @RequirePermissions('fees:view')
  receipt(@Param('id', ParseUUIDPipe) id: string) {
    return this.fees.receipt(id);
  }

  @Get('receipts/:id/pdf')
  @RequirePermissions('fees:view')
  async receiptPdf(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(langQuery)) q: z.output<typeof langQuery>, @Res({ passthrough: true }) res: Response) {
    const { buffer, fileName } = await this.print.receiptPdf(id, q.lang);
    return sendFile(res, buffer, fileName, 'application/pdf', true);
  }

  @Post('receipts/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('fees:cancel')
  @ApiZodBody(cancelSchema)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelSchema)) body: z.output<typeof cancelSchema>) {
    return this.fees.cancelReceipt(id, body.reason);
  }

  // ---------------------------------------------------------------- reports

  @Get('reports/collection')
  @RequirePermissions('fees:view')
  async collection(@Query(new ZodPipe(dateRangeSchema)) q: z.output<typeof dateRangeSchema>, @Query(new ZodPipe(format)) f: z.output<typeof format>, @Res({ passthrough: true }) res: Response) {
    const data = await this.reports.collection(q.from, q.to);
    if (f.format !== 'xlsx') return data;
    type Row = (typeof data.receipts)[number];
    const buffer = await buildWorkbook(
      'Collection',
      [
        { header: 'Date', width: 12, value: (r: Row) => r.date },
        { header: 'Receipt', width: 16, value: (r: Row) => r.receiptNo },
        { header: 'Student ID', width: 13, value: (r: Row) => r.studentCode },
        { header: 'Name', width: 26, value: (r: Row) => r.name },
        { header: 'Class', width: 14, value: (r: Row) => r.class },
        { header: 'Roll', width: 7, value: (r: Row) => r.roll },
        { header: 'Fees', width: 34, value: (r: Row) => r.heads },
        { header: 'Method', width: 10, value: (r: Row) => r.method },
        { header: 'Reference', width: 16, value: (r: Row) => r.reference },
        { header: 'Received by', width: 18, value: (r: Row) => r.receivedBy },
        { header: 'Amount', width: 13, value: (r: Row) => r.total },
      ],
      [...data.receipts, { date: '', receiptNo: '', studentCode: '', name: 'Total', class: '', roll: null, heads: '', method: '', reference: null, receivedBy: '', total: data.total } as unknown as Row],
      { title: `Fee collection ${q.from} to ${q.to}: ${data.count} receipts, Tk ${data.total}` },
    );
    return sendFile(res, buffer, `fee-collection-${q.from}-${q.to}.xlsx`, XLSX);
  }

  @Get('reports/dues')
  @RequirePermissions('fees:view')
  async dues(@Query(new ZodPipe(dueReportSchema)) q: z.output<typeof dueReportSchema>, @Query(new ZodPipe(dueFormat)) f: z.output<typeof dueFormat>, @Res({ passthrough: true }) res: Response) {
    const data = await this.reports.dues(q);
    if (f.format === 'json') return data;
    if (f.format === 'pdf') {
      const scope = await this.reports.dueScope(q, f.lang);
      const { buffer, fileName } = await this.print.duesPdf(data, f.lang, f.detailed, scope);
      return sendFile(res, buffer, fileName, 'application/pdf', true);
    }
    type Row = (typeof data.rows)[number];
    const buffer = await buildWorkbook(
      'Dues',
      [
        { header: 'Student ID', width: 13, value: (r: Row) => r.studentCode },
        { header: 'Name', width: 26, value: (r: Row) => r.name },
        { header: "Father's name", width: 24, value: (r: Row) => r.fatherName },
        { header: 'Class', width: 10, value: (r: Row) => r.class },
        { header: 'Section', width: 9, value: (r: Row) => r.section },
        { header: 'Roll', width: 7, value: (r: Row) => r.roll },
        { header: 'Mobile', width: 14, value: (r: Row) => r.mobile },
        { header: 'Unpaid items', width: 60, value: (r: Row) => r.details },
        { header: 'Due (Tk)', width: 13, value: (r: Row) => r.due },
      ],
      data.rows,
      { title: `Fee dues on ${q.asOf}: ${data.students} students, Tk ${data.total}` },
    );
    return sendFile(res, buffer, `fee-dues-${q.asOf}.xlsx`, XLSX);
  }
}
