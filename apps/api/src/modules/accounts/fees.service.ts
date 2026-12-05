import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { Prisma } from '@prisma/client';
import { EVENTS, type collectSchema, type feeHeadSchema, type feeRatesSchema, type receiptListSchema, type StudentPlacementChangedEvent, type waiverSchema } from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { dateKey, dateOnly } from '../../common/dates';
import { paginated } from '../../common/pagination';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AccountsService, METHOD_LEDGER, nextNumber } from './accounts.service';
import { dueStatus, expectedDues, outstanding, yearMonths, type ExpectedDue, type Kind } from './fee-dues';
import { fromPaisa, taka, toPaisa } from './money';

/** Enrollments that still owe the year's fees (promoted students owe the year they finished). */
const OWING = { in: ['ACTIVE', 'PROMOTED'] as ('ACTIVE' | 'PROMOTED')[] };

export interface SyncResult {
  students: number;
  exempt: number;
  created: number;
  updated: number;
  removed: number;
}

@Injectable()
export class FeesService {
  private readonly logger = new Logger(FeesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.db;
  }

  /**
   * A student's class, group or category changed (for example, marked Full Free): bring their
   * dues for that year up to date at once, instead of waiting for the next time they are opened.
   */
  @OnEvent(EVENTS.studentPlacementChanged, { async: true, promisify: true })
  async onPlacementChanged(event: StudentPlacementChangedEvent): Promise<void> {
    try {
      await RequestContext.run({ instituteId: event.instituteId, userName: 'Fees' }, async () => {
        const enrollments = await this.db.studentEnrollment.findMany({ where: { academicYearId: event.academicYearId, studentId: { in: event.studentIds } }, select: { id: true } });
        if (enrollments.length) await this.syncDues({ academicYearId: event.academicYearId, enrollmentIds: enrollments.map((e) => e.id) });
      });
    } catch (err) {
      this.logger.error({ err }, 'Updating fees after a placement change failed');
    }
  }

  private bad(field: string, message: string) {
    return new BadRequestException({ statusCode: 400, message: 'Validation failed', errors: { [field]: [message] } });
  }

  // ================================================================ fee heads

  async heads(includeInactive = true) {
    await this.accounts.ensureDefaults();
    const rows = await this.db.feeHead.findMany({ where: includeInactive ? {} : { isActive: true }, orderBy: [{ serial: 'asc' }, { name: 'asc' }] });
    const ledgers = await this.db.ledger.findMany({ where: { id: { in: rows.map((h) => h.ledgerId) } }, select: { id: true, code: true, name: true } });
    const byId = new Map(ledgers.map((l) => [l.id, l]));
    return rows.map((h) => ({ id: h.id, name: h.name, nameBn: h.nameBn, kind: h.kind, serial: h.serial, isActive: h.isActive, ledgerId: h.ledgerId, ledger: byId.get(h.ledgerId) ?? null }));
  }

  async saveHead(input: z.output<typeof feeHeadSchema>, id?: string) {
    await this.accounts.ensureDefaults();
    const instituteId = RequestContext.requireInstituteId();
    const before = id ? await this.db.feeHead.findFirst({ where: { id } }) : null;
    if (id && !before) throw new NotFoundException('Fee head not found');
    if (await this.db.feeHead.findFirst({ where: { name: { equals: input.name, mode: 'insensitive' }, ...(id ? { id: { not: id } } : {}) } })) {
      throw this.bad('name', 'A fee head with this name already exists');
    }
    if (before && before.kind !== input.kind && (await this.db.studentFee.count({ where: { feeHeadId: id } }))) {
      throw this.bad('kind', 'Students already have dues for this head, so its kind cannot be changed');
    }
    let ledgerId = input.ledgerId ?? before?.ledgerId ?? null;
    if (ledgerId) {
      const l = await this.db.ledger.findFirst({ where: { id: ledgerId } });
      if (!l || l.type !== 'INCOME') throw this.bad('ledgerId', 'Choose an income ledger');
    }
    const row = await this.db.$transaction(async (tx) => {
      if (!ledgerId) {
        // A new income ledger named after the head, with the next free 4xxx code.
        const codes = (await tx.ledger.findMany({ where: { instituteId, code: { startsWith: '4' } }, select: { code: true } })).map((c) => Number(c.code)).filter(Number.isFinite);
        let code = Math.max(4100, ...codes.filter((c) => c >= 4100 && c < 5000)) + 1;
        while (await tx.ledger.findFirst({ where: { instituteId, code: String(code) } })) code++;
        ledgerId = (await tx.ledger.create({ data: { instituteId, code: String(code), name: input.name, nameBn: input.nameBn ?? null, type: 'INCOME' } })).id;
      }
      const data = { name: input.name, nameBn: input.nameBn ?? null, kind: input.kind, ledgerId, serial: input.serial, isActive: input.isActive };
      return id ? tx.feeHead.update({ where: { id }, data }) : tx.feeHead.create({ data: { ...data, instituteId } });
    });
    await this.audit.log({ module: 'fees', entity: 'FeeHead', entityId: row.id, action: id ? 'UPDATE' : 'CREATE', before, after: row });
    return (await this.heads()).find((h) => h.id === row.id);
  }

