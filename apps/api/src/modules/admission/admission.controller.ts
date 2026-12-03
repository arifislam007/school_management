import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  APPLICATION_STATUSES,
  applicationSchema,
  applicationUpdateSchema,
  approveSchema,
  cashPaymentSchema,
  circularSchema,
  isoDate,
  paginationSchema,
  payStartSchema,
  rejectSchema,
  statusLookupSchema,
} from '@school/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public, RequirePermissions } from '../../common/auth/decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { ApiZodBody, ZodPipe } from '../../common/validation/zod';
import { JobsService } from '../jobs/jobs.service';
import { ADMISSION_EXPORT_JOB } from './admission-export.job';
import { APPLICANT_PHOTO_MAX_BYTES, AdmissionService } from './admission.service';
import { signMockPayload } from './payment-gateways';

const filters = z.object({
  circularId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  status: z.enum(APPLICATION_STATUSES).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
const listQuery = paginationSchema.merge(filters);
const exportBody = filters.extend({ search: z.string().trim().max(100).optional() });
const reportQuery = z.object({ circularId: z.string().uuid().optional(), from: isoDate.optional(), to: isoDate.optional() });
const accessSchema = z.object({ applicationNo: z.string().trim().min(4).max(30), accessKey: z.string().trim().min(10).max(100) });
const mockCompleteSchema = z.object({ tranId: z.string().trim().min(5).max(80), status: z.enum(['PAID', 'FAILED']) });

function sendImage(res: Response, stream: ReturnType<StorageService['open']>, key: string) {
  const ext = key.split('.').pop();
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=60');
  return new StreamableFile(stream, { type: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg' });
}

// =================================================================== office

@ApiTags('Admission')
@ApiBearerAuth()
@Controller('admission')
export class AdmissionController {
  constructor(
    private readonly admission: AdmissionService,
    private readonly storage: StorageService,
    private readonly jobs: JobsService,
  ) {}

  @Get('circulars')
  @RequirePermissions('admission:view')
  circulars() {
    return this.admission.listCirculars();
  }

  @Post('circulars')
  @RequirePermissions('admission:update')
  @ApiZodBody(circularSchema)
  createCircular(@Body(new ZodPipe(circularSchema)) body: z.output<typeof circularSchema>) {
    return this.admission.saveCircular(body);
  }

  @Patch('circulars/:id')
  @RequirePermissions('admission:update')
  @ApiZodBody(circularSchema)
  updateCircular(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(circularSchema)) body: z.output<typeof circularSchema>) {
    return this.admission.saveCircular(body, id);
  }

  @Delete('circulars/:id')
  @HttpCode(204)
  @RequirePermissions('admission:update')
  removeCircular(@Param('id', ParseUUIDPipe) id: string) {
    return this.admission.removeCircular(id);
  }

  @Get('applications')
  @RequirePermissions('admission:view')
  list(@Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>) {
    return this.admission.list(q);
  }

  @Get('report')
  @RequirePermissions('admission:view')
  report(@Query(new ZodPipe(reportQuery)) q: z.output<typeof reportQuery>) {
    return this.admission.report(q);
  }

  @Post('applications/export')
  @RequirePermissions('admission:export')
  @ApiZodBody(exportBody)
  export(@Body(new ZodPipe(exportBody)) body: z.output<typeof exportBody>) {
    return this.jobs.enqueue(ADMISSION_EXPORT_JOB, body, { title: 'Admission applications' });
  }

  @Get('applications/:id')
  @RequirePermissions('admission:view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.admission.get(id);
  }

  @Patch('applications/:id')
  @RequirePermissions('admission:update')
  @ApiZodBody(applicationUpdateSchema)
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(applicationUpdateSchema)) body: z.output<typeof applicationUpdateSchema>) {
    return this.admission.update(id, body);
  }

  @Post('applications/:id/reject')
  @HttpCode(200)
  @RequirePermissions('admission:approve')
  @ApiZodBody(rejectSchema)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(rejectSchema)) body: z.output<typeof rejectSchema>) {
    return this.admission.reject(id, body.note);
  }

  @Post('applications/:id/cash-payment')
  @HttpCode(200)
  @RequirePermissions('admission:update')
  @ApiZodBody(cashPaymentSchema)
  cash(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cashPaymentSchema)) body: z.output<typeof cashPaymentSchema>) {
    return this.admission.recordCash(id, body.note);
  }

  @Post('applications/:id/approve')
  @HttpCode(200)
  @RequirePermissions('admission:approve')
  @ApiZodBody(approveSchema)
  approve(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(approveSchema)) body: z.output<typeof approveSchema>) {
    return this.admission.approve(id, body);
  }

  @Get('applications/:id/photo')
  @RequirePermissions('admission:view')
  async photo(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const key = await this.admission.applicantPhotoKey(id);
    return sendImage(res, this.storage.open(key), key);
  }
}

