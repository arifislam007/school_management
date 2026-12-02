import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { normalizeBdMobile, renderSms, smsLength, type smsSendSchema } from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { dhakaDateString } from '../../common/dates';
import { parseSpreadsheet } from '../../common/excel/excel';
import { paginated } from '../../common/pagination';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JobRegistry } from '../jobs/job-registry';
import { JobsService } from '../jobs/jobs.service';
import { SmsSettingsService } from './sms-settings.service';

export const SMS_SEND_JOB = 'sms.send';
const SEND_DELAY_MS = 60; // ~16 SMS per second
const MAX_TRIES = 3;

export interface Recipient {
  type: 'STUDENT' | 'STAFF' | 'NUMBER';
  id?: string;
  name?: string;
  mobile: string;
  vars: Record<string, string | number | null | undefined>;
}

type SendInput = z.output<typeof smsSendSchema>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

@Injectable()
export class SmsService implements OnModuleInit {
  private readonly logger = new Logger(SmsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SmsSettingsService,
    private readonly jobs: JobsService,
    private readonly registry: JobRegistry,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.registry.register(SMS_SEND_JOB, async (job, ctx) => this.processBatch((job.payload as { batchId: string }).batchId, (p) => ctx.progress(p)));
  }

  private get db() {
    return this.prisma.db;
  }

  private async schoolName() {
    return (await this.db.institute.findFirst({ select: { name: true } }))?.name ?? '';
  }

  // ---------------------------------------------------------------- recipients

  /** Students with template values, using the guardian mobile (or the student's own). */
  async studentRecipients(where: Prisma.StudentEnrollmentWhereInput): Promise<{ recipients: Recipient[]; skipped: number }> {
    const school = await this.schoolName();
    const rows = await this.db.studentEnrollment.findMany({
      where: { ...where, student: { deletedAt: null, isActive: true } },
      include: { student: true, class: true, section: true },
      orderBy: [{ class: { numericValue: 'asc' } }, { section: { name: 'asc' } }, { roll: 'asc' }],
    });
    const recipients: Recipient[] = [];
    let skipped = 0;
    for (const e of rows) {
      const mobile = normalizeBdMobile(e.student.guardianMobile) ?? normalizeBdMobile(e.student.mobile);
      if (!mobile) {
        skipped++;
        continue;
      }
      recipients.push({
        type: 'STUDENT',
        id: e.studentId,
        name: e.student.name,
        mobile,
        vars: { name: e.student.name, id: e.student.studentCode, roll: e.roll, class: e.class.name, section: e.section.name, school, date: dhakaDateString() },
      });
    }
    return { recipients, skipped };
  }

  async resolve(input: SendInput): Promise<{ recipients: Recipient[]; skipped: number }> {
    const school = await this.schoolName();
    if (input.audience === 'STUDENTS') {
      const yearId = input.academicYearId ?? (await this.db.academicYear.findFirst({ where: { isCurrent: true } }))?.id;
      if (!yearId) throw new BadRequestException('No current academic year');
      return this.studentRecipients({
        academicYearId: yearId,
        ...(input.classIds.length ? { classId: { in: input.classIds } } : {}),
        ...(input.sectionIds.length ? { sectionId: { in: input.sectionIds } } : {}),
        ...(input.groupIds.length ? { groupId: { in: input.groupIds } } : {}),
        ...(input.studentIds.length ? { studentId: { in: input.studentIds } } : {}),
      });
    }
    if (input.audience === 'STAFF') {
      const users = await this.db.user.findMany({
        where: {
          isActive: true,
          ...(input.userIds.length ? { id: { in: input.userIds } } : {}),
          ...(input.userTypes.length ? { userType: { in: input.userTypes } } : {}),
        },
        orderBy: { fullName: 'asc' },
      });
      const recipients: Recipient[] = [];
      let skipped = 0;
      for (const u of users) {
        const mobile = normalizeBdMobile(u.mobile);
        if (!mobile) skipped++;
        else recipients.push({ type: 'STAFF', id: u.id, name: u.fullName, mobile, vars: { name: u.fullName, school, date: dhakaDateString() } });
      }
      return { recipients, skipped };
    }
    const seen = new Set<string>();
    const recipients: Recipient[] = [];
    let skipped = 0;
    for (const raw of input.numbers) {
      const mobile = normalizeBdMobile(raw);
      if (!mobile || seen.has(mobile)) {
        skipped++;
        continue;
      }
      seen.add(mobile);
      recipients.push({ type: 'NUMBER', mobile, vars: { school, date: dhakaDateString() } });
    }
    return { recipients, skipped };
  }

