import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  deviceMappingSchema,
  devicePunchSchema,
  deviceSchema,
  holidaySchema,
  isoDate,
  leaveSchema,
  periodSchema,
  saveSheetSchema,
  timeConfigSchema,
  type AuthUser,
} from '@school/shared';
import { z } from 'zod';
import { CurrentUser, Public, RequirePermissions } from '../../common/auth/decorators';
import { ApiZodBody, ZodPipe } from '../../common/validation/zod';
import { JobsService } from '../jobs/jobs.service';
import { ATTENDANCE_REPORT_JOB } from './attendance-report.job';
import { AttendanceSettingsService } from './attendance-settings.service';
import { AttendanceService } from './attendance.service';

const uuid = z.string().uuid().optional();
const sheetQuery = z.object({ sectionId: z.string().uuid(), date: isoDate, periodId: uuid });
const dailyQuery = z.object({ date: isoDate, classId: uuid, shiftId: uuid, sectionId: uuid, status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'LEAVE', 'NOT_TAKEN']).optional() });
const monthlyQuery = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/, 'Use a month like 2026-03'), sectionId: z.string().uuid() });
const rangeQuery = z.object({ from: isoDate, to: isoDate, classId: uuid, shiftId: uuid });
const leaveQuery = z.object({ studentId: uuid, from: isoDate.optional(), to: isoDate.optional() });
const exportBody = z.object({
  report: z.enum(['daily', 'daily-summary', 'monthly', 'sections']),
  params: z.record(z.string(), z.string()),
});

@ApiTags('Attendance')
@ApiBearerAuth()
@Controller('attendance')
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly jobs: JobsService,
  ) {}

  @Get('sheet')
  @RequirePermissions('attendance:view')
  sheet(@CurrentUser() user: AuthUser, @Query(new ZodPipe(sheetQuery)) q: z.infer<typeof sheetQuery>) {
    return this.attendance.sheet(user, q.sectionId, q.date, q.periodId);
  }

  @Put('sheet')
  @RequirePermissions('attendance:create')
  @ApiZodBody(saveSheetSchema)
  save(@CurrentUser() user: AuthUser, @Body(new ZodPipe(saveSheetSchema)) body: z.output<typeof saveSheetSchema>) {
    return this.attendance.save(user, body);
  }

  @Delete('sheet')
  @RequirePermissions('attendance:delete')
  removeSheet(@CurrentUser() user: AuthUser, @Query(new ZodPipe(sheetQuery)) q: z.infer<typeof sheetQuery>) {
    return this.attendance.removeSheet(user, q.sectionId, q.date, q.periodId);
  }

  @Get('reports/daily')
  @RequirePermissions('attendance:view')
  daily(@CurrentUser() user: AuthUser, @Query(new ZodPipe(dailyQuery)) q: z.infer<typeof dailyQuery>) {
    return this.attendance.dailyDetails(user, q.date, q);
  }

  @Get('reports/daily-summary')
  @RequirePermissions('attendance:view')
  dailySummary(@CurrentUser() user: AuthUser, @Query(new ZodPipe(dailyQuery)) q: z.infer<typeof dailyQuery>) {
    return this.attendance.dailySummary(user, q.date, q);
  }

  @Get('reports/monthly')
  @RequirePermissions('attendance:view')
  monthly(@CurrentUser() user: AuthUser, @Query(new ZodPipe(monthlyQuery)) q: z.infer<typeof monthlyQuery>) {
    return this.attendance.monthlyDetails(user, q.month, q.sectionId);
  }

  @Get('reports/sections')
  @RequirePermissions('attendance:view')
  sections(@CurrentUser() user: AuthUser, @Query(new ZodPipe(rangeQuery)) q: z.infer<typeof rangeQuery>) {
    return this.attendance.sectionSummary(user, q.from, q.to, q);
  }

  @Post('reports/export')
  @RequirePermissions('attendance:export')
  exportReport(@Body(new ZodPipe(exportBody)) body: z.infer<typeof exportBody>) {
    return this.jobs.enqueue(ATTENDANCE_REPORT_JOB, body, { title: `Attendance report (${body.report})` });
  }
}

/** Settings: periods, school times, holidays, devices, card mapping, leave. */
@ApiTags('Attendance Settings')
@ApiBearerAuth()
@Controller('attendance/settings')
export class AttendanceSettingsController {
  constructor(private readonly settings: AttendanceSettingsService) {}

