import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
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
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../../common/auth/decorators';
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
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('users:view')
  @ApiZodQuery(listQuerySchema)
  list(@Query(new ZodPipe(listQuerySchema)) q: UserListQuery) {
    return this.users.list(q);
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