  /** Excel for dynamic SMS: a Mobile column plus any columns used as {placeholders}. */
  async excelRecipients(file: Express.Multer.File | undefined): Promise<{ recipients: Recipient[]; skipped: number; columns: string[] }> {
    if (!file) throw new BadRequestException('Choose an Excel file');
    const sheet = await parseSpreadsheet(file.buffer, file.originalname, 5000);
    const mobileCol = sheet.headers.find((h) => /^(mobile|phone|number|mobile ?no|contact)$/i.test(h.trim()));
    if (!mobileCol) throw new BadRequestException('The file needs a "Mobile" column');
    const school = await this.schoolName();
    const recipients: Recipient[] = [];
    let skipped = 0;
    for (const r of sheet.rows) {
      const mobile = normalizeBdMobile(r.values[mobileCol]);
      if (!mobile) {
        skipped++;
        continue;
      }
      const vars: Record<string, string> = { school, date: dhakaDateString() };
      for (const [k, v] of Object.entries(r.values)) vars[k.trim()] = v;
      recipients.push({ type: 'NUMBER', name: r.values.Name ?? r.values.name, mobile, vars });
    }
    return { recipients, skipped, columns: sheet.headers };
  }

  // ---------------------------------------------------------------- preview / send

  build(recipients: Recipient[], body: string) {
    return recipients.map((r) => {
      const text = renderSms(body, r.vars);
      const len = smsLength(text);
      return { ...r, text, unicode: len.unicode, segments: len.segments };
    });
  }

  async preview(recipients: Recipient[], skipped: number, body: string, masking: boolean) {
    const messages = this.build(recipients, body);
    const segments = messages.reduce((n, m) => n + m.segments, 0);
    const cfg = await this.settings.gatewayView();
    const balance = await this.settings.balance();
    const available = masking ? balance.availableMasking : balance.availableGeneral;
    return {
      recipients: messages.length,
      skipped,
      segments,
      cost: Math.round(segments * (masking ? cfg.costMasking : cfg.costGeneral) * 100) / 100,
      available,
      enough: available >= segments,
      unresolved: [...new Set(messages.flatMap((m) => [...m.text.matchAll(/\{(\w+)\}/g)].map((x) => x[1])))],
      sample: messages.slice(0, 5).map((m) => ({ name: m.name, mobile: m.mobile, text: m.text, segments: m.segments, unicode: m.unicode })),
    };
  }

  /**
   * Creates a batch and queues it. With `failIfShort` (manual sends) a low balance is an error;
   * automatic event SMS are logged as failed instead, so the problem shows in the SMS log.
   */
  async queue(kind: string, title: string, recipients: Recipient[], body: string, masking: boolean, failIfShort = true) {
    const messages = this.build(recipients, body);
    if (!messages.length) throw new BadRequestException('No recipients with a valid mobile number');
    const unresolved = messages.find((m) => /\{\w+\}/.test(m.text));
    if (unresolved && failIfShort) throw new BadRequestException(`Unknown placeholder in the message: ${unresolved.text.match(/\{\w+\}/)?.[0]}`);
    const segments = messages.reduce((n, m) => n + m.segments, 0);
    const gw = await this.settings.gateway();
    const balance = await this.settings.balance();
    const available = masking ? balance.availableMasking : balance.availableGeneral;
    const problem = !gw ? 'SMS sending is turned off in SMS settings' : available < segments ? `Not enough SMS balance: ${segments} needed, ${available} available` : null;
    if (problem && failIfShort) throw new BadRequestException(problem);

    const instituteId = RequestContext.requireInstituteId();
    const batch = await this.db.smsBatch.create({
      data: {
        instituteId,
        kind,
        title: title.slice(0, 120),
        masking,
        totalRecipients: messages.length,
        totalSegments: segments,
        failedCount: problem ? messages.length : 0,
        createdBy: RequestContext.get()?.userId,
      },
    });
    await this.db.smsMessage.createMany({
      data: messages.map((m) => ({
        instituteId,
        batchId: batch.id,
        recipientType: m.type,
        recipientId: m.id,
        recipientName: m.name?.slice(0, 150),
        mobile: m.mobile,
        body: m.text,
        unicode: m.unicode,
        segments: m.segments,
        status: problem ? 'FAILED' : 'QUEUED',
        error: problem,
      })),
    });
    if (problem) {
      this.logger.warn({ batchId: batch.id, kind, problem }, 'SMS batch not sent');
      return { batchId: batch.id, queued: 0, failed: messages.length, segments };
    }
    const job = await this.jobs.enqueue(SMS_SEND_JOB, { batchId: batch.id }, { title: `SMS: ${title}`.slice(0, 120), maxAttempts: 2 });
    await this.db.smsBatch.update({ where: { id: batch.id }, data: { jobId: job.id } });
    await this.audit.log({ module: 'sms', entity: 'SmsBatch', entityId: batch.id, action: 'CREATE', after: { kind, title, recipients: messages.length, segments } });
    return { batchId: batch.id, jobId: job.id, queued: messages.length, segments };
  }

