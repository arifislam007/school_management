import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  gatewaySchema,
  paginationSchema,
  purchaseRequestSchema,
  smsEventSettingsSchema,
  smsLength,
  smsSendSchema,
  smsTemplateSchema,
  type AuthUser,
} from '@school/shared';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { ApiZodBody, ZodPipe } from '../../common/validation/zod';
import { SmsSettingsService } from './sms-settings.service';
import { SmsService } from './sms.service';

const excelFields = z.object({
  body: z.string().trim().min(1).max(1000),
  masking: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  title: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().max(120).optional()),
});
const logQuery = paginationSchema.extend({
  status: z.enum(['QUEUED', 'SENT', 'DELIVERED', 'FAILED']).optional(),
  recipientType: z.enum(['STUDENT', 'STAFF', 'NUMBER']).optional(),
  batchId: z.string().uuid().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

@ApiTags('SMS')
@ApiBearerAuth()
@Controller('sms')
export class SmsController {
  constructor(
    private readonly sms: SmsService,
    private readonly settings: SmsSettingsService,
  ) {}

  // ---------------------------------------------------------------- sending

  @Post('length')
  @RequirePermissions('sms:view')
  length(@Body(new ZodPipe(z.object({ text: z.string().max(2000) }))) body: { text: string }) {
    return smsLength(body.text);
  }

  @Post('preview')
  @RequirePermissions('sms:send')
  @ApiZodBody(smsSendSchema)
  async preview(@Body(new ZodPipe(smsSendSchema)) body: z.output<typeof smsSendSchema>) {
    const { recipients, skipped } = await this.sms.resolve(body);
    return this.sms.preview(recipients, skipped, body.body, body.masking);
  }

  @Post('send')
  @RequirePermissions('sms:send')
  @ApiZodBody(smsSendSchema)
  send(@Body(new ZodPipe(smsSendSchema)) body: z.output<typeof smsSendSchema>) {
    return this.sms.send(body);
  }

  /** Dynamic SMS from Excel. `?send=true` queues it; otherwise returns a preview. */
  @Post('excel')
  @RequirePermissions('sms:send')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  async excel(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body(new ZodPipe(excelFields)) f: z.output<typeof excelFields>,
    @Query('send') send?: string,
  ) {
    const { recipients, skipped, columns } = await this.sms.excelRecipients(file);
    if (send === 'true') return this.sms.queue('DYNAMIC', f.title ?? 'Excel SMS', recipients, f.body, f.masking);
    return { ...(await this.sms.preview(recipients, skipped, f.body, f.masking)), columns };
  }

  // ---------------------------------------------------------------- logs

  @Get('messages')
  @RequirePermissions('sms:view')
  messages(@Query(new ZodPipe(logQuery)) q: z.output<typeof logQuery>) {
    return this.sms.messages(q);
  }

  @Get('batches')
  @RequirePermissions('sms:view')
  batches(@Query(new ZodPipe(paginationSchema)) q: z.output<typeof paginationSchema>) {
    return this.sms.batches(q.page, q.pageSize);
  }

  // ---------------------------------------------------------------- balance & purchases

  @Get('balance')
  @RequirePermissions('sms:view')
  async balance() {
    const [local, gw] = await Promise.all([this.settings.balance(), this.settings.gateway()]);
    const provider = gw?.gateway.balance ? await gw.gateway.balance().catch(() => null) : null;
    return { ...local, provider };
  }

  @Get('ledger')
  @RequirePermissions('sms:view')
  ledger() {
    return this.settings.ledger();
  }

  @Get('purchases')
  @RequirePermissions('sms:view')
  purchases() {
    return this.settings.purchaseRequests();
  }

  @Post('purchases')
  @RequirePermissions('sms:manage')
  requestPurchase(@Body(new ZodPipe(purchaseRequestSchema)) body: z.output<typeof purchaseRequestSchema>) {
    return this.settings.requestPurchase(body);
  }

  @Post('purchases/:id/approve')
  @RequirePermissions('sms:manage')
  approve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.settings.decide(user, id, true);
  }

  @Post('purchases/:id/reject')
  @RequirePermissions('sms:manage')
  reject(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.settings.decide(user, id, false);
  }

  // ---------------------------------------------------------------- settings

  @Get('gateway')
  @RequirePermissions('sms:manage')
  gateway() {
    return this.settings.gatewayView();
  }

  @Put('gateway')
  @RequirePermissions('sms:manage')
  saveGateway(@Body(new ZodPipe(gatewaySchema)) body: z.output<typeof gatewaySchema>) {
    return this.settings.saveGateway(body);
  }

  @Get('templates')
  @RequirePermissions('sms:view')
  templates() {
    return this.settings.templates();
  }

  @Post('templates')
  @RequirePermissions('sms:manage')
  createTemplate(@Body(new ZodPipe(smsTemplateSchema)) body: z.output<typeof smsTemplateSchema>) {
    return this.settings.saveTemplate(body);
  }

  @Patch('templates/:id')
  @RequirePermissions('sms:manage')
  updateTemplate(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(smsTemplateSchema)) body: z.output<typeof smsTemplateSchema>) {
    return this.settings.saveTemplate(body, id);
  }

  @Delete('templates/:id')
  @HttpCode(204)
  @RequirePermissions('sms:manage')
  removeTemplate(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.removeTemplate(id);
  }

  @Get('events')
  @RequirePermissions('sms:manage')
  events() {
    return this.settings.eventSettings();
  }

  @Put('events')
  @RequirePermissions('sms:manage')
  saveEvents(@Body(new ZodPipe(smsEventSettingsSchema)) body: z.output<typeof smsEventSettingsSchema>) {
    return this.settings.saveEventSettings(body);
  }
}
