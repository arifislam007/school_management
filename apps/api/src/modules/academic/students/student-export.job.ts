import { Injectable, OnModuleInit } from '@nestjs/common';
import { buildWorkbook } from '../../../common/excel/excel';
import { JobRegistry } from '../../jobs/job-registry';
import { StudentsService, type StudentListQuery } from './students.service';

export const STUDENT_EXPORT_JOB = 'students.export';

type Row = Awaited<ReturnType<StudentsService['list']>>['items'][number];

/** Background job: the student list (with the same filters as the screen) as an Excel file. */
@Injectable()
export class StudentExportJob implements OnModuleInit {
  constructor(
    private readonly registry: JobRegistry,
    private readonly students: StudentsService,
  ) {}

  onModuleInit(): void {
    this.registry.register(STUDENT_EXPORT_JOB, async (job, ctx) => {
      const filters = job.payload as unknown as Omit<StudentListQuery, 'page' | 'pageSize'>;
      const rows: Row[] = [];
      for (let page = 1; ; page++) {
        const res = await this.students.list({ ...filters, page, pageSize: 200 });
        rows.push(...res.items);
        await ctx.progress((rows.length / Math.max(res.total, 1)) * 90);
        if (rows.length >= res.total || !res.items.length) break;
      }
      const year = rows[0]?.enrollment.academicYear.name ?? '';
      const buffer = await buildWorkbook<Row>(
        'Students',
        [
          { header: 'Student ID', width: 14, value: (r) => r.studentCode },
          { header: 'Name', width: 26, value: (r) => r.name },
          { header: 'Name (Bangla)', width: 26, value: (r) => r.nameBn },
          { header: 'Class', width: 12, value: (r) => r.enrollment.class.name },
          { header: 'Shift', width: 10, value: (r) => r.enrollment.shift.name },
          { header: 'Section', width: 10, value: (r) => r.enrollment.section.name },
          { header: 'Roll', width: 8, value: (r) => r.enrollment.roll },
          { header: 'Group', width: 16, value: (r) => r.enrollment.group?.name },
          { header: 'Category', width: 16, value: (r) => r.enrollment.category?.name },
          { header: 'Registration No', width: 16, value: (r) => r.enrollment.registrationNo },
          { header: 'Gender', width: 10, value: (r) => r.gender },
          { header: 'Religion', width: 12, value: (r) => r.religion },
          { header: 'Father Name', width: 22, value: (r) => r.fatherName },
          { header: 'Mother Name', width: 22, value: (r) => r.motherName },
          { header: 'Mobile', width: 14, value: (r) => r.mobile },
          { header: 'Guardian Mobile', width: 14, value: (r) => r.guardianMobile },
          { header: 'Status', width: 10, value: (r) => (r.isActive ? 'Active' : 'Inactive') },
        ],
        rows,
        { title: `Student list ${year} (${rows.length} students)` },
      );
      return {
        result: { count: rows.length },
        file: { buffer, name: `students-${year || 'list'}.xlsx`, extension: 'xlsx' },
      };
    });
  }
}
