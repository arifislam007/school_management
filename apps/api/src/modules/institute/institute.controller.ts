import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Put,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { instituteSchema, type InstituteInput } from '@school/shared';
import type { Response } from 'express';
import path from 'node:path';
import { Public, RequirePermissions } from '../../common/auth/decorators';
import { IMAGE_MIME, SIGNATURE_MAX_BYTES } from '../../common/storage/signature-image';
import { StorageService } from '../../common/storage/storage.service';
import { ApiZodBody, ZodPipe } from '../../common/validation/zod';
import { InstituteService, LOGO_MAX_BYTES } from './institute.service';

const MIME_BY_EXT: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

@ApiTags('Institute')
@Controller('institute')
export class InstituteController {
  constructor(
    private readonly institute: InstituteService,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get('public')
  publicProfile() {
    return this.institute.publicProfile();
  }

  @Public()
  @Get('public/logo')
  async publicLogo(@Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const key = await this.institute.publicLogoKey();
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(this.storage.open(key), { type: MIME_BY_EXT[path.extname(key)] ?? 'application/octet-stream' });
  }

  @ApiBearerAuth()
  @Get()
  @RequirePermissions('institute:view')
  current() {
    return this.institute.current();
  }

  @ApiBearerAuth()
  @Put()
  @RequirePermissions('institute:update')
  @ApiZodBody(instituteSchema)
  update(@Body(new ZodPipe(instituteSchema)) body: InstituteInput) {
    return this.institute.update(body);
  }

  @ApiBearerAuth()
  @Post('logo')
  @RequirePermissions('institute:update')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: LOGO_MAX_BYTES + 1 } }))
  uploadLogo(@UploadedFile() file: Express.Multer.File | undefined) {
    return this.institute.setLogo(file);
  }

  /** Head teacher's signature for printed documents. */
  @ApiBearerAuth()
  @Post('head-signature')
  @RequirePermissions('institute:update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: SIGNATURE_MAX_BYTES + 1 } }))
  uploadHeadSignature(@UploadedFile() file: Express.Multer.File | undefined) {
    return this.institute.setHeadSignature(file);
  }

  @ApiBearerAuth()
  @Delete('head-signature')
  @HttpCode(204)
  @RequirePermissions('institute:update')
  removeHeadSignature() {
    return this.institute.removeHeadSignature();
  }

  @ApiBearerAuth()
  @Get('head-signature')
  @RequirePermissions('institute:view')
  async headSignature(@Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const key = await this.institute.headSignatureKey();
    res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(this.storage.open(key), { type: IMAGE_MIME[key.split('.').pop() ?? ''] ?? 'application/octet-stream' });
  }
}
