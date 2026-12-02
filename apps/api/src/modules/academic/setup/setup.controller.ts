import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import { SETUP_ENTITIES } from '@school/shared';
import { RequirePermissions } from '../../../common/auth/decorators';
import { SetupService } from './setup.service';

const entityParam = ApiParam({ name: 'entity', enum: SETUP_ENTITIES });

@ApiTags('Academic Setup')
@ApiBearerAuth()
@Controller('academic/setup')
export class SetupController {
  constructor(private readonly setup: SetupService) {}

  /** Lookup lists for dropdowns. Available to every logged-in user. */
  @Get('options')
  options() {
    return this.setup.options();
  }

  @Get('teachers')
  @RequirePermissions('academic_setup:view')
  teachers() {
    return this.setup.teachers();
  }

  @Get(':entity')
  @entityParam
  @RequirePermissions('academic_setup:view')
  list(@Param('entity') entity: string, @Query() query: Record<string, string | undefined>) {
    return this.setup.list(entity, query);
  }

  @Post(':entity')
  @entityParam
  @RequirePermissions('academic_setup:create')
  create(@Param('entity') entity: string, @Body() body: unknown) {
    return this.setup.create(entity, body);
  }

  @Patch(':entity/:id')
  @entityParam
  @RequirePermissions('academic_setup:update')
  update(@Param('entity') entity: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.setup.update(entity, id, body);
  }

  @Delete(':entity/:id')
  @HttpCode(204)
  @entityParam
  @RequirePermissions('academic_setup:delete')
  remove(@Param('entity') entity: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.setup.remove(entity, id);
  }
}
