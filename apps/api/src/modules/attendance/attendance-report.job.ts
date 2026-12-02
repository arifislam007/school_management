import { Injectable, OnModuleInit } from '@nestjs/common';
import { AuthUserLoader } from '../../common/auth/auth-user.loader';
import { buildWorkbook } from '../../common/excel/excel';
import { JobRegistry } from '../jobs/job-registry';
import { AttendanceService } from './attendance.service';

export const ATTENDANCE_REPORT_JOB = 'attendance.report';
export type AttendanceReport = 'daily' | 'daily-summary' | 'monthly' | 'sections';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Background job: any attendance report as an Excel file, with the same data as on screen. */
@Injectable()
export class AttendanceReportJob implements OnModuleInit {
  constructor(
    private readonly registry: JobRegistry,
    private readonly attendance: AttendanceService,
    private readonly users: AuthUserLoader,
  ) {}

  onModuleInit(): void {
    this.registry.register(ATTENDANCE_REPORT_JOB, async (job) => {
      const { report, params } = job.payload as { report: AttendanceReport; params: Record<string, any> };
      const user = await this.users.load(job.createdBy!);
      if (!user) throw new Error('The user who started this export no longer has access');

      if (report === 'daily') {
        const data = await this.attendance.dailyDetails(user, params.date, params);
        const buffer = await buildWorkbook('Daily', [
          { header: 'Class', value: (r: any) => r.class },
          { header: 'Shift', value: (r: any) => r.shift },
          { header: 'Section', width: 10, value: (r: any) => r.section },
          { header: 'Roll', width: 8, value: (r: any) => r.roll },
          { header: 'Student ID', value: (r: any) => r.studentCode },
          { header: 'Name', width: 26, value: (r: any) => r.name },
          { header: 'Status', value: (r: any) => r.status },
          { header: 'In', width: 8, value: (r: any) => r.inAt },
          { header: 'Out', width: 8, value: (r: any) => r.outAt },
          { header: 'Guardian mobile', value: (r: any) => r.guardianMobile },
        ], data.rows, { title: `Daily attendance ${data.date}` });
        return { result: { rows: data.rows.length }, file: { buffer, name: `attendance-${data.date}.xlsx`, extension: 'xlsx' } };
      }

      if (report === 'daily-summary') {
        const data = await this.attendance.dailySummary(user, params.date, params);
        const rows = [...data.sections, { class: 'Total', shift: '', section: '', ...data.totals }];
        const buffer = await buildWorkbook('Summary', summaryColumns(true), rows, { title: `Attendance summary ${data.date}` });
        return { file: { buffer, name: `attendance-summary-${data.date}.xlsx`, extension: 'xlsx' } };
      }

      if (report === 'monthly') {
        const data = await this.attendance.monthlyDetails(user, params.month, params.sectionId);
        const short = { PRESENT: 'P', ABSENT: 'A', LATE: 'L', LEAVE: 'Lv' } as const;
        const buffer = await buildWorkbook('Monthly', [
          { header: 'Roll', width: 6, value: (s: any) => s.roll },
          { header: 'Student ID', value: (s: any) => s.studentCode },
          { header: 'Name', width: 24, value: (s: any) => s.name },
          ...data.days.map((d) => ({
            header: d.date.slice(8),
            width: 4,
            value: (s: any) => (d.holiday ? 'H' : s.marks[d.date] ? short[s.marks[d.date] as keyof typeof short] : ''),
          })),
          { header: 'Present', width: 8, value: (s: any) => s.present },
          { header: 'Late', width: 6, value: (s: any) => s.late },
          { header: 'Absent', width: 8, value: (s: any) => s.absent },
          { header: 'Leave', width: 7, value: (s: any) => s.leave },
          { header: '%', width: 6, value: (s: any) => s.percent },
        ], data.students, { title: `${data.section.label}: ${data.month} (working days ${data.workingDays})` });
        return { file: { buffer, name: `attendance-${data.month}.xlsx`, extension: 'xlsx' } };
      }

      const data = await this.attendance.sectionSummary(user, params.from, params.to, params);
      const buffer = await buildWorkbook('Sections', summaryColumns(false), data.sections, { title: `Section attendance ${data.from} to ${data.to}` });
      return { file: { buffer, name: `attendance-sections-${data.from}-${data.to}.xlsx`, extension: 'xlsx' } };
    });
  }
}

function summaryColumns(daily: boolean) {
  return [
    { header: 'Class', value: (r: any) => r.class },
    { header: 'Shift', value: (r: any) => r.shift },
    { header: 'Section', width: 10, value: (r: any) => r.section },
    { header: 'Students', width: 10, value: (r: any) => (daily ? r.total : r.students) },
    ...(daily ? [{ header: 'Not taken', width: 10, value: (r: any) => r.notTaken }] : [{ header: 'Working days', width: 12, value: (r: any) => r.workingDays }]),
    { header: 'Present', width: 9, value: (r: any) => r.present },
    { header: 'Late', width: 7, value: (r: any) => r.late },
    { header: 'Absent', width: 8, value: (r: any) => r.absent },
    { header: 'Leave', width: 7, value: (r: any) => r.leave },
    { header: 'Attendance %', width: 13, value: (r: any) => r.percent },
  ];
}
