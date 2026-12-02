import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { RequirePermissions } from '../../common/auth/decorators';
import { XLSX_MIME } from '../../common/excel/excel';
import { StorageService } from '../../common/storage/storage.service';
import { ZodPipe } from '../../common/validation/zod';
import { MIGRATION_MAX_BYTES, MigrationService } from './migration.service';

const mappingSchema = z.object({ mapping: z.record(z.string(), z.string().nullable()) });

/** Legacy data import wizard (Sheba Shikkha): upload → map → validate → commit → report. */
@ApiTags('Data Migration')
@ApiBearerAuth()
@Controller('migration')
export class MigrationController {
  constructor(
    private readonly migration: MigrationService,
    private readonly storage: StorageService,
  ) {}

  @Get('entities')
  @RequirePermissions('migration:view')
  overview() {
    return this.migration.overview();
  }

  @Get('entities/:entity/template')
  @RequirePermissions('migration:view')
  async template(@Param('entity') entity: string, @Res({ passthrough: true }) res: Response) {
    const buffer = await this.migration.template(entity);
    res.setHeader('Content-Type', XLSX_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="migration-${entity.replace(/\W/g, '')}-template.xlsx"`);
    return new StreamableFile(buffer);
  }

  @Get('runs')
  @RequirePermissions('migration:view')
  list(@Query('entity') entity?: string) {
    return this.migration.list(entity);
  }

  @Post('entities/:entity/runs')
  @RequirePermissions('migration:run')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MIGRATION_MAX_BYTES + 1 } }))
  upload(@Param('entity') entity: string, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.migration.upload(entity, file);
  }

  @Get('runs/:id')
  @RequirePermissions('migration:view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.migration.get(id);
  }

  @Put('runs/:id/mapping')
  @RequirePermissions('migration:run')
  validate(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(mappingSchema)) body: z.infer<typeof mappingSchema>) {
    return this.migration.validate(id, body.mapping);
  }

  @Post('runs/:id/commit')
  @RequirePermissions('migration:run')
  commit(@Param('id', ParseUUIDPipe) id: string) {
    return this.migration.commit(id);
  }

  @Get('runs/:id/report')
  @RequirePermissions('migration:view')
  async report(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const report = await this.migration.report(id);
    res.setHeader('Content-Type', XLSX_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="${report.name}"`);
    return 'key' in report ? new StreamableFile(this.storage.open(report.key)) : new StreamableFile(report.buffer);
  }
}
