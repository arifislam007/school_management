import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { DashboardSummary } from '@school/shared';
import { RequirePermissions } from '../../common/auth/decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { FeeExemptReportService } from '../academic/students/fee-exempt-report.service';
import { StudentsService } from '../academic/students/students.service';
import { AttendanceService } from '../attendance/attendance.service';
import { NoticeService } from '../notice/notice.service';
import { SmsSettingsService } from '../sms/sms-settings.service';

/**
 * Dashboard summary for the current academic year.
 */
@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentsService,
    private readonly attendance: AttendanceService,
    private readonly notices: NoticeService,
    private readonly sms: SmsSettingsService,
    private readonly free: FeeExemptReportService,
  ) {}

  @Get()
  @RequirePermissions('dashboard:view')
  async summary(): Promise<DashboardSummary> {
    const [staffCount, s, today, latestNotices, balance, freeStudents] = await Promise.all([
      this.prisma.db.user.count({ where: { isActive: true } }),
      this.students.summary(),
      this.attendance.today(),
      this.notices.latest(5),
      this.sms.balance(),
      this.free.dashboard(),
    ]);
    return {
      academicYear: s.academicYear,
      totalStudents: s.totalStudents,
      maleStudents: s.maleStudents,
      femaleStudents: s.femaleStudents,
      staffCount,
      classCount: s.classCount,
      sectionCount: s.sectionCount,
      classWiseStudents: s.classWiseStudents,
      smsBalance: { general: balance.general, masking: balance.masking },
      todayAttendance: { present: today.present, absent: today.absent, late: today.late, total: today.total },
      latestNotices,
      freeStudents,
    };
  }
}
