import { Injectable, OnModuleInit } from '@nestjs/common';
import { buildWorkbook } from '../../common/excel/excel';
import { JobRegistry } from '../jobs/job-registry';
import { AdmissionService } from './admission.service';

export const ADMISSION_EXPORT_JOB = 'admission.export';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Background job: the applicant list (with the same filters as on screen) as Excel. */
@Injectable()
export class AdmissionExportJob implements OnModuleInit {
  constructor(
    private readonly registry: JobRegistry,
    private readonly admission: AdmissionService,
  ) {}

  onModuleInit(): void {
    this.registry.register(ADMISSION_EXPORT_JOB, async (job) => {
      const rows = await this.admission.listAll(job.payload as any);
      const buffer = await buildWorkbook(
        'Applications',
        [
          { header: 'Application no', value: (r: any) => r.applicationNo },
          { header: 'Name', width: 26, value: (r: any) => r.name },
          { header: 'Class', value: (r: any) => r.class },
          { header: 'Group', value: (r: any) => r.group },
          { header: 'Shift', value: (r: any) => r.shift },
          { header: 'Gender', width: 9, value: (r: any) => r.gender },
          { header: 'Date of birth', value: (r: any) => r.dateOfBirth },
          { header: 'Mobile', value: (r: any) => r.mobile },
          { header: "Father's name", width: 22, value: (r: any) => r.fatherName },
          { header: "Mother's name", width: 22, value: (r: any) => r.motherName },
          { header: 'Birth reg. no', value: (r: any) => r.birthRegNo },
          { header: 'Previous school', width: 24, value: (r: any) => r.previousSchool },
          { header: 'Status', value: (r: any) => r.status },
          { header: 'Fee', width: 9, value: (r: any) => r.fee },
          { header: 'Paid at', value: (r: any) => (r.paidAt ? new Date(r.paidAt).toISOString().slice(0, 16).replace('T', ' ') : '') },
          { header: 'Submitted', value: (r: any) => new Date(r.createdAt).toISOString().slice(0, 16).replace('T', ' ') },
        ],
        rows,
        { title: 'Admission applications' },
      );
      return { result: { rows: rows.length }, file: { buffer, name: 'admission-applications.xlsx', extension: 'xlsx' } };
    });
  }
}