  async removeHead(id: string) {
    const h = await this.db.feeHead.findFirst({ where: { id } });
    if (!h) throw new NotFoundException('Fee head not found');
    const [dues, items, rates] = await Promise.all([
      this.db.studentFee.count({ where: { feeHeadId: id } }),
      this.db.moneyReceiptItem.count({ where: { feeHeadId: id } }),
      this.db.feeRate.count({ where: { feeHeadId: id } }),
    ]);
    if (dues || items || rates) throw new BadRequestException('This fee head is in use. Turn it off instead.');
    await this.db.feeHead.update({ where: { id }, data: { deletedAt: new Date(), name: `${h.name}~${Date.now()}` } });
    await this.audit.log({ module: 'fees', entity: 'FeeHead', entityId: id, action: 'DELETE', before: h });
  }

  // ================================================================ fee rates

  async rates(academicYearId: string, classId?: string) {
    await this.accounts.ensureDefaults();
    const [year, rows, exams] = await Promise.all([
      this.db.academicYear.findFirst({ where: { id: academicYearId } }),
      this.db.feeRate.findMany({ where: { academicYearId, ...(classId ? { classId } : {}) }, orderBy: { createdAt: 'asc' } }),
      this.db.exam.findMany({ where: { academicYearId }, orderBy: [{ serial: 'asc' }, { name: 'asc' }], select: { id: true, name: true, startDate: true } }),
    ]);
    if (!year) throw new NotFoundException('Academic year not found');
    return {
      months: yearMonths({ name: year.name, startDate: year.startDate && dateKey(year.startDate), endDate: year.endDate && dateKey(year.endDate) }),
      exams: exams.map((e) => ({ id: e.id, name: e.name, startDate: e.startDate && dateKey(e.startDate) })),
      rates: rows.map((r) => ({
        id: r.id,
        classId: r.classId,
        groupId: r.groupId,
        feeHeadId: r.feeHeadId,
        amount: taka(r.amount),
        months: r.months as string[],
        examIds: r.examIds as string[],
        dueDate: r.dueDate && dateKey(r.dueDate),
      })),
    };
  }

  /** Replaces the fee table of one class for one year, then brings that class's dues up to date. */
  async saveRates(input: z.output<typeof feeRatesSchema>) {
    await this.accounts.ensureDefaults();
    const instituteId = RequestContext.requireInstituteId();
    const [year, cls, heads, exams, groups] = await Promise.all([
      this.db.academicYear.findFirst({ where: { id: input.academicYearId } }),
      this.db.classLevel.findFirst({ where: { id: input.classId } }),
      this.db.feeHead.findMany({ where: { id: { in: input.rates.map((r) => r.feeHeadId) } } }),
      this.db.exam.findMany({ where: { academicYearId: input.academicYearId }, select: { id: true } }),
      this.db.studyGroup.findMany({ select: { id: true } }),
    ]);
    if (!year) throw this.bad('academicYearId', 'Unknown academic year');
    if (!cls) throw this.bad('classId', 'Unknown class');
    const months = new Set(yearMonths({ name: year.name, startDate: year.startDate && dateKey(year.startDate), endDate: year.endDate && dateKey(year.endDate) }));
    const examIds = new Set(exams.map((e) => e.id));
    const groupIds = new Set(groups.map((g) => g.id));
    const headById = new Map(heads.map((h) => [h.id, h]));
    const seen = new Set<string>();
    input.rates.forEach((r, i) => {
      const head = headById.get(r.feeHeadId);
      if (!head) throw this.bad(`rates.${i}.feeHeadId`, 'Unknown fee head');
      if (r.groupId && !groupIds.has(r.groupId)) throw this.bad(`rates.${i}.groupId`, 'Unknown group');
      const key = `${r.feeHeadId}|${r.groupId ?? ''}`;
      if (seen.has(key)) throw this.bad(`rates.${i}.feeHeadId`, `${head.name} is listed twice for the same group`);
      seen.add(key);
      if (r.months.some((m) => !months.has(m))) throw this.bad(`rates.${i}.months`, 'A month is outside the academic year');
      if (r.examIds.some((e) => !examIds.has(e))) throw this.bad(`rates.${i}.examIds`, 'An exam is not in this academic year');
    });
    await this.db.$transaction(async (tx) => {
      await tx.feeRate.updateMany({ where: { instituteId, academicYearId: input.academicYearId, classId: input.classId, deletedAt: null }, data: { deletedAt: new Date() } });
      if (input.rates.length) {
        await tx.feeRate.createMany({
          data: input.rates.map((r) => {
            const kind = headById.get(r.feeHeadId)!.kind;
            return {
              instituteId,
              academicYearId: input.academicYearId,
              classId: input.classId,
              groupId: r.groupId ?? null,
              feeHeadId: r.feeHeadId,
              amount: r.amount,
              months: kind === 'MONTHLY' ? r.months : [],
              examIds: kind === 'EXAM' ? r.examIds : [],
              dueDate: (kind === 'ADMISSION' || kind === 'OTHER') && r.dueDate ? dateOnly(r.dueDate) : null,
            };
          }),
        });
      }
    });
    await this.audit.log({ module: 'fees', entity: 'FeeRate', entityId: input.classId, action: 'UPDATE', after: { academicYearId: input.academicYearId, classId: input.classId, rates: input.rates } });
    const sync = await this.syncDues({ academicYearId: input.academicYearId, classIds: [input.classId] });
    return { ...(await this.rates(input.academicYearId, input.classId)), sync };
  }