  @Get('periods')
  @RequirePermissions('attendance:view')
  periods() {
    return this.settings.periods();
  }
  @Post('periods')
  @RequirePermissions('attendance:settings')
  createPeriod(@Body(new ZodPipe(periodSchema)) body: z.output<typeof periodSchema>) {
    return this.settings.savePeriod(body);
  }
  @Patch('periods/:id')
  @RequirePermissions('attendance:settings')
  updatePeriod(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(periodSchema)) body: z.output<typeof periodSchema>) {
    return this.settings.savePeriod(body, id);
  }
  @Delete('periods/:id')
  @HttpCode(204)
  @RequirePermissions('attendance:settings')
  removePeriod(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.removePeriod(id);
  }

  @Get('times')
  @RequirePermissions('attendance:view')
  times() {
    return this.settings.timeConfigs();
  }
  @Put('times')
  @RequirePermissions('attendance:settings')
  saveTimes(@Body(new ZodPipe(timeConfigSchema)) body: z.output<typeof timeConfigSchema>) {
    return this.settings.saveTimeConfig(body);
  }

  @Get('holidays')
  @RequirePermissions('attendance:view')
  holidays(@Query('year') year?: string) {
    return this.settings.holidays(year);
  }
  @Post('holidays')
  @RequirePermissions('attendance:settings')
  createHoliday(@Body(new ZodPipe(holidaySchema)) body: z.output<typeof holidaySchema>) {
    return this.settings.saveHoliday(body);
  }
  @Patch('holidays/:id')
  @RequirePermissions('attendance:settings')
  updateHoliday(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(holidaySchema)) body: z.output<typeof holidaySchema>) {
    return this.settings.saveHoliday(body, id);
  }
  @Delete('holidays/:id')
  @HttpCode(204)
  @RequirePermissions('attendance:settings')
  removeHoliday(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.removeHoliday(id);
  }

  @Get('devices')
  @RequirePermissions('attendance:settings')
  devices() {
    return this.settings.devices();
  }
  @Post('devices')
  @RequirePermissions('attendance:settings')
  createDevice(@Body(new ZodPipe(deviceSchema)) body: z.output<typeof deviceSchema>) {
    return this.settings.createDevice(body);
  }
  @Patch('devices/:id')
  @RequirePermissions('attendance:settings')
  updateDevice(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(deviceSchema)) body: z.output<typeof deviceSchema>) {
    return this.settings.updateDevice(id, body);
  }
  @Post('devices/:id/rotate-key')
  @RequirePermissions('attendance:settings')
  rotate(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.rotateDeviceKey(id);
  }
  @Delete('devices/:id')
  @HttpCode(204)
  @RequirePermissions('attendance:settings')
  removeDevice(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.removeDevice(id);
  }

  @Get('mappings')
  @RequirePermissions('attendance:settings')
  mappings(@Query('search') search?: string) {
    return this.settings.mappings(search);
  }
  @Post('mappings')
  @RequirePermissions('attendance:settings')
  createMapping(@Body(new ZodPipe(deviceMappingSchema)) body: z.output<typeof deviceMappingSchema>) {
    return this.settings.createMapping(body);
  }
  @Post('mappings/import')
  @RequirePermissions('attendance:settings')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  importMappings(@UploadedFile() file: Express.Multer.File | undefined) {
    return this.settings.importMappings(file);
  }
  @Delete('mappings/:id')
  @HttpCode(204)
  @RequirePermissions('attendance:settings')
  removeMapping(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.removeMapping(id);
  }

  @Get('leaves')
  @RequirePermissions('attendance:view')
  leaves(@Query(new ZodPipe(leaveQuery)) q: z.infer<typeof leaveQuery>) {
    return this.settings.leaves(q);
  }
  @Post('leaves')
  @RequirePermissions('attendance:create')
  createLeave(@Body(new ZodPipe(leaveSchema)) body: z.output<typeof leaveSchema>) {
    return this.settings.createLeave(body);
  }
  @Delete('leaves/:id')
  @HttpCode(204)
  @RequirePermissions('attendance:delete')
  removeLeave(@Param('id', ParseUUIDPipe) id: string) {
    return this.settings.removeLeave(id);
  }
}

/** Biometric / RFID machines push punches here with their API key. No user login involved. */
@ApiTags('Attendance Devices')
@Controller('devices')
export class DevicePunchController {
  constructor(private readonly attendance: AttendanceService) {}

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('punch')
  @HttpCode(200)
  @ApiHeader({ name: 'x-device-key', required: true })
  @ApiZodBody(devicePunchSchema)
  punch(@Headers('x-device-key') key: string | undefined, @Body(new ZodPipe(devicePunchSchema)) body: z.output<typeof devicePunchSchema>) {
    return this.attendance.devicePunch(key, body);
  }
}