// =================================================================== public

/** Online admission for applicants: no login. Rate-limited per IP. */
@ApiTags('Public')
@Public()
@Controller('public/admission')
export class PublicAdmissionController {
  constructor(
    private readonly admission: AdmissionService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  circulars() {
    return this.admission.inPublicContext(() => this.admission.publicCirculars());
  }

  @Post('apply')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiZodBody(applicationSchema)
  apply(@Body(new ZodPipe(applicationSchema)) body: z.output<typeof applicationSchema>) {
    return this.admission.inPublicContext(() => this.admission.submit(body));
  }

  @Post('photo')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: APPLICANT_PHOTO_MAX_BYTES + 1, files: 1 } }))
  photo(@Body() body: Record<string, string>, @UploadedFile() file: Express.Multer.File | undefined) {
    const access = accessSchema.safeParse(body);
    if (!access.success) throw new BadRequestException('Application number and key are required');
    return this.admission.inPublicContext(() => this.admission.uploadApplicantPhoto(access.data.applicationNo, access.data.accessKey, file));
  }

  @Post('status')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiZodBody(statusLookupSchema)
  status(@Body(new ZodPipe(statusLookupSchema)) body: z.output<typeof statusLookupSchema>) {
    return this.admission.inPublicContext(() => this.admission.status(body.applicationNo, body.mobile));
  }

  @Post('pay')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  pay(@Body(new ZodPipe(accessSchema.merge(payStartSchema))) body: z.output<typeof accessSchema> & z.output<typeof payStartSchema>) {
    return this.admission.inPublicContext(() =>
      this.admission.startPayment(body.applicationNo, body.accessKey, body.provider, this.admission.webUrlFor('/api')),
    );
  }

  /** Details shown on the test payment page. Only for test (MOCK) payments still waiting. */
  @Get('payments/mock/:tranId')
  async mockInfo(@Param('tranId') tranId: string) {
    if (process.env.PAYMENTS_MOCK_ENABLED === 'false') throw new BadRequestException('Test payments are turned off');
    const p = await this.prisma.payment.findUnique({ where: { tranId } });
    if (!p || p.provider !== 'MOCK') throw new BadRequestException('Unknown transaction');
    const app = await this.prisma.admissionApplication.findUnique({ where: { id: p.applicationId }, select: { applicationNo: true } });
    return { tranId, amount: Number(p.amount), status: p.status, applicationNo: app?.applicationNo };
  }

  /** The test payment page's Pay / Cancel buttons: sends a signed callback, exactly like a provider would. */
  @Post('payments/mock/complete')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async mockComplete(@Body(new ZodPipe(mockCompleteSchema)) body: z.output<typeof mockCompleteSchema>, @Req() req: Request) {
    if (process.env.PAYMENTS_MOCK_ENABLED === 'false') throw new BadRequestException('Test payments are turned off');
    const p = await this.prisma.payment.findUnique({ where: { tranId: body.tranId } });
    if (!p || p.provider !== 'MOCK') throw new BadRequestException('Unknown transaction');
    const payload = { tranId: body.tranId, amount: Number(p.amount), status: body.status };
    const signature = signMockPayload(JSON.stringify(payload));
    return this.admission.handleCallback('MOCK', payload, { 'x-signature': signature }, req.ip);
  }

  /**
   * Provider callbacks (IPN, and the browser coming back with ?r=1). Never trusted as sent:
   * each is verified with the provider before anything changes.
   */
  @Post('payments/:provider/callback')
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async callback(@Param('provider') provider: string, @Query('r') redirect: string | undefined, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!/^(mock|sslcommerz|bkash|nagad)$/i.test(provider)) throw new BadRequestException('Unknown payment method');
    const headers = { 'x-signature': req.get('x-signature') ?? undefined };
    const result = await this.admission.handleCallback(provider, (req.body ?? {}) as Record<string, unknown>, headers, req.ip);
    if (redirect === '1') {
      const qs = new URLSearchParams({ ...(result.applicationNo ? { no: result.applicationNo } : {}), paid: result.ok ? '1' : '0' });
      // Relative: the browser stays on the address it came from.
      res.redirect(303, `/en/admission/status?${qs}`);
      return;
    }
    return { ok: result.ok };
  }
}
