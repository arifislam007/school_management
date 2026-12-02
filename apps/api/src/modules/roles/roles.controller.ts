import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { roleSchema, type RoleInput } from '@school/shared';
import { RequirePermissions } from '../../common/auth/decorators';
import { ApiZodBody, ZodPipe } from '../../common/validation/zod';
import { RolesService } from './roles.service';

const updateRoleSchema = roleSchema.partial();

@ApiTags('Roles & Permissions')
@ApiBearerAuth()
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /** The full menu × action permission catalog, used to render the permission matrix. */
  @Get('permission-catalog')
  @RequirePermissions('roles:view')
  catalog() {
    return this.roles.catalog();
  }

  @Get()
  @RequirePermissions('roles:view')
  list() {
    return this.roles.list();
  }

  @Get(':id')
  @RequirePermissions('roles:view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.roles.get(id);
  }

  @Post()
  @RequirePermissions('roles:create')
  @ApiZodBody(roleSchema)
  create(@Body(new ZodPipe(roleSchema)) body: RoleInput) {
    return this.roles.create(body);
  }

  @Patch(':id')
  @RequirePermissions('roles:update')
  @ApiZodBody(updateRoleSchema)
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateRoleSchema)) body: Partial<RoleInput>) {
    return this.roles.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('roles:delete')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.roles.remove(id);
  }
}
