import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { asOfSchema, cancelSchema, dateRangeSchema, LEDGER_TYPES, ledgerSchema, ledgerStatementSchema, voucherListSchema, voucherSchema } from '@school/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../../common/auth/decorators';
import { buildWorkbook } from '../../common/excel/excel';
import { ApiZodBody, ZodPipe } from '../../common/validation/zod';
import { AccountsService } from './accounts.service';
import { AdmissionPostingService } from './admission-posting.service';
import { PrintService } from './print.service';
import { ReportsService } from './reports.service';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const bool = z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true'));
const ledgerQuery = z.object({ type: z.enum(LEDGER_TYPES).optional(), cashBank: bool, includeInactive: bool });
const format = z.object({ format: z.enum(['json', 'xlsx']).default('json') });
const langQuery = z.object({ lang: z.enum(['en', 'bn']).default('en') });

export function sendFile(res: Response, buffer: Buffer, fileName: string, type: string, inline = false) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return new StreamableFile(buffer, { type, disposition: `${inline ? 'inline' : 'attachment'}; filename="${fileName.replace(/[^\w.-]/g, '_')}"` });
}

@ApiTags('Accounts')
@ApiBearerAuth()
@Controller('accounts')
export class AccountsController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly reports: ReportsService,
    private readonly print: PrintService,
    private readonly admission: AdmissionPostingService,
  ) {}

  // ---------------------------------------------------------------- ledgers

  @Get('ledgers')
  @RequirePermissions('accounts:view')
  ledgers(@Query(new ZodPipe(ledgerQuery)) q: z.output<typeof ledgerQuery>) {
    return this.accounts.ledgers(q);
  }

  @Post('ledgers')
  @RequirePermissions('accounts:setup')
  @ApiZodBody(ledgerSchema)
  createLedger(@Body(new ZodPipe(ledgerSchema)) body: z.output<typeof ledgerSchema>) {
    return this.accounts.saveLedger(body);
  }

  @Patch('ledgers/:id')
  @RequirePermissions('accounts:setup')
  @ApiZodBody(ledgerSchema)
  updateLedger(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(ledgerSchema)) body: z.output<typeof ledgerSchema>) {
    return this.accounts.saveLedger(body, id);
  }

  @Delete('ledgers/:id')
  @HttpCode(204)
  @RequirePermissions('accounts:setup')
  removeLedger(@Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.removeLedger(id);
  }

  // ---------------------------------------------------------------- vouchers

  @Get('vouchers')
  @RequirePermissions('accounts:view')
  vouchers(@Query(new ZodPipe(voucherListSchema)) q: z.output<typeof voucherListSchema>) {
    return this.accounts.listVouchers(q);
  }

  @Post('vouchers')
  @RequirePermissions('accounts:voucher')
  @ApiZodBody(voucherSchema)
  createVoucher(@Body(new ZodPipe(voucherSchema)) body: z.output<typeof voucherSchema>) {
    return this.accounts.createVoucher(body);
  }

  @Get('vouchers/:id')
  @RequirePermissions('accounts:view')
  voucher(@Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.getVoucher(id);
  }

  @Post('vouchers/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('accounts:cancel')
  @ApiZodBody(cancelSchema)
  cancelVoucher(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelSchema)) body: z.output<typeof cancelSchema>) {
    return this.accounts.cancelVoucher(id, body.reason);
  }

  @Get('vouchers/:id/pdf')
  @RequirePermissions('accounts:view')
  async voucherPdf(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(langQuery)) q: z.output<typeof langQuery>, @Res({ passthrough: true }) res: Response) {
    const { buffer, fileName } = await this.print.voucherPdf(id, q.lang);
    return sendFile(res, buffer, fileName, 'application/pdf', true);
  }

  /** Posts paid online admission fees that are not in the books yet (e.g. paid before this module). */
  @Post('admission-payments/post')
  @HttpCode(200)
  @RequirePermissions('accounts:setup')
  async postAdmission() {
    return { posted: await this.admission.postPayments() };
  }

  // ---------------------------------------------------------------- reports

  @Get('reports/summary')
  @RequirePermissions('accounts:view')
  summary() {
    return this.reports.summary();
  }

  @Get('reports/ledger')
  @RequirePermissions('accounts:view')
  async ledgerStatement(
    @Query(new ZodPipe(ledgerStatementSchema)) q: z.output<typeof ledgerStatementSchema>,
    @Query(new ZodPipe(format)) f: z.output<typeof format>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = await this.reports.ledgerStatement(q.ledgerId, q.from, q.to);
    if (f.format !== 'xlsx') return data;
    const rows = [
      { date: q.from, voucherNo: '', particulars: 'Opening balance', narration: '', debit: null, credit: null, balance: data.opening },
      ...data.rows,
      { date: q.to, voucherNo: '', particulars: 'Closing balance', narration: '', debit: data.totalDebit, credit: data.totalCredit, balance: data.closing },
    ];
    const buffer = await buildWorkbook(
      'Ledger',
      [
        { header: 'Date', width: 12, value: (r) => r.date },
        { header: 'Voucher', width: 16, value: (r) => r.voucherNo },
        { header: 'Particulars', width: 34, value: (r) => r.particulars },
        { header: 'Narration', width: 40, value: (r) => r.narration },
        { header: 'Debit', width: 14, value: (r) => r.debit },
        { header: 'Credit', width: 14, value: (r) => r.credit },
        { header: 'Balance (Dr+ / Cr-)', width: 18, value: (r) => r.balance },
      ],
      rows,
      { title: `${data.ledger.code} ${data.ledger.name}: ${q.from} to ${q.to}` },
    );
    return sendFile(res, buffer, `ledger-${data.ledger.code}-${q.from}-${q.to}.xlsx`, XLSX);
  }

  @Get('reports/trial-balance')
  @RequirePermissions('accounts:view')
  async trialBalance(@Query(new ZodPipe(asOfSchema)) q: z.output<typeof asOfSchema>, @Query(new ZodPipe(format)) f: z.output<typeof format>, @Res({ passthrough: true }) res: Response) {
    const data = await this.reports.trialBalance(q.date);
    if (f.format !== 'xlsx') return data;
    const buffer = await buildWorkbook(
      'Trial balance',
      [
        { header: 'Code', width: 10, value: (r) => r.code },
        { header: 'Ledger', width: 36, value: (r) => r.name },
        { header: 'Type', width: 12, value: (r) => r.type },
        { header: 'Debit', width: 16, value: (r) => r.debit || null },
        { header: 'Credit', width: 16, value: (r) => r.credit || null },
      ],
      [...data.rows, { ledgerId: '', code: '', name: 'Total', type: '', debit: data.totalDebit, credit: data.totalCredit } as unknown as (typeof data.rows)[number]],
      { title: `Trial balance on ${q.date}` },
    );
    return sendFile(res, buffer, `trial-balance-${q.date}.xlsx`, XLSX);
  }

  @Get('reports/income-expenditure')
  @RequirePermissions('accounts:view')
  async incomeExpenditure(@Query(new ZodPipe(dateRangeSchema)) q: z.output<typeof dateRangeSchema>, @Query(new ZodPipe(format)) f: z.output<typeof format>, @Res({ passthrough: true }) res: Response) {
    const data = await this.reports.incomeExpenditure(q.from, q.to);
    if (f.format !== 'xlsx') return data;
    type Row = { side: string; code: string; name: string; amount: number };
    const rows: Row[] = [
      ...data.income.map((r) => ({ side: 'Income', code: r.code, name: r.name, amount: r.amount })),
      { side: 'Income', code: '', name: 'Total income', amount: data.totalIncome },
      ...data.expense.map((r) => ({ side: 'Expenditure', code: r.code, name: r.name, amount: r.amount })),
      { side: 'Expenditure', code: '', name: 'Total expenditure', amount: data.totalExpense },
      { side: '', code: '', name: data.surplus >= 0 ? 'Surplus' : 'Deficit', amount: Math.abs(data.surplus) },
    ];
    const buffer = await buildWorkbook(
      'Income and expenditure',
      [
        { header: 'Side', width: 14, value: (r: Row) => r.side },
        { header: 'Code', width: 10, value: (r: Row) => r.code },
        { header: 'Ledger', width: 36, value: (r: Row) => r.name },
        { header: 'Amount', width: 16, value: (r: Row) => r.amount },
      ],
      rows,
      { title: `Income and expenditure: ${q.from} to ${q.to}` },
    );
    return sendFile(res, buffer, `income-expenditure-${q.from}-${q.to}.xlsx`, XLSX);
  }
}
