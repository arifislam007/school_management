import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { noticeSchema, paginationSchema, NOTICE_AUDIENCES } from '@school/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { Public, RequirePermissions } from '../../common/auth/decorators';
import { StorageService } from '../../common/storage/storage.service';
import { ApiZodBody, ZodPipe } from '../../common/validation/zod';
import { NOTICE_PDF_MAX_BYTES, NoticeService } from './notice.service';

const listQuery = paginationSchema.extend({
  audience: z.enum(NOTICE_AUDIENCES).optional(),
  published: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),
});
const publicQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});

function sendPdf(res: Response, stream: ReturnType<StorageService['open']>) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return new StreamableFile(stream, { type: 'application/pdf', disposition: 'inline; filename="notice.pdf"' });
}

@ApiTags('Notices')
@ApiBearerAuth()
@Controller('notices')
export class NoticeController {
  constructor(
    private readonly notices: NoticeService,
    private readonly storage: StorageService,
  ) {}

  @Get()
  @RequirePermissions('notice:view')
  list(@Query(new ZodPipe(listQuery)) q: z.output<typeof listQuery>) {
    return this.notices.list(q);
  }

  @Post()
  @RequirePermissions('notice:create')
  @ApiZodBody(noticeSchema)
  create(@Body(new ZodPipe(noticeSchema)) body: z.output<typeof noticeSchema>) {
    return this.notices.save(body);
  }

  @Patch(':id')
  @RequirePermissions('notice:update')
  @ApiZodBody(noticeSchema)
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(noticeSchema)) body: z.output<typeof noticeSchema>) {
    return this.notices.save(body, id);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('notice:delete')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.notices.remove(id);
  }

  @Post(':id/pdf')
  @RequirePermissions('notice:update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: NOTICE_PDF_MAX_BYTES + 1 } }))
  uploadPdf(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.notices.setPdf(id, file);
  }

  @Delete(':id/pdf')
  @HttpCode(204)
  @RequirePermissions('notice:update')
  removePdf(@Param('id', ParseUUIDPipe) id: string) {
    return this.notices.removePdf(id);
  }

  @Get(':id/pdf')
  @RequirePermissions('notice:view')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    return sendPdf(res, this.storage.open(await this.notices.pdfKey(id, false)));
  }
}

/** Public notice board: no login. */
@ApiTags('Public')
@Public()
@Controller('public/notices')
export class PublicNoticeController {
  constructor(
    private readonly notices: NoticeService,
    private readonly storage: StorageService,
  ) {}

  @Get()
  list(@Query(new ZodPipe(publicQuery)) q: z.output<typeof publicQuery>) {
    return this.notices.publicList(q.page, q.pageSize);
  }

  @Get(':id/pdf')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    return sendPdf(res, this.storage.open(await this.notices.pdfKey(id, true)));
  }
}
