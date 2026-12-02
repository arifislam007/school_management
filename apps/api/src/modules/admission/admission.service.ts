import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { Prisma } from '@prisma/client';
import {
  EVENTS,
  type AdmissionPaidEvent,
  type applicationSchema,
  type applicationUpdateSchema,
  type approveSchema,
  type circularSchema,
  type paginationSchema,
} from '@school/shared';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { z } from 'zod';
import type { Env } from '../../config/env';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { dateKey, dateOnly, dhakaDateString } from '../../common/dates';
import { paginated } from '../../common/pagination';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { StudentsService } from '../academic/students/students.service';
import { createPaymentGateway } from './payment-gateways';

export const APPLICANT_PHOTO_MAX_BYTES = 1024 * 1024;

export interface ApplicationListQuery extends z.output<typeof paginationSchema> {
  circularId?: string;
  classId?: string;
  status?: 'SUBMITTED' | 'PAID' | 'APPROVED' | 'REJECTED' | 'CONVERTED';
  from?: string;
  to?: string;
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

/** Recognises an image from its first bytes, so a renamed file is refused. */
function sniffImage(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

@Injectable()
export class AdmissionService {
  private readonly logger = new Logger(AdmissionService.name);
  private readonly webUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly students: StudentsService,
    private readonly events: EventEmitter2,
    config: ConfigService<Env, true>,
  ) {
    this.webUrl = config.get('WEB_URL', { infer: true }).replace(/\/$/, '');
  }

  private get db() {
    return this.prisma.db;
  }

  /** The public site serves the first institute (one school per install for now). */
  async inPublicContext<T>(fn: () => Promise<T>): Promise<T> {
    const inst = await this.prisma.institute.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true } });
    if (!inst) throw new NotFoundException('No institute');
    const ctx = RequestContext.get();
    return RequestContext.run({ instituteId: inst.id, userName: 'Online applicant', ip: ctx?.ip }, fn);
  }

  // ================================================================ circulars

  private circularRow(c: Prisma.AdmissionCircularGetPayload<object>) {
    return {
      id: c.id,
      academicYearId: c.academicYearId,
      title: c.title,
      classIds: (c.classIds as string[]) ?? [],
      fee: Number(c.fee),
      opensAt: dateKey(c.opensAt),
      closesAt: dateKey(c.closesAt),
      isOpen: c.isOpen,
      instructions: c.instructions,
    };
  }

  private async checkCircular(input: z.output<typeof circularSchema>) {
    const year = await this.db.academicYear.findFirst({ where: { id: input.academicYearId } });
    if (!year) throw new BadRequestException('Academic year not found');
    const classes = await this.db.classLevel.count({ where: { id: { in: input.classIds } } });
    if (classes !== new Set(input.classIds).size) throw new BadRequestException('One of the classes was not found');
  }

  async listCirculars() {
    const rows = await this.db.admissionCircular.findMany({ orderBy: [{ opensAt: 'desc' }] });
    const counts = await this.db.admissionApplication.groupBy({ by: ['circularId'], _count: { _all: true } });
    const countOf = new Map(counts.map((c) => [c.circularId, c._count._all]));
    return rows.map((c) => ({ ...this.circularRow(c), applications: countOf.get(c.id) ?? 0 }));
  }

  async saveCircular(input: z.output<typeof circularSchema>, id?: string) {
    await this.checkCircular(input);
    const data = {
      academicYearId: input.academicYearId,
      title: input.title,
      classIds: [...new Set(input.classIds)],
      fee: input.fee,
      opensAt: dateOnly(input.opensAt),
      closesAt: dateOnly(input.closesAt),
      isOpen: input.isOpen,
      instructions: input.instructions ?? null,
    };
    if (!id) {
      const created = await this.db.admissionCircular.create({ data: { ...data, instituteId: RequestContext.requireInstituteId() } });
      await this.audit.log({ module: 'admission', entity: 'AdmissionCircular', entityId: created.id, action: 'CREATE', after: created });
      return this.circularRow(created);
    }
    const before = await this.db.admissionCircular.findFirst({ where: { id } });
    if (!before) throw new NotFoundException('Circular not found');
    const after = await this.db.admissionCircular.update({ where: { id }, data });
    await this.audit.log({ module: 'admission', entity: 'AdmissionCircular', entityId: id, action: 'UPDATE', before, after });
    return this.circularRow(after);
  }

  async removeCircular(id: string) {
    const before = await this.db.admissionCircular.findFirst({ where: { id } });
    if (!before) throw new NotFoundException('Circular not found');
    const used = await this.db.admissionApplication.count({ where: { circularId: id } });
    if (used) throw new ConflictException(`${used} application(s) use this circular. Close it instead of deleting.`);
    await this.db.admissionCircular.update({ where: { id }, data: { deletedAt: new Date(), isOpen: false } });
    await this.audit.log({ module: 'admission', entity: 'AdmissionCircular', entityId: id, action: 'DELETE', before });
  }

  /** Open circulars with everything the public form needs. Call inside inPublicContext. */
  async publicCirculars() {
    const today = dateOnly(dhakaDateString());
    const circulars = await this.db.admissionCircular.findMany({
      where: { isOpen: true, opensAt: { lte: today }, closesAt: { gte: today } },
      orderBy: { closesAt: 'asc' },
    });
    const classIds = [...new Set(circulars.flatMap((c) => c.classIds as string[]))];
    const [classes, groups, shifts, institute] = await Promise.all([
      this.db.classLevel.findMany({ where: { id: { in: classIds } }, orderBy: { numericValue: 'asc' }, select: { id: true, name: true, nameBn: true } }),
      this.db.studyGroup.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      this.db.shift.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      this.db.institute.findFirst({ select: { name: true, nameBn: true } }),
    ]);
    return {
      institute,
      circulars: circulars.map((c) => {
        const r = this.circularRow(c);
        return { id: r.id, title: r.title, fee: r.fee, opensAt: r.opensAt, closesAt: r.closesAt, instructions: r.instructions, classes: classes.filter((k: { id: string }) => r.classIds.includes(k.id)) };
      }),
      groups,
      shifts,
    };
  }

  // ================================================================ applicant side

  /** Public form submission. Returns the application number and a private key shown once. */
  async submit(input: z.output<typeof applicationSchema>) {
    const today = dhakaDateString();
    const circular = await this.db.admissionCircular.findFirst({ where: { id: input.circularId } });
    if (!circular || !circular.isOpen || dateKey(circular.opensAt) > today || dateKey(circular.closesAt) < today) {
      throw new BadRequestException('This admission is not open');
    }
    if (!(circular.classIds as string[]).includes(input.classId)) throw new BadRequestException('This class is not part of the admission');
    if (input.groupId && !(await this.db.studyGroup.findFirst({ where: { id: input.groupId } }))) throw new BadRequestException('Group not found');
    if (input.shiftId && !(await this.db.shift.findFirst({ where: { id: input.shiftId } }))) throw new BadRequestException('Shift not found');

    const duplicate = await this.db.admissionApplication.findFirst({
      where: { circularId: circular.id, mobile: input.mobile, name: { equals: input.name, mode: 'insensitive' }, dateOfBirth: dateOnly(input.dateOfBirth), status: { not: 'REJECTED' } },
    });
    if (duplicate) throw new ConflictException(`This applicant has already applied. Application number: ${duplicate.applicationNo}`);

    const instituteId = RequestContext.requireInstituteId();
    const accessKey = randomBytes(18).toString('base64url');
    const yy = today.slice(2, 4);
    const created = await this.db.$transaction(async (tx) => {
      const seq = await tx.idSequence.upsert({
        where: { instituteId_prefix: { instituteId, prefix: `ADM${yy}` } },
        create: { instituteId, prefix: `ADM${yy}`, lastValue: 1 },
        update: { lastValue: { increment: 1 } },
      });
      return tx.admissionApplication.create({
        data: {
          instituteId,
          circularId: circular.id,
          applicationNo: `${yy}${String(seq.lastValue).padStart(5, '0')}`,
          accessKeyHash: sha256(accessKey),
          classId: input.classId,
          groupId: input.groupId ?? null,
          shiftId: input.shiftId ?? null,
          name: input.name,
          nameBn: input.nameBn ?? null,
          gender: input.gender,
          religion: input.religion,
          dateOfBirth: dateOnly(input.dateOfBirth),
          birthRegNo: input.birthRegNo ?? null,
          mobile: input.mobile,
          email: input.email ?? null,
          fatherName: input.fatherName,
          motherName: input.motherName,
          guardianName: input.guardianName ?? null,
          guardianMobile: input.guardianMobile ?? null,
          presentAddress: (input.presentAddress as Prisma.InputJsonValue) ?? undefined,
          permanentAddress: (input.permanentAddress as Prisma.InputJsonValue) ?? undefined,
          previousSchool: input.previousSchool ?? null,
          previousClass: input.previousClass ?? null,
          previousResult: input.previousResult ?? null,
          fee: circular.fee,
        },
      });
    });
    await this.audit.log({ module: 'admission', entity: 'AdmissionApplication', entityId: created.id, action: 'CREATE', after: { applicationNo: created.applicationNo, name: created.name, classId: created.classId } });
    return { applicationNo: created.applicationNo, accessKey, fee: Number(created.fee), status: created.status };
  }

  /** Finds an application by number + private key. The same error for both mistakes. */
  private async byAccessKey(applicationNo: string, accessKey: string) {
    const app = await this.db.admissionApplication.findFirst({ where: { applicationNo } });
    const given = Buffer.from(sha256(accessKey ?? ''));
    const ok = app && timingSafeEqual(given, Buffer.from(app.accessKeyHash));
    if (!app || !ok) throw new NotFoundException('Application number or key is wrong');
    return app;
  }

  async uploadApplicantPhoto(applicationNo: string, accessKey: string, file: Express.Multer.File | undefined) {
    const app = await this.byAccessKey(applicationNo, accessKey);
    if (!['SUBMITTED', 'PAID'].includes(app.status)) throw new BadRequestException('The photo can no longer be changed');
    if (!file) throw new BadRequestException('Choose an image file');
    if (file.size > APPLICANT_PHOTO_MAX_BYTES) throw new BadRequestException('Photo must be 1 MB or smaller');
    const ext = sniffImage(file.buffer);
    if (!ext) throw new BadRequestException('Photo must be JPG, PNG or WEBP');
    const key = await this.storage.save(`admission/${app.instituteId}`, file.buffer, ext);
    await this.db.admissionApplication.update({ where: { id: app.id }, data: { photoKey: key } });
    await this.storage.remove(app.photoKey);
    return { hasPhoto: true };
  }

  /** What an applicant may see, by application number + mobile. No address or parents' data. */
  async status(applicationNo: string, mobile: string) {
    const app = await this.db.admissionApplication.findFirst({ where: { applicationNo, mobile } });
    if (!app) throw new NotFoundException('No application matches this number and mobile');
    const [klass, circular, student] = await Promise.all([
      this.db.classLevel.findFirst({ where: { id: app.classId }, select: { name: true } }),
      this.db.admissionCircular.findFirst({ where: { id: app.circularId, deletedAt: undefined }, select: { title: true } }),
      app.convertedStudentId ? this.db.student.findFirst({ where: { id: app.convertedStudentId }, select: { studentCode: true } }) : null,
    ]);
    return {
      applicationNo: app.applicationNo,
      name: app.name,
      class: klass?.name ?? '',
      circular: circular?.title ?? '',
      status: app.status,
      fee: Number(app.fee),
      paidAt: app.paidAt,
      hasPhoto: Boolean(app.photoKey),
      studentCode: student?.studentCode ?? null,
      note: app.status === 'REJECTED' ? app.decisionNote : null,
      submittedAt: app.createdAt,
    };
  }

  async startPayment(applicationNo: string, accessKey: string, provider: string, apiBase: string) {
    const app = await this.byAccessKey(applicationNo, accessKey);
    if (app.status !== 'SUBMITTED') throw new BadRequestException(app.status === 'PAID' ? 'The fee is already paid' : 'This application cannot be paid now');
    const amount = Number(app.fee);
    if (amount <= 0) throw new BadRequestException('There is no fee for this application');
    const gateway = createPaymentGateway(provider, this.webUrl);
    const tranId = `ADM-${app.applicationNo}-${randomBytes(5).toString('hex')}`;
    const payment = await this.db.payment.create({
      data: { instituteId: app.instituteId, applicationId: app.id, provider: provider as never, amount, tranId },
    });
    const callback = `${apiBase}/public/admission/payments/${provider.toLowerCase()}/callback`;
    try {
      const started = await gateway.initiate({
        tranId,
        amount,
        customer: { name: app.name, mobile: app.mobile, email: app.email },
        productName: `Admission application ${app.applicationNo}`,
        urls: { success: `${callback}?r=1`, fail: `${callback}?r=1`, cancel: `${callback}?r=1`, ipn: callback },
      });
      if (started.providerRef) await this.db.payment.update({ where: { id: payment.id }, data: { providerRef: started.providerRef } });
      return { tranId, redirectUrl: started.redirectUrl };
    } catch (err) {
      await this.db.payment.update({ where: { id: payment.id }, data: { status: 'FAILED', note: err instanceof Error ? err.message.slice(0, 300) : 'Could not start' } });
      throw err;
    }
  }

  /**
   * A provider callback (server-to-server or the browser coming back). Verified with the provider,
   * then applied once: a repeated callback changes nothing. Runs without a tenant context; the
   * payment row names the institute.
   */
  async handleCallback(provider: string, body: Record<string, unknown>, headers: Record<string, string | undefined>, ip: string | undefined) {
    let verified;
    try {
      verified = await createPaymentGateway(provider.toUpperCase(), this.webUrl).verify(body, headers);
    } catch (err) {
      verified = { tranId: String(body.tran_id ?? body.tranId ?? ''), ok: false, message: err instanceof Error ? err.message : 'Verification failed', raw: body };
    }
    const payment = verified.tranId ? await this.prisma.payment.findUnique({ where: { tranId: verified.tranId } }) : null;
    const amountOk = payment && verified.ok && Math.abs((verified.amount ?? NaN) - Number(payment.amount)) < 0.005;
    const valid = Boolean(payment && payment.provider === provider.toUpperCase() && verified.ok && amountOk);
    await this.prisma.paymentWebhookLog.create({
      data: {
        provider: provider.toUpperCase(),
        tranId: verified.tranId || null,
        valid,
        message: (!payment ? 'Unknown transaction' : verified.ok && !amountOk ? 'Amount does not match' : verified.message) ?? null,
        body: body as Prisma.InputJsonValue,
        ip: ip ?? null,
      },
    });
    if (!payment) return { ok: false as const, applicationNo: null };

    const app = await this.prisma.admissionApplication.findUnique({ where: { id: payment.applicationId }, select: { applicationNo: true, instituteId: true } });
    if (!valid) {
      await this.prisma.payment.updateMany({ where: { id: payment.id, status: 'INITIATED' }, data: { status: 'FAILED', raw: verified.raw as Prisma.InputJsonValue, note: verified.message ?? 'Not verified' } });
      return { ok: false as const, applicationNo: app?.applicationNo ?? null };
    }

    const applied = await this.prisma.$transaction(async (tx) => {
      const paid = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: ['INITIATED', 'FAILED'] } },
        data: { status: 'PAID', providerRef: verified.providerRef ?? payment.providerRef, raw: verified.raw as Prisma.InputJsonValue, verifiedAt: new Date() },
      });
      if (!paid.count) return false;
      const moved = await tx.admissionApplication.updateMany({ where: { id: payment.applicationId, status: 'SUBMITTED' }, data: { status: 'PAID', paidAt: new Date() } });
      return moved.count > 0;
    });
    if (applied && app) {
      await RequestContext.run({ instituteId: app.instituteId, userName: `Payment (${provider.toUpperCase()})`, ip }, () =>
        this.audit.log({ module: 'admission', entity: 'Payment', entityId: payment.id, action: 'UPDATE', after: { status: 'PAID', tranId: payment.tranId, amount: Number(payment.amount) } }),
      );
      this.emitPaid(app.instituteId, payment.applicationId);
    }
    return { ok: true as const, applicationNo: app?.applicationNo ?? null };
  }

  private emitPaid(instituteId: string, applicationId: string) {
    const event: AdmissionPaidEvent = { instituteId, applicationId };
    this.events.emit(EVENTS.admissionPaid, event);
  }

  webUrlFor(path: string) {
    return `${this.webUrl}${path}`;
  }

  // ================================================================ office side

  private async names() {
    const [classes, groups, shifts] = await Promise.all([
      this.db.classLevel.findMany({ select: { id: true, name: true } }),
      this.db.studyGroup.findMany({ select: { id: true, name: true } }),
      this.db.shift.findMany({ select: { id: true, name: true } }),
    ]);
    const map = (rows: { id: string; name: string }[]) => new Map(rows.map((r) => [r.id, r.name]));
    return { classes: map(classes), groups: map(groups), shifts: map(shifts) };
  }

  private listWhere(q: Omit<ApplicationListQuery, 'page' | 'pageSize'>): Prisma.AdmissionApplicationWhereInput {
    const search = q.search?.trim();
    return {
      ...(q.circularId ? { circularId: q.circularId } : {}),
      ...(q.classId ? { classId: q.classId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00+06:00`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999+06:00`) } : {}) } } : {}),
      ...(search
        ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { applicationNo: { contains: search } }, { mobile: { contains: search } }] }
        : {}),
    };
  }

  async list(q: ApplicationListQuery) {
    const where = this.listWhere(q);
    const [rows, total, names] = await Promise.all([
      this.db.admissionApplication.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.db.admissionApplication.count({ where }),
      this.names(),
    ]);
    return paginated(rows.map((a) => this.row(a, names)), total, q);
  }

  /** All matching rows (for the Excel export). */
  async listAll(q: Omit<ApplicationListQuery, 'page' | 'pageSize'>) {
    const [rows, names] = await Promise.all([
      this.db.admissionApplication.findMany({ where: this.listWhere(q), orderBy: [{ classId: 'asc' }, { createdAt: 'asc' }], take: 20_000 }),
      this.names(),
    ]);
    return rows.map((a) => ({ ...this.row(a, names), fatherName: a.fatherName, motherName: a.motherName, birthRegNo: a.birthRegNo, previousSchool: a.previousSchool }));
  }

  private row(a: Prisma.AdmissionApplicationGetPayload<object>, names: Awaited<ReturnType<AdmissionService['names']>>) {
    return {
      id: a.id,
      applicationNo: a.applicationNo,
      circularId: a.circularId,
      name: a.name,
      nameBn: a.nameBn,
      gender: a.gender,
      dateOfBirth: dateKey(a.dateOfBirth),
      mobile: a.mobile,
      classId: a.classId,
      class: names.classes.get(a.classId) ?? '',
      group: a.groupId ? (names.groups.get(a.groupId) ?? '') : '',
      shift: a.shiftId ? (names.shifts.get(a.shiftId) ?? '') : '',
      status: a.status,
      fee: Number(a.fee),
      paidAt: a.paidAt,
      hasPhoto: Boolean(a.photoKey),
      createdAt: a.createdAt,
    };
  }

  async get(id: string) {
    const a = await this.db.admissionApplication.findFirst({ where: { id } });
    if (!a) throw new NotFoundException('Application not found');
    const [payments, names, student] = await Promise.all([
      this.db.payment.findMany({ where: { applicationId: id }, orderBy: { createdAt: 'desc' } }),
      this.names(),
      a.convertedStudentId ? this.db.student.findFirst({ where: { id: a.convertedStudentId }, select: { id: true, studentCode: true } }) : null,
    ]);
    const { accessKeyHash: _hidden, ...rest } = a;
    return {
      ...rest,
      ...this.row(a, names),
      fee: Number(a.fee),
      student,
      payments: payments.map((p) => ({ id: p.id, provider: p.provider, amount: Number(p.amount), status: p.status, tranId: p.tranId, providerRef: p.providerRef, note: p.note, createdAt: p.createdAt, verifiedAt: p.verifiedAt })),
    };
  }

  async update(id: string, input: z.output<typeof applicationUpdateSchema>) {
    const before = await this.db.admissionApplication.findFirst({ where: { id } });
    if (!before) throw new NotFoundException('Application not found');
    if (before.status === 'CONVERTED' || before.status === 'APPROVED') throw new BadRequestException('A converted application cannot be edited; edit the student instead');
    const data: Prisma.AdmissionApplicationUpdateInput = {};
    for (const [k, v] of Object.entries(input)) {
      if (v === undefined) continue;
      (data as Record<string, unknown>)[k] = k === 'dateOfBirth' ? dateOnly(v as string) : v;
    }
    const after = await this.db.admissionApplication.update({ where: { id }, data });
    await this.audit.log({ module: 'admission', entity: 'AdmissionApplication', entityId: id, action: 'UPDATE', before, after });
    return this.get(id);
  }

  async reject(id: string, note: string) {
    const before = await this.db.admissionApplication.findFirst({ where: { id } });
    if (!before) throw new NotFoundException('Application not found');
    const moved = await this.db.admissionApplication.updateMany({
      where: { id, status: { in: ['SUBMITTED', 'PAID'] } },
      data: { status: 'REJECTED', decisionNote: note, decidedBy: RequestContext.get()?.userId ?? null },
    });
    if (!moved.count) throw new BadRequestException('Only submitted or paid applications can be rejected');
    await this.audit.log({ module: 'admission', entity: 'AdmissionApplication', entityId: id, action: 'UPDATE', before: { status: before.status }, after: { status: 'REJECTED', note } });
    return this.get(id);
  }

  /** Fee paid at the office. */
  async recordCash(id: string, note?: string) {
    const app = await this.db.admissionApplication.findFirst({ where: { id } });
    if (!app) throw new NotFoundException('Application not found');
    if (app.status !== 'SUBMITTED') throw new BadRequestException('Only unpaid applications can take a cash payment');
    const userId = RequestContext.get()?.userId ?? null;
    const done = await this.db.$transaction(async (tx) => {
      const moved = await tx.admissionApplication.updateMany({ where: { id, status: 'SUBMITTED' }, data: { status: 'PAID', paidAt: new Date() } });
      if (!moved.count) return null;
      return tx.payment.create({
        data: {
          instituteId: app.instituteId,
          applicationId: id,
          provider: 'CASH',
          amount: app.fee,
          status: 'PAID',
          tranId: `CASH-${app.applicationNo}-${randomBytes(4).toString('hex')}`,
          note: note ?? null,
          recordedBy: userId,
          verifiedAt: new Date(),
        },
      });
    });
    if (!done) throw new ConflictException('The application was paid meanwhile');
    await this.audit.log({ module: 'admission', entity: 'Payment', entityId: done.id, action: 'CREATE', after: { provider: 'CASH', amount: Number(done.amount), applicationNo: app.applicationNo } });
    this.emitPaid(app.instituteId, id);
    return this.get(id);
  }

  /**
   * Approves an application and registers the applicant as a student in the chosen section.
   * The status is claimed first, so two people pressing Approve cannot create two students.
   */
  async approve(id: string, input: z.output<typeof approveSchema>) {
    const app = await this.db.admissionApplication.findFirst({ where: { id } });
    if (!app) throw new NotFoundException('Application not found');
    const payable = Number(app.fee) > 0;
    const allowed = payable ? ['PAID'] : ['SUBMITTED', 'PAID'];
    if (!allowed.includes(app.status)) throw new BadRequestException(payable && app.status === 'SUBMITTED' ? 'The fee is not paid yet' : 'This application cannot be approved');
    const circular = await this.db.admissionCircular.findFirst({ where: { id: app.circularId, deletedAt: undefined } });
    if (!circular) throw new BadRequestException('The circular of this application is missing');

    const placement = await this.students.resolvePlacement({ academicYearId: circular.academicYearId, sectionId: input.sectionId, groupId: input.groupId ?? app.groupId ?? null, categoryId: null });
    if (placement.classId !== app.classId) throw new BadRequestException('Choose a section of the class the applicant applied for');

    const claimed = await this.db.admissionApplication.updateMany({
      where: { id, status: { in: allowed as ('SUBMITTED' | 'PAID')[] } },
      data: { status: 'APPROVED', decidedBy: RequestContext.get()?.userId ?? null, decisionNote: input.note ?? null },
    });
    if (!claimed.count) throw new ConflictException('This application was changed by someone else; reload it');

    try {
      const result = await this.students.register({
        academicYearId: circular.academicYearId,
        sectionId: input.sectionId,
        groupId: input.groupId ?? app.groupId ?? null,
        categoryId: null,
        idMode: input.studentCode ? 'CUSTOM' : 'AUTO',
        rows: [
          {
            studentCode: input.studentCode,
            name: app.name,
            nameBn: app.nameBn ?? undefined,
            mobile: app.guardianMobile ?? app.mobile,
            roll: input.roll,
            registrationNo: undefined,
            fatherName: app.fatherName,
            motherName: app.motherName,
            religion: app.religion,
            gender: app.gender,
          },
        ],
      });
      const student = result.students[0]!;

      let photoKey: string | null = null;
      if (app.photoKey) {
        try {
          const buf = await readFile(this.storage.resolve(app.photoKey));
          photoKey = await this.storage.save(`students/${app.instituteId}`, buf, app.photoKey.split('.').pop() ?? 'jpg');
        } catch (err) {
          this.logger.warn({ err, applicationId: id }, 'Applicant photo could not be copied');
        }
      }
      await this.db.student.update({
        where: { id: student.id },
        data: {
          dateOfBirth: app.dateOfBirth,
          birthRegNo: app.birthRegNo,
          email: app.email,
          mobile: app.mobile,
          guardianName: app.guardianName,
          guardianMobile: app.guardianMobile ?? app.mobile,
          presentAddress: app.presentAddress ?? undefined,
          permanentAddress: app.permanentAddress ?? undefined,
          ...(photoKey ? { photoKey } : {}),
        },
      });
      await this.db.admissionApplication.update({ where: { id }, data: { status: 'CONVERTED', convertedStudentId: student.id } });
      await this.audit.log({ module: 'admission', entity: 'AdmissionApplication', entityId: id, action: 'UPDATE', before: { status: app.status }, after: { status: 'CONVERTED', studentId: student.id, studentCode: student.studentCode } });
      return { studentId: student.id, studentCode: student.studentCode };
    } catch (err) {
      await this.db.admissionApplication.update({ where: { id }, data: { status: app.status, decidedBy: app.decidedBy, decisionNote: app.decisionNote } });
      throw err;
    }
  }

  async applicantPhotoKey(id: string) {
    const a = await this.db.admissionApplication.findFirst({ where: { id }, select: { photoKey: true } });
    if (!a?.photoKey) throw new NotFoundException('No photo');
    return a.photoKey;
  }

  /** Counts and money collected, per class, for a date range of submission. */
  async report(q: { circularId?: string; from?: string; to?: string }) {
    const where = this.listWhere(q);
    const [byStatus, byClass, names] = await Promise.all([
      this.db.admissionApplication.groupBy({ by: ['status'], where, _count: { _all: true } }),
      this.db.admissionApplication.groupBy({ by: ['classId', 'status'], where, _count: { _all: true } }),
      this.names(),
    ]);
    const paidWhere: Prisma.PaymentWhereInput = {
      status: 'PAID',
      ...(q.circularId ? { applicationId: { in: (await this.db.admissionApplication.findMany({ where: { circularId: q.circularId }, select: { id: true } })).map((a) => a.id) } } : {}),
      ...(q.from || q.to ? { verifiedAt: { ...(q.from ? { gte: new Date(`${q.from}T00:00:00+06:00`) } : {}), ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999+06:00`) } : {}) } } : {}),
    };
    const byProvider = await this.db.payment.groupBy({ by: ['provider'], where: paidWhere, _sum: { amount: true }, _count: { _all: true } });

    const classes = new Map<string, { classId: string; class: string; total: number } & Record<string, number | string>>();
    for (const r of byClass) {
      const c = classes.get(r.classId) ?? { classId: r.classId, class: names.classes.get(r.classId) ?? '', total: 0 };
      c[r.status] = r._count._all;
      c.total += r._count._all;
      classes.set(r.classId, c);
    }
    return {
      statuses: Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])),
      total: byStatus.reduce((n, s) => n + s._count._all, 0),
      classes: [...classes.values()],
      collected: byProvider.map((p) => ({ provider: p.provider, count: p._count._all, amount: Number(p._sum.amount ?? 0) })),
      collectedTotal: byProvider.reduce((n, p) => n + Number(p._sum.amount ?? 0), 0),
    };
  }
}