  // ================================================================ dues

  /**
   * Brings students' dues in line with the fee table and waivers. Creates missing charges,
   * updates unpaid ones, and removes unpaid charges that no longer apply. Charges with money
   * paid on them are never removed. Fee-exempt students (Full Free, Sponsored) owe nothing.
   */
  async syncDues(scope: { academicYearId: string; classIds?: string[]; enrollmentIds?: string[] }): Promise<SyncResult> {
    await this.accounts.ensureDefaults();
    const instituteId = RequestContext.requireInstituteId();
    const year = await this.db.academicYear.findFirst({ where: { id: scope.academicYearId } });
    if (!year) throw new NotFoundException('Academic year not found');
    const enrollments = await this.db.studentEnrollment.findMany({
      where: {
        academicYearId: year.id,
        status: OWING,
        student: { deletedAt: null },
        ...(scope.enrollmentIds ? { id: { in: scope.enrollmentIds } } : {}),
        ...(scope.classIds?.length ? { classId: { in: scope.classIds } } : {}),
      },
      select: { id: true, studentId: true, classId: true, groupId: true, category: { select: { feeExempt: true } } },
    });
    const result: SyncResult = { students: enrollments.length, exempt: 0, created: 0, updated: 0, removed: 0 };
    if (!enrollments.length) return result;

    const classIds = [...new Set(enrollments.map((e) => e.classId))];
    const studentIds = [...new Set(enrollments.map((e) => e.studentId))];
    const [rates, heads, exams, waivers, existing] = await Promise.all([
      this.db.feeRate.findMany({ where: { academicYearId: year.id, classId: { in: classIds } } }),
      this.db.feeHead.findMany({}),
      this.db.exam.findMany({ where: { academicYearId: year.id }, orderBy: [{ serial: 'asc' }, { name: 'asc' }] }),
      this.db.feeWaiver.findMany({ where: { academicYearId: year.id, studentId: { in: studentIds } } }),
      this.db.studentFee.findMany({ where: { enrollmentId: { in: enrollments.map((e) => e.id) } } }),
    ]);
    const yearIn = { name: year.name, startDate: year.startDate && dateKey(year.startDate), endDate: year.endDate && dateKey(year.endDate) };
    const headsIn = heads.map((h) => ({ id: h.id, name: h.name, kind: h.kind as Kind, isActive: h.isActive }));
    const examsIn = exams.map((e) => ({ id: e.id, name: e.name, startDate: e.startDate && dateKey(e.startDate) }));
    const ratesByClass = new Map<string, typeof rates>();
    for (const r of rates) ratesByClass.set(r.classId, [...(ratesByClass.get(r.classId) ?? []), r]);
    const existingByEnrollment = new Map<string, typeof existing>();
    for (const f of existing) existingByEnrollment.set(f.enrollmentId, [...(existingByEnrollment.get(f.enrollmentId) ?? []), f]);

    const creates: Prisma.StudentFeeCreateManyInput[] = [];
    const updates: { id: string; data: Prisma.StudentFeeUpdateInput; paid: number }[] = [];
    const removals: string[] = [];

    for (const e of enrollments) {
      const exempt = Boolean(e.category?.feeExempt);
      if (exempt) result.exempt++;
      const expected: ExpectedDue[] = exempt
        ? []
        : expectedDues({
            year: yearIn,
            groupId: e.groupId,
            rates: (ratesByClass.get(e.classId) ?? []).map((r) => ({
              feeHeadId: r.feeHeadId,
              groupId: r.groupId,
              amount: toPaisa(r.amount),
              months: r.months as string[],
              examIds: r.examIds as string[],
              dueDate: r.dueDate && dateKey(r.dueDate),
            })),
            heads: headsIn,
            exams: examsIn,
            waivers: waivers
              .filter((w) => w.studentId === e.studentId)
              .map((w) => ({ feeHeadId: w.feeHeadId, type: w.type, value: w.type === 'PERCENT' ? Number(w.value) : toPaisa(w.value) })),
          });
      const have = new Map((existingByEnrollment.get(e.id) ?? []).map((f) => [`${f.feeHeadId}|${f.period}`, f]));
      for (const d of expected) {
        const key = `${d.feeHeadId}|${d.period}`;
        const cur = have.get(key);
        have.delete(key);
        if (!cur) {
          creates.push({
            instituteId,
            studentId: e.studentId,
            enrollmentId: e.id,
            academicYearId: year.id,
            classId: e.classId,
            feeHeadId: d.feeHeadId,
            period: d.period,
            label: d.label,
            dueDate: dateOnly(d.dueDate),
            amount: fromPaisa(d.amount),
            waiver: fromPaisa(d.waiver),
            status: dueStatus(d.amount, d.waiver, 0),
          });
          continue;
        }
        const paid = toPaisa(cur.paid);
        // Money already paid stays covered: a smaller fee or a bigger waiver never goes below it.
        let amount = d.amount;
        let waiver = d.waiver;
        if (paid > 0 && amount - waiver < paid) {
          amount = Math.max(amount, toPaisa(cur.amount));
          waiver = Math.max(0, Math.min(waiver, amount - paid));
        }
        const status = dueStatus(amount, waiver, paid);
        if (
          amount !== toPaisa(cur.amount) ||
          waiver !== toPaisa(cur.waiver) ||
          status !== cur.status ||
          d.label !== cur.label ||
          d.dueDate !== dateKey(cur.dueDate) ||
          e.classId !== cur.classId
        ) {
          updates.push({ id: cur.id, paid, data: { amount: fromPaisa(amount), waiver: fromPaisa(waiver), status, label: d.label, dueDate: dateOnly(d.dueDate), classId: e.classId } });
        }
      }
      // Charges that no longer apply: dropped only while nothing has been paid on them.
      for (const left of have.values()) {
        const paid = toPaisa(left.paid);
        if (paid === 0) removals.push(left.id);
        else if (exempt) {
          // A fee-exempt student keeps what was already paid; the rest of the charge is waived.
          const waiver = Math.max(0, toPaisa(left.amount) - paid);
          const status = dueStatus(toPaisa(left.amount), waiver, paid);
          if (waiver !== toPaisa(left.waiver) || status !== left.status) updates.push({ id: left.id, paid, data: { waiver: fromPaisa(waiver), status } });
        }
      }
    }

    if (creates.length) result.created = (await this.db.studentFee.createMany({ data: creates, skipDuplicates: true })).count;
    for (let i = 0; i < updates.length; i += 200) {
      const batch = updates.slice(i, i + 200);
      const done = await this.db.$transaction(
        // Only if nobody paid meanwhile; a payment in between is left for the next sync.
        batch.map((u) => this.db.studentFee.updateMany({ where: { id: u.id, paid: fromPaisa(u.paid) }, data: u.data as Prisma.StudentFeeUpdateManyMutationInput })),
      );
      result.updated += done.reduce((s, d) => s + d.count, 0);
    }
    if (removals.length) result.removed = (await this.db.studentFee.deleteMany({ where: { id: { in: removals }, paid: 0 } })).count;
    return result;
  }