  async send(input: SendInput) {
    const { recipients } = await this.resolve(input);
    const kind = input.audience === 'STUDENTS' ? 'STUDENT' : input.audience === 'STAFF' ? 'STAFF' : 'CUSTOM';
    return this.queue(kind, input.title ?? input.body.slice(0, 60), recipients, input.body, input.masking);
  }

  // ---------------------------------------------------------------- the send job

  /** Sends every QUEUED message of a batch. Safe to re-run: sent messages are skipped. */
  async processBatch(batchId: string, progress: (p: number) => Promise<void>) {
    const batch = await this.db.smsBatch.findFirst({ where: { id: batchId } });
    if (!batch) throw new Error('SMS batch not found');
    const gw = await this.settings.gateway();
    const queued = await this.db.smsMessage.findMany({ where: { batchId, status: 'QUEUED' }, orderBy: { createdAt: 'asc' } });
    if (!gw) {
      await this.db.smsMessage.updateMany({ where: { batchId, status: 'QUEUED' }, data: { status: 'FAILED', error: 'SMS sending is turned off' } });
      throw new Error('SMS sending is turned off');
    }
    const senderId = batch.masking ? (gw.maskingSenderId ?? gw.senderId) : gw.senderId;
    let sent = 0;
    let failed = 0;
    for (let i = 0; i < queued.length; i++) {
      const m = queued[i];
      let result = await gw.gateway.send(m.mobile, m.body, { unicode: m.unicode, senderId });
      let tries = 1;
      while (!result.ok && result.retryable && tries < MAX_TRIES) {
        await sleep(1000 * 2 ** tries);
        result = await gw.gateway.send(m.mobile, m.body, { unicode: m.unicode, senderId });
        tries++;
      }
      if (result.ok) {
        sent++;
        await this.db.$transaction([
          this.db.smsMessage.update({
            where: { id: m.id },
            data: { status: result.status ?? 'SENT', providerMessageId: result.messageId, attempts: m.attempts + tries, sentAt: new Date(), error: null },
          }),
          this.db.smsLedger.create({
            data: { instituteId: batch.instituteId, type: batch.masking ? 'MASKING' : 'GENERAL', delta: -m.segments, reason: 'SMS sent', refId: m.id },
          }),
        ]);
      } else {
        failed++;
        await this.db.smsMessage.update({ where: { id: m.id }, data: { status: 'FAILED', attempts: m.attempts + tries, error: result.error?.slice(0, 500) } });
      }
      if (i % 10 === 0) await progress((i / queued.length) * 100);
      await sleep(SEND_DELAY_MS);
    }
    const [sentTotal, failedTotal] = await Promise.all([
      this.db.smsMessage.count({ where: { batchId, status: { in: ['SENT', 'DELIVERED'] } } }),
      this.db.smsMessage.count({ where: { batchId, status: 'FAILED' } }),
    ]);
    await this.db.smsBatch.update({ where: { id: batchId }, data: { sentCount: sentTotal, failedCount: failedTotal } });
    return { result: { sent, failed } };
  }

  // ---------------------------------------------------------------- logs

  async messages(q: { page: number; pageSize: number; search?: string; status?: string; recipientType?: string; batchId?: string; from?: string; to?: string }) {
    const where: Prisma.SmsMessageWhereInput = {
      ...(q.status ? { status: q.status as never } : {}),
      ...(q.recipientType ? { recipientType: q.recipientType } : {}),
      ...(q.batchId ? { batchId: q.batchId } : {}),
      ...(q.from || q.to
        ? { createdAt: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00+06:00`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59+06:00`) } : {}) } }
        : {}),
      ...(q.search ? { OR: [{ mobile: { contains: q.search } }, { recipientName: { contains: q.search, mode: 'insensitive' } }, { body: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.db.smsMessage.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.db.smsMessage.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  async batches(page: number, pageSize: number) {
    const [items, total] = await Promise.all([
      this.db.smsBatch.findMany({ orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }),
      this.db.smsBatch.count(),
    ]);
    return paginated(items, total, { page, pageSize });
  }
}
