import { Module } from '@nestjs/common';
import { AttendanceReportJob } from './attendance-report.job';
import { AttendanceSettingsService } from './attendance-settings.service';
import { AttendanceController, AttendanceSettingsController, DevicePunchController } from './attendance.controller';
import { AttendanceService } from './attendance.service';

@Module({
  controllers: [AttendanceController, AttendanceSettingsController, DevicePunchController],
  providers: [AttendanceService, AttendanceSettingsService, AttendanceReportJob],
  exports: [AttendanceService],
})
export class AttendanceModule {}