  // ================================================================ waivers

  async waivers(q: { academicYearId?: string; studentId?: string }) {
    const rows = await this.db.feeWaiver.findMany({
      where: { ...(q.academicYearId ? { academicYearId: q.academicYearId } : {}), ...(q.studentId ? { studentId: q.studentId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    const [students, heads, years] = await Promise.all([
      this.db.student.findMany({ where: { id: { in: [...new Set(rows.map((w) => w.studentId))] } }, select: { id: true, studentCode: true, name: true } }),
      this.db.feeHead.findMany({ where: {}, select: { id: true, name: true } }),
      this.db.academicYear.findMany({ select: { id: true, name: true } }),
    ]);
    const s = new Map(students.map((x) => [x.id, x]));
    const h = new Map(heads.map((x) => [x.id, x.name]));
    const y = new Map(years.map((x) => [x.id, x.name]));
    return rows.map((w) => ({
      id: w.id,
      studentId: w.studentId,
      student: s.get(w.studentId) ?? null,
      academicYearId: w.academicYearId,
      year: y.get(w.academicYearId) ?? '',
      feeHeadId: w.feeHeadId,
      feeHead: w.feeHeadId ? (h.get(w.feeHeadId) ?? '') : null,
      type: w.type,
      value: taka(w.value),
      reason: w.reason,
      createdAt: w.createdAt,
    }));
  }

  async saveWaiver(input: z.output<typeof waiverSchema>, id?: string) {
    const before = id ? await this.db.feeWaiver.findFirst({ where: { id } }) : null;
    if (id && !before) throw new NotFoundException('Waiver not found');
    const [student, year, head] = await Promise.all([
      this.db.student.findFirst({ where: { id: input.studentId } }),
      this.db.academicYear.findFirst({ where: { id: input.academicYearId } }),
      input.feeHeadId ? this.db.feeHead.findFirst({ where: { id: input.feeHeadId } }) : Promise.resolve(null),
    ]);
    if (!student) throw this.bad('studentId', 'Unknown student');
    if (!year) throw this.bad('academicYearId', 'Unknown academic year');
    if (input.feeHeadId && !head) throw this.bad('feeHeadId', 'Unknown fee head');
    const data = { studentId: input.studentId, academicYearId: input.academicYearId, feeHeadId: input.feeHeadId ?? null, type: input.type, value: input.value, reason: input.reason };
    const row = id
      ? await this.db.feeWaiver.update({ where: { id }, data })
      : await this.db.feeWaiver.create({ data: { ...data, instituteId: RequestContext.requireInstituteId(), createdBy: RequestContext.get()?.userId ?? null } });
    await this.audit.log({ module: 'fees', entity: 'FeeWaiver', entityId: row.id, action: id ? 'UPDATE' : 'CREATE', before, after: row });
    await this.syncStudent(input.studentId, input.academicYearId);
    if (before && (before.studentId !== input.studentId || before.academicYearId !== input.academicYearId)) await this.syncStudent(before.studentId, before.academicYearId);
    return (await this.waivers({ studentId: input.studentId })).find((w) => w.id === row.id);
  }

  async removeWaiver(id: string) {
    const w = await this.db.feeWaiver.findFirst({ where: { id } });
    if (!w) throw new NotFoundException('Waiver not found');
    await this.db.feeWaiver.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log({ module: 'fees', entity: 'FeeWaiver', entityId: id, action: 'DELETE', before: w });
    await this.syncStudent(w.studentId, w.academicYearId);
  }

  private async syncStudent(studentId: string, academicYearId: string) {
    const enr = await this.db.studentEnrollment.findMany({ where: { studentId, academicYearId }, select: { id: true } });
    if (enr.length) await this.syncDues({ academicYearId, enrollmentIds: enr.map((e) => e.id) });
  }

  // ================================================================ one student's fee account

  private async currentEnrollment(studentId: string, academicYearId?: string) {
    const rows = await this.db.studentEnrollment.findMany({
      where: { studentId, ...(academicYearId ? { academicYearId } : {}) },
      include: {
        academicYear: { select: { id: true, name: true, isCurrent: true, serial: true } },
        class: { select: { id: true, name: true, nameBn: true } },
        section: { select: { id: true, name: true } },
        shift: { select: { name: true } },
        group: { select: { name: true } },
        category: { select: { id: true, name: true, feeExempt: true } },
      },
    });
    rows.sort((a, b) => Number(b.academicYear.isCurrent) - Number(a.academicYear.isCurrent) || b.academicYear.serial - a.academicYear.serial || b.createdAt.getTime() - a.createdAt.getTime());
    return rows[0] ?? null;
  }

  private presentDue(f: Prisma.StudentFeeGetPayload<object>, heads: Map<string, { name: string; kind: string }>, years: Map<string, string>) {
    const d = { amount: toPaisa(f.amount), waiver: toPaisa(f.waiver), paid: toPaisa(f.paid) };
    return {
      id: f.id,
      academicYearId: f.academicYearId,
      year: years.get(f.academicYearId) ?? '',
      feeHeadId: f.feeHeadId,
      feeHead: heads.get(f.feeHeadId)?.name ?? '',
      kind: heads.get(f.feeHeadId)?.kind ?? 'OTHER',
      period: f.period,
      label: f.label,
      dueDate: dateKey(f.dueDate),
      amount: fromPaisa(d.amount),
      waiver: fromPaisa(d.waiver),
      paid: fromPaisa(d.paid),
      due: fromPaisa(outstanding(d)),
      status: f.status,
    };
  }

  /**
   * Everything the collection screen needs for one student: placement, whether they are
   * fee-exempt, this year's charges, unpaid charges from earlier years, waivers and receipts.
   * The year's dues are brought up to date first, so newly admitted students are included.
   */
  async studentAccount(studentId: string, academicYearId?: string) {
    await this.accounts.ensureDefaults();
    const student = await this.db.student.findFirst({
      where: { id: studentId },
      select: { id: true, studentCode: true, name: true, nameBn: true, fatherName: true, mobile: true, guardianMobile: true, isActive: true },
    });
    if (!student) throw new NotFoundException('Student not found');
    const enrollment = await this.currentEnrollment(studentId, academicYearId);
    const yearId = academicYearId ?? enrollment?.academicYearId;
    if (enrollment && yearId) await this.syncDues({ academicYearId: yearId, enrollmentIds: [enrollment.id] });

    const [dues, heads, years, waivers, receipts] = await Promise.all([
      this.db.studentFee.findMany({
        where: { studentId, OR: [{ academicYearId: yearId ?? '00000000-0000-0000-0000-000000000000' }, { status: { in: ['UNPAID', 'PARTIAL'] } }] },
        orderBy: [{ dueDate: 'asc' }, { label: 'asc' }],
      }),
      this.db.feeHead.findMany({ select: { id: true, name: true, kind: true } }),
      this.db.academicYear.findMany({ select: { id: true, name: true } }),
      yearId ? this.waivers({ studentId, academicYearId: yearId }) : Promise.resolve([]),
      this.db.moneyReceipt.findMany({ where: { studentId }, orderBy: [{ date: 'desc' }, { receiptNo: 'desc' }], take: 50 }),
    ]);
    const headMap = new Map(heads.map((h) => [h.id, h]));
    const yearMap = new Map(years.map((y) => [y.id, y.name]));
    const rows = dues.map((f) => this.presentDue(f, headMap, yearMap));
    const thisYear = rows.filter((r) => r.academicYearId === yearId);
    const earlier = rows.filter((r) => r.academicYearId !== yearId && r.due > 0);
    const sum = (list: typeof rows, k: 'amount' | 'waiver' | 'paid' | 'due') => fromPaisa(list.reduce((s, r) => s + toPaisa(r[k]), 0));
    return {
      student,
      enrollment: enrollment && {
        id: enrollment.id,
        academicYearId: enrollment.academicYearId,
        year: enrollment.academicYear.name,
        class: enrollment.class,
        section: enrollment.section,
        shift: enrollment.shift.name,
        group: enrollment.group?.name ?? null,
        roll: enrollment.roll,
        status: enrollment.status,
        category: enrollment.category,
      },
      exempt: Boolean(enrollment?.category?.feeExempt),
      academicYearId: yearId ?? null,
      dues: thisYear,
      earlierDues: earlier,
      totals: { amount: sum(thisYear, 'amount'), waiver: sum(thisYear, 'waiver'), paid: sum(thisYear, 'paid'), due: sum(thisYear, 'due'), earlierDue: sum(earlier, 'due') },
      waivers,
      receipts: receipts.map((r) => ({ id: r.id, receiptNo: r.receiptNo, date: dateKey(r.date), total: taka(r.total), method: r.method, status: r.status })),
    };
  }

  // ================================================================ collection

  /**
   * Takes a payment at the office: writes the money receipt, marks the dues paid and posts the
   * receipt voucher (Dr cash/bank, Cr each fee head's income ledger), all in one transaction.
   */
  async collect(input: z.output<typeof collectSchema>) {
    await this.accounts.ensureDefaults();
    const instituteId = RequestContext.requireInstituteId();
    const userId = RequestContext.get()?.userId ?? null;
    const student = await this.db.student.findFirst({ where: { id: input.studentId }, select: { id: true, studentCode: true, name: true } });
    if (!student) throw this.bad('studentId', 'Unknown student');

    const dues = await this.db.studentFee.findMany({ where: { id: { in: input.dues.map((d) => d.studentFeeId) }, studentId: student.id } });
    const dueById = new Map(dues.map((d) => [d.id, d]));
    input.dues.forEach((d, i) => {
      const f = dueById.get(d.studentFeeId);
      if (!f) throw this.bad(`dues.${i}.studentFeeId`, 'This due does not belong to the student');
      const left = outstanding({ amount: toPaisa(f.amount), waiver: toPaisa(f.waiver), paid: toPaisa(f.paid) });
      if (toPaisa(d.amount) > left) throw this.bad(`dues.${i}.amount`, `${f.label}: only ${fromPaisa(left)} is due`);
    });
    const extraHeads = await this.db.feeHead.findMany({ where: { id: { in: input.extras.map((e) => e.feeHeadId) }, isActive: true } });
    const headById = new Map((await this.db.feeHead.findMany({ where: { id: { in: [...dues.map((d) => d.feeHeadId), ...extraHeads.map((h) => h.id)] } } })).map((h) => [h.id, h]));
    input.extras.forEach((e, i) => {
      if (!extraHeads.some((h) => h.id === e.feeHeadId)) throw this.bad(`extras.${i}.feeHeadId`, 'Unknown or inactive fee head');
    });

    const ledger = input.ledgerId ? await this.db.ledger.findFirst({ where: { id: input.ledgerId, isActive: true } }) : await this.accounts.systemLedger(METHOD_LEDGER[input.method], instituteId);
    if (!ledger?.isCashBank) throw this.bad('ledgerId', 'Choose a cash or bank account');

    const items = [
      ...input.dues.map((d) => {
        const f = dueById.get(d.studentFeeId)!;
        return { studentFeeId: f.id, feeHeadId: f.feeHeadId, label: f.label, amount: toPaisa(d.amount) };
      }),
      ...input.extras.map((e) => ({ studentFeeId: null, feeHeadId: e.feeHeadId, label: e.label ?? headById.get(e.feeHeadId)!.name, amount: toPaisa(e.amount) })),
    ];
    const total = items.reduce((s, i) => s + i.amount, 0);
    const enrollment = await this.currentEnrollment(student.id);

    const receipt = await this.db.$transaction(async (tx) => {
      const receiptNo = await nextNumber(tx, instituteId, 'MR', input.date, 6);
      const r = await tx.moneyReceipt.create({
        data: {
          instituteId,
          receiptNo,
          studentId: student.id,
          enrollmentId: enrollment?.id ?? null,
          date: dateOnly(input.date),
          method: input.method,
          ledgerId: ledger.id,
          reference: input.reference ?? null,
          total: fromPaisa(total),
          note: input.note ?? null,
          receivedBy: userId,
        },
      });
      await tx.moneyReceiptItem.createMany({
        data: items.map((i) => ({ instituteId, receiptId: r.id, studentFeeId: i.studentFeeId, feeHeadId: i.feeHeadId, label: i.label, amount: fromPaisa(i.amount) })),
      });
      for (const d of input.dues) {
        const f = dueById.get(d.studentFeeId)!;
        const paid = toPaisa(f.paid) + toPaisa(d.amount);
        // Guarded by the old paid value, so two cashiers cannot take the same due twice.
        const moved = await tx.studentFee.updateMany({
          where: { id: f.id, paid: f.paid },
          data: { paid: fromPaisa(paid), status: dueStatus(toPaisa(f.amount), toPaisa(f.waiver), paid) },
        });
        if (!moved.count) throw new ConflictException(`${f.label} was paid by someone else just now. Reload and try again.`);
      }
      const byLedger = new Map<string, number>();
      for (const i of items) {
        const l = headById.get(i.feeHeadId)!.ledgerId;
        byLedger.set(l, (byLedger.get(l) ?? 0) + i.amount);
      }
      const voucher = await this.accounts.post(tx, instituteId, {
        type: 'RECEIPT',
        date: input.date,
        narration: `Money receipt ${receiptNo}: ${student.studentCode} ${student.name}`,
        party: student.name,
        source: 'FEE_RECEIPT',
        sourceId: r.id,
        lines: [{ ledgerId: ledger.id, debit: fromPaisa(total) }, ...[...byLedger].map(([ledgerId, p]) => ({ ledgerId, credit: fromPaisa(p) }))],
      });
      return tx.moneyReceipt.update({ where: { id: r.id }, data: { voucherId: voucher.id } });
    });
    await this.audit.log({ module: 'fees', entity: 'MoneyReceipt', entityId: receipt.id, action: 'CREATE', after: { receiptNo: receipt.receiptNo, studentCode: student.studentCode, total: fromPaisa(total), method: input.method } });
    return this.receipt(receipt.id);
  }

  /** Cancels a receipt: the dues it paid become due again and its voucher is cancelled. */
  async cancelReceipt(id: string, reason: string) {
    const r = await this.db.moneyReceipt.findFirst({ where: { id }, include: { items: true } });
    if (!r) throw new NotFoundException('Receipt not found');
    if (r.status === 'CANCELLED') throw new ConflictException('This receipt is already cancelled');
    const userId = RequestContext.get()?.userId ?? null;
    await this.db.$transaction(async (tx) => {
      const moved = await tx.moneyReceipt.updateMany({ where: { id, status: 'ACTIVE' }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: userId, cancelReason: reason } });
      if (!moved.count) throw new ConflictException('This receipt is already cancelled');
      for (const item of r.items) {
        if (!item.studentFeeId) continue;
        const f = await tx.studentFee.findFirst({ where: { id: item.studentFeeId } });
        if (!f) continue;
        const paid = Math.max(0, toPaisa(f.paid) - toPaisa(item.amount));
        await tx.studentFee.update({ where: { id: f.id }, data: { paid: fromPaisa(paid), status: dueStatus(toPaisa(f.amount), toPaisa(f.waiver), paid) } });
      }
      if (r.voucherId) await this.accounts.cancelVoucherTx(tx, r.voucherId, `Receipt ${r.receiptNo} cancelled: ${reason}`);
    });
    await this.audit.log({ module: 'fees', entity: 'MoneyReceipt', entityId: id, action: 'UPDATE', before: { status: 'ACTIVE' }, after: { status: 'CANCELLED', reason } });
    return this.receipt(id);
  }

  async receipts(q: z.output<typeof receiptListSchema>) {
    const search = q.search?.trim();
    const students = search
      ? await this.db.student.findMany({ where: { OR: [{ studentCode: { contains: search } }, { name: { contains: search, mode: 'insensitive' } }] }, select: { id: true }, take: 200 })
      : [];
    const where: Prisma.MoneyReceiptWhereInput = {
      ...(q.studentId ? { studentId: q.studentId } : {}),
      ...(q.includeCancelled ? {} : { status: 'ACTIVE' }),
      ...(q.from || q.to ? { date: { ...(q.from ? { gte: dateOnly(q.from) } : {}), ...(q.to ? { lte: dateOnly(q.to) } : {}) } } : {}),
      ...(search ? { OR: [{ receiptNo: { contains: search, mode: 'insensitive' } }, { studentId: { in: students.map((s) => s.id) } }] } : {}),
    };
    const [rows, total, sum] = await Promise.all([
      this.db.moneyReceipt.findMany({ where, orderBy: [{ date: 'desc' }, { receiptNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.db.moneyReceipt.count({ where }),
      this.db.moneyReceipt.aggregate({ where: { ...where, status: 'ACTIVE' }, _sum: { total: true } }),
    ]);
    const studentRows = await this.db.student.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.studentId))] } }, select: { id: true, studentCode: true, name: true } });
    const byId = new Map(studentRows.map((s) => [s.id, s]));
    const users = await this.userNames(rows.map((r) => r.receivedBy));
    return {
      ...paginated(
        rows.map((r) => ({
          id: r.id,
          receiptNo: r.receiptNo,
          date: dateKey(r.date),
          student: byId.get(r.studentId) ?? null,
          method: r.method,
          reference: r.reference,
          total: taka(r.total),
          status: r.status,
          receivedBy: (r.receivedBy && users.get(r.receivedBy)) || null,
        })),
        total,
        q,
      ),
      sum: taka(sum._sum.total),
    };
  }

  private async userNames(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    const users = list.length ? await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return new Map(users.map((u) => [u.id, u.fullName]));
  }

  async receipt(id: string) {
    const r = await this.db.moneyReceipt.findFirst({ where: { id }, include: { items: true } });
    if (!r) throw new NotFoundException('Receipt not found');
    const [student, enrollment, ledger, users, voucher] = await Promise.all([
      this.db.student.findFirst({ where: { id: r.studentId }, select: { id: true, studentCode: true, name: true, nameBn: true, fatherName: true, mobile: true, guardianMobile: true } }),
      r.enrollmentId
        ? this.db.studentEnrollment.findFirst({
            where: { id: r.enrollmentId },
            select: { roll: true, academicYear: { select: { name: true } }, class: { select: { name: true, nameBn: true } }, section: { select: { name: true } }, shift: { select: { name: true } }, group: { select: { name: true } } },
          })
        : null,
      this.db.ledger.findFirst({ where: { id: r.ledgerId }, select: { id: true, name: true } }),
      this.userNames([r.receivedBy, r.cancelledBy]),
      r.voucherId ? this.db.voucher.findFirst({ where: { id: r.voucherId }, select: { id: true, voucherNo: true } }) : null,
    ]);
    return {
      id: r.id,
      receiptNo: r.receiptNo,
      date: dateKey(r.date),
      student,
      enrollment: enrollment && {
        year: enrollment.academicYear.name,
        class: enrollment.class.name,
        classBn: enrollment.class.nameBn,
        section: enrollment.section.name,
        shift: enrollment.shift.name,
        group: enrollment.group?.name ?? null,
        roll: enrollment.roll,
      },
      method: r.method,
      ledger,
      reference: r.reference,
      note: r.note,
      total: taka(r.total),
      status: r.status,
      voucher,
      receivedById: r.receivedBy,
      receivedBy: (r.receivedBy && users.get(r.receivedBy)) || null,
      createdAt: r.createdAt,
      cancelledAt: r.cancelledAt,
      cancelledBy: (r.cancelledBy && users.get(r.cancelledBy)) || null,
      cancelReason: r.cancelReason,
      items: r.items.map((i) => ({ id: i.id, studentFeeId: i.studentFeeId, feeHeadId: i.feeHeadId, label: i.label, amount: taka(i.amount) })),
    };
  }
}
