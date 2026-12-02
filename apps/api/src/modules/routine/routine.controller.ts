import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { routinePeriodSchema, routineSaveSchema, type AuthUser } from '@school/shared';
import { z } from 'zod';
import { CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { ApiZodBody, ZodPipe } from '../../common/validation/zod';
import { RoutineService } from './routine.service';

const gridQuery = z.object({ academicYearId: z.string().uuid(), sectionId: z.string().uuid() });
const teacherQuery = z.object({ academicYearId: z.string().uuid(), teacherId: z.string().uuid().optional() });

@ApiTags('Routine')
@ApiBearerAuth()
@Controller('routines')
export class RoutineController {
  constructor(private readonly routine: RoutineService) {}

  @Get('teachers')
  @RequirePermissions('routine:view')
  teachers() {
    return this.routine.teachers();
  }

  @Get('periods')
  @RequirePermissions('routine:view')
  periods(@Query('shiftId') shiftId?: string) {
    return this.routine.periods(shiftId && /^[0-9a-f-]{36}$/i.test(shiftId) ? shiftId : undefined);
  }

  @Post('periods')
  @RequirePermissions('routine:create')
  createPeriod(@Body(new ZodPipe(routinePeriodSchema)) body: z.output<typeof routinePeriodSchema>) {
    return this.routine.savePeriod(body);
  }

  @Patch('periods/:id')
  @RequirePermissions('routine:update')
  updatePeriod(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(routinePeriodSchema)) body: z.output<typeof routinePeriodSchema>) {
    return this.routine.savePeriod(body, id);
  }

  @Delete('periods/:id')
  @HttpCode(204)
  @RequirePermissions('routine:delete')
  removePeriod(@Param('id', ParseUUIDPipe) id: string) {
    return this.routine.removePeriod(id);
  }

  @Get('class')
  @RequirePermissions('routine:view')
  classRoutine(@Query(new ZodPipe(gridQuery)) q: z.infer<typeof gridQuery>) {
    return this.routine.classRoutine(q.academicYearId, q.sectionId);
  }

  /** Checks for teacher/room clashes without saving. */
  @Post('class/check')
  @RequirePermissions('routine:view')
  @ApiZodBody(routineSaveSchema)
  check(@Body(new ZodPipe(routineSaveSchema)) body: z.output<typeof routineSaveSchema>) {
    return this.routine.findClashes(body);
  }

  @Put('class')
  @RequirePermissions('routine:update')
  @ApiZodBody(routineSaveSchema)
  save(@CurrentUser() user: AuthUser, @Body(new ZodPipe(routineSaveSchema)) body: z.output<typeof routineSaveSchema>) {
    return this.routine.save(user, body);
  }

  /** A teacher's weekly routine. Without teacherId: your own. */
  @Get('teacher')
  @RequirePermissions('routine:view')
  teacher(@CurrentUser() user: AuthUser, @Query(new ZodPipe(teacherQuery)) q: z.infer<typeof teacherQuery>) {
    return this.routine.teacherRoutine(q.academicYearId, q.teacherId ?? user.id);
  }
}
