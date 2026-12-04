import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  adminResetPasswordSchema,
  createUserSchema,
  paginationSchema,
  updateUserSchema,
  userTypeSchema,
  type AuthUser,
  type CreateUserInput,
  type UpdateUserInput,
} from '@school/shared';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { IMAGE_MIME, SIGNATURE_MAX_BYTES } from '../../common/storage/signature-image';
import { StorageService } from '../../common/storage/storage.service';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../../common/validation/zod';
import { UsersService, type UserListQuery } from './users.service';

const listQuerySchema = paginationSchema.extend({
  userType: userTypeSchema.optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  roleId: z.string().uuid().optional(),
});

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly storage: StorageService,
  ) {}

  @Get()
  @RequirePermissions('users:view')
  @ApiZodQuery(listQuerySchema)
  list(@Query(new ZodPipe(listQuerySchema)) q: UserListQuery) {
    return this.users.list(q);
  }

  // ---------------------------------------------------------------- own signature (any logged-in user)

  @Get('me/signature')
  async mySignature(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    return this.signatureFile(await this.users.signatureKey(user.id), res);
  }

  @Post('me/signature')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: SIGNATURE_MAX_BYTES + 1 } }))
  uploadMySignature(@CurrentUser() user: AuthUser, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.users.setSignature(user.id, file);
  }

  @Delete('me/signature')
  @HttpCode(204)
  removeMySignature(@CurrentUser() user: AuthUser) {
    return this.users.removeSignature(user.id);
  }

  // ---------------------------------------------------------------- any user's signature (admins)

  @Get(':id/signature')
  @RequirePermissions('users:view')
  async signature(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    return this.signatureFile(await this.users.signatureKey(id), res);
  }

  @Post(':id/signature')
  @RequirePermissions('users:update')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: SIGNATURE_MAX_BYTES + 1 } }))
  uploadSignature(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.users.setSignature(id, file);
  }

  @Delete(':id/signature')
  @HttpCode(204)
  @RequirePermissions('users:update')
  removeSignature(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.removeSignature(id);
  }

  private signatureFile(key: string, res: Response) {
    res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(this.storage.open(key), { type: IMAGE_MIME[key.split('.').pop() ?? ''] ?? 'application/octet-stream' });
  }

  @Get(':id')
  @RequirePermissions('users:view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Post()
  @RequirePermissions('users:create')
  @ApiZodBody(createUserSchema)
  create(@Body(new ZodPipe(createUserSchema)) body: CreateUserInput) {
    return this.users.create(body);
  }

  @Patch(':id')
  @RequirePermissions('users:update')
  @ApiZodBody(updateUserSchema)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateUserSchema)) body: UpdateUserInput,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.users.update(id, body, actor);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('users:delete')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: AuthUser) {
    return this.users.remove(id, actor);
  }

  @Post(':id/reset-password')
  @HttpCode(204)
  @RequirePermissions('users:update')
  @ApiZodBody(adminResetPasswordSchema)
  resetPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(adminResetPasswordSchema)) body: { newPassword: string },
  ) {
    return this.users.adminResetPassword(id, body.newPassword);
  }
}
