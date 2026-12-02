import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { normalizeBdMobile, EVENTS, type AdmissionPaidEvent, type AttendanceAbsentEvent, type ResultPublishedEvent, type StudentRegisteredEvent } from '@school/shared';
import { RequestContext } from '../../common/context/request-context';
import { PrismaService } from '../../common/prisma/prisma.service';
import { SmsSettingsService } from './sms-settings.service';
import { SmsService } from './sms.service';

/**
 * Automatic SMS. Each event can be switched on or off (and its text edited) in SMS settings.
 * Runs after the request has finished, so a slow gateway never delays saving attendance.
 */
@Injectable()
export class SmsEventsListener {
  private readonly logger = new Logger(SmsEventsListener.name);

  constructor(
    private readonly sms: SmsService,
    private readonly settings: SmsSettingsService,
    private readonly prisma: PrismaService,
  ) {}

  @OnEvent(EVENTS.attendanceAbsent, { async: true, promisify: true })
  async onAbsent(event: AttendanceAbsentEvent): Promise<void> {
    await this.run(event.instituteId, 'attendance', async () => {
      const cfg = await this.settings.eventSettings();
      for (const status of ['ABSENT', 'LATE'] as const) {
        const setting = status === 'ABSENT' ? cfg.attendance_absent : cfg.attendance_late;
        const ids = event.students.filter((s) => s.status === status).map((s) => s.studentId);
        if (!setting.enabled || !ids.length) continue;
        const { recipients } = await this.sms.studentRecipients({ sectionId: event.sectionId, studentId: { in: ids } });
        // Enrollment may exist in several years; keep one message per student.
        const unique = [...new Map(recipients.map((r) => [r.id, { ...r, vars: { ...r.vars, date: event.date } }])).values()];
        if (unique.length) {
          await this.sms.queue('EVENT', `${status === 'ABSENT' ? 'Absent' : 'Late'} ${event.date}`, unique, setting.body, false, false);
        }
      }
    });
  }

  @OnEvent(EVENTS.studentRegistered, { async: true, promisify: true })
  async onRegistered(event: StudentRegisteredEvent): Promise<void> {
    await this.run(event.instituteId, 'registration', async () => {
      const setting = (await this.settings.eventSettings()).student_registered;
      if (!setting.enabled || !event.studentIds.length) return;
      const year = await this.prisma.db.academicYear.findFirst({ where: { isCurrent: true } });
      const { recipients } = await this.sms.studentRecipients({ studentId: { in: event.studentIds }, ...(year ? { academicYearId: year.id } : {}) });
      if (recipients.length) await this.sms.queue('EVENT', 'Registration', recipients, setting.body, false, false);
    });
  }

  @OnEvent(EVENTS.resultPublished, { async: true, promisify: true })
  async onResultPublished(event: ResultPublishedEvent): Promise<void> {
    await this.run(event.instituteId, 'result', async () => {
      const setting = (await this.settings.eventSettings()).result_published;
      if (!setting.enabled) return;
      const exam = await this.prisma.db.exam.findFirst({ where: { id: event.examId } });
      if (!exam) return;
      const results = await this.prisma.db.resultSummary.findMany({ where: { examId: event.examId, classId: event.classId } });
      const gpaOf = new Map(results.map((r) => [r.studentId, Number(r.gpa).toFixed(2)]));
      const { recipients } = await this.sms.studentRecipients({ academicYearId: exam.academicYearId, classId: event.classId, studentId: { in: [...gpaOf.keys()] } });
      const withGpa = recipients.map((r) => ({ ...r, vars: { ...r.vars, gpa: gpaOf.get(r.id!) ?? '', exam: exam.name } }));
      if (withGpa.length) await this.sms.queue('EVENT', `Result: ${exam.name}`, withGpa, setting.body, false, false);
    });
  }

  @OnEvent(EVENTS.admissionPaid, { async: true, promisify: true })
  async onAdmissionPaid(event: AdmissionPaidEvent): Promise<void> {
    await this.run(event.instituteId, 'admission', async () => {
      const setting = (await this.settings.eventSettings()).admission_paid;
      if (!setting.enabled) return;
      const app = await this.prisma.db.admissionApplication.findFirst({ where: { id: event.applicationId } });
      const mobile = normalizeBdMobile(app?.guardianMobile) ?? normalizeBdMobile(app?.mobile);
      if (!app || !mobile) return;
      const school = (await this.prisma.db.institute.findFirst({ select: { name: true } }))?.name ?? '';
      await this.sms.queue(
        'EVENT',
        `Admission paid ${app.applicationNo}`,
        [{ type: 'NUMBER', name: app.name, mobile, vars: { id: app.applicationNo, name: app.name, amount: Number(app.fee), school } }],
        setting.body,
        false,
        false,
      );
    });
  }

  private async run(instituteId: string, what: string, fn: () => Promise<void>) {
    try {
      await RequestContext.run({ instituteId, userName: 'Automatic SMS' }, fn);
    } catch (err) {
      this.logger.error({ err, instituteId }, `Automatic ${what} SMS failed`);
    }
  }
}
