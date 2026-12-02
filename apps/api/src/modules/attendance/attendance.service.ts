import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { AttendanceStatus as DbStatus } from '@prisma/client';
import { EVENTS, type AttendanceAbsentEvent, type AuthUser, type devicePunchSchema, type saveSheetSchema } from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { accessibleSections, assertSectionAccess } from '../../common/auth/section-access';
import { RequestContext } from '../../common/context/request-context';
import { dateKey, dateOnly, dhakaDateString, dhakaTime, eachDay, monthRange, parseDeviceTime } from '../../common/dates';
import { PrismaService } from '../../common/prisma/prisma.service';
import { hashToken } from '../auth/token.util';
import { AttendanceSettingsService } from './attendance-settings.service';

type Status = 'PRESENT' | 'ABSENT' | 'LATE' | 'LEAVE';
export interface Counts {
  present: number;
  late: number;
  absent: number;
  leave: number;
}
const zero = (): Counts => ({ present: 0, late: 0, absent: 0, leave: 0 });
const bump = (c: Counts, s: Status) => {
  c[s.toLowerCase() as keyof Counts]++;
};
/** Present + late, as a percentage of days/records taken. */
export const percent = (c: Counts) => {
  const total = c.present + c.late + c.absent + c.leave;
  return total ? Math.round(((c.present + c.late) / total) * 1000) / 10 : null;
};

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: AttendanceSettingsService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  private get db() {
    return this.prisma.db;
  }

  /** The academic year a date belongs to: by start/end dates, else the current year. */
  async yearFor(date: string) {
    const d = dateOnly(date);
    const year =
      (await this.db.academicYear.findFirst({ where: { startDate: { lte: d }, endDate: { gte: d } } })) ??
      (await this.db.academicYear.findFirst({ where: { isCurrent: true } }));
    if (!year) throw new BadRequestException('No academic year is set up');
    return year;
  }

  /** Active students of a section for a year, ordered by roll. */
  private async roster(sectionId: string, academicYearId: string) {
    const rows = await this.db.studentEnrollment.findMany({
      where: { sectionId, academicYearId, student: { deletedAt: null, isActive: true } },
      include: { student: { select: { id: true, studentCode: true, name: true, nameBn: true, guardianMobile: true, mobile: true } } },
      orderBy: { roll: 'asc' },
    });
    return rows.map((e) => ({ ...e.student, roll: e.roll }));
  }

  // ---------------------------------------------------------------- taking attendance

  async sheet(user: AuthUser, sectionId: string, date: string, periodId?: string | null) {
    const year = await this.yearFor(date);
    const section = await this.db.section.findFirst({ where: { id: sectionId }, include: { class: true, shift: true } });
    if (!section) throw new BadRequestException('Section not found');
    await assertSectionAccess(this.db, user, sectionId, year.id);
    const periodKey = periodId ?? '';
    const d = dateOnly(date);

    const students = await this.roster(sectionId, year.id);
    const ids = students.map((s) => s.id);
    const [records, leaves, holiday] = await Promise.all([
      this.db.attendanceRecord.findMany({ where: { studentId: { in: ids }, date: d, periodKey } }),
      this.db.leaveRecord.findMany({ where: { studentId: { in: ids }, fromDate: { lte: d }, toDate: { gte: d } } }),
      this.settings.holidayOn(date),
    ]);
    const byStudent = new Map(records.map((r) => [r.studentId, r]));
    const onLeave = new Set(leaves.map((l) => l.studentId));
    return {
      date,
      periodId: periodId ?? null,
      section: { id: section.id, name: section.name, class: section.class.name, shift: section.shift.name },
      academicYear: { id: year.id, name: year.name },
      holiday: holiday ? { title: holiday.title } : null,
      taken: records.length > 0,
      students: students.map((s) => {
        const r = byStudent.get(s.id);
        return {
          studentId: s.id,
          studentCode: s.studentCode,
          name: s.name,
          nameBn: s.nameBn,
          roll: s.roll,
          status: (r?.status ?? null) as Status | null,
          source: r?.source ?? null,
          inAt: r?.inAt ?? null,
          outAt: r?.outAt ?? null,
          note: r?.note ?? null,
          onLeave: onLeave.has(s.id),
        };
      }),
    };
  }

  async save(user: AuthUser, input: z.output<typeof saveSheetSchema>) {
    if (input.date > dhakaDateString()) throw new BadRequestException('Attendance cannot be taken for a future date');
    const year = await this.yearFor(input.date);
    if (!(await this.db.section.findFirst({ where: { id: input.sectionId } }))) throw new BadRequestException('Section not found');
    await assertSectionAccess(this.db, user, input.sectionId, year.id);
    if (input.periodId && !(await this.db.attendancePeriod.findFirst({ where: { id: input.periodId } }))) {
      throw new BadRequestException('Period not found');
    }

    const roster = new Set((await this.roster(input.sectionId, year.id)).map((s) => s.id));
    const outsiders = input.records.filter((r) => !roster.has(r.studentId));
    if (outsiders.length) throw new BadRequestException(`${outsiders.length} student(s) are not in this section`);

    const periodKey = input.periodId ?? '';
    const d = dateOnly(input.date);
    const instituteId = RequestContext.requireInstituteId();
    const previous = new Map(
      (await this.db.attendanceRecord.findMany({ where: { studentId: { in: [...roster] }, date: d, periodKey } })).map((r) => [r.studentId, r.status]),
    );

    await this.db.$transaction(
      input.records.map((r) =>
        this.db.attendanceRecord.upsert({
          where: { instituteId_studentId_date_periodKey: { instituteId, studentId: r.studentId, date: d, periodKey } },
          create: {
            instituteId,
            academicYearId: year.id,
            sectionId: input.sectionId,
            studentId: r.studentId,
            date: d,
            periodKey,
            status: r.status as DbStatus,
            note: r.note,
            takenBy: user.id,
          },
          update: { status: r.status as DbStatus, note: r.note ?? null, takenBy: user.id, sectionId: input.sectionId, deletedAt: null },
        }),
      ),
    );

    const counts = zero();
    input.records.forEach((r) => bump(counts, r.status));
    await this.audit.log({
      module: 'attendance',
      entity: 'AttendanceSheet',
      entityId: input.sectionId,
      action: previous.size ? 'UPDATE' : 'CREATE',
      after: { date: input.date, periodId: input.periodId ?? null, ...counts },
    });

    // Tell listeners (SMS) about students newly marked absent or late, for daily attendance only.
    if (!input.periodId) {
      const changed = input.records
        .filter((r) => (r.status === 'ABSENT' || r.status === 'LATE') && previous.get(r.studentId) !== r.status)
        .map((r) => ({ studentId: r.studentId, status: r.status as 'ABSENT' | 'LATE' }));
      if (changed.length) {
        const event: AttendanceAbsentEvent = { instituteId, date: input.date, sectionId: input.sectionId, students: changed };
        this.events.emit(EVENTS.attendanceAbsent, event);
      }
    }
    return { saved: input.records.length, ...counts };
  }

  async removeSheet(user: AuthUser, sectionId: string, date: string, periodId?: string | null) {
    const year = await this.yearFor(date);
    await assertSectionAccess(this.db, user, sectionId, year.id);
    const { count } = await this.db.attendanceRecord.deleteMany({ where: { sectionId, date: dateOnly(date), periodKey: periodId ?? '' } });
    await this.audit.log({ module: 'attendance', entity: 'AttendanceSheet', entityId: sectionId, action: 'DELETE', before: { date, periodId, records: count } });
    return { deleted: count };
  }

  // ---------------------------------------------------------------- devices

  /** Records punches from a device, then marks each mapped student present or late. */
  async devicePunch(apiKey: string | undefined, input: z.output<typeof devicePunchSchema>) {
    if (!apiKey) throw new UnauthorizedException('Missing device key');
    const device = await this.prisma.attendanceDevice.findFirst({ where: { apiKeyHash: hashToken(apiKey), deletedAt: null, isActive: true } });
    if (!device) throw new UnauthorizedException('Unknown or disabled device');
    RequestContext.set({ instituteId: device.instituteId, userName: `Device ${device.name}` });
    const instituteId = device.instituteId;

    const parsed = input.punches.map((p) => ({ userId: p.userId, at: parseDeviceTime(p.time) }));
    const invalid = parsed.filter((p) => !p.at).length;
    const valid = parsed.filter((p): p is { userId: string; at: Date } => Boolean(p.at));

    const mappings = await this.db.deviceMapping.findMany({ where: { deviceUserId: { in: [...new Set(valid.map((p) => p.userId))] } } });
    const studentOf = new Map(mappings.map((m) => [m.deviceUserId, m.studentId]));
    await this.db.devicePunch.createMany({
      data: valid.map((p) => ({ instituteId, deviceId: device.id, deviceUserId: p.userId, punchedAt: p.at, studentId: studentOf.get(p.userId) ?? null })),
      skipDuplicates: true,
    });
    await this.prisma.attendanceDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });

    // Earliest and latest punch per student per (Dhaka) day.
    const perDay = new Map<string, { studentId: string; date: string; first: Date; last: Date }>();
    for (const p of valid) {
      const studentId = studentOf.get(p.userId);
      if (!studentId) continue;
      const date = dhakaDateString(p.at);
      const key = `${studentId}|${date}`;
      const cur = perDay.get(key);
      if (!cur) perDay.set(key, { studentId, date, first: p.at, last: p.at });
      else {
        if (p.at < cur.first) cur.first = p.at;
        if (p.at > cur.last) cur.last = p.at;
      }
    }

    const configs = new Map((await this.db.attendanceTimeConfig.findMany()).map((c) => [c.shiftId, c]));
    let marked = 0;
    for (const day of perDay.values()) {
      if (await this.settings.holidayOn(day.date)) continue;
      const year = await this.yearFor(day.date).catch(() => null);
      if (!year) continue;
      const enrollment = await this.db.studentEnrollment.findFirst({ where: { studentId: day.studentId, academicYearId: year.id } });
      if (!enrollment) continue;
      const cfg = configs.get(enrollment.shiftId);
      const status: DbStatus = cfg && dhakaTime(day.first) > cfg.lateAfter ? 'LATE' : 'PRESENT';
      const d = dateOnly(day.date);
      const existing = await this.db.attendanceRecord.findFirst({ where: { studentId: day.studentId, date: d, periodKey: '' } });
      const inAt = existing?.inAt && existing.inAt < day.first ? existing.inAt : day.first;
      const outAt = day.last > day.first ? (existing?.outAt && existing.outAt > day.last ? existing.outAt : day.last) : (existing?.outAt ?? null);
      if (existing) {
        // A teacher's manual entry wins; the device only fills in the times.
        await this.db.attendanceRecord.update({
          where: { id: existing.id },
          data: existing.source === 'MANUAL' ? { inAt, outAt } : { inAt, outAt, status: existing.status === 'PRESENT' ? 'PRESENT' : status },
        });
      } else {
        await this.db.attendanceRecord.create({
          data: { instituteId, academicYearId: year.id, sectionId: enrollment.sectionId, studentId: day.studentId, date: d, status, source: 'DEVICE', inAt, outAt },
        });
      }
      marked++;
      if (status === 'LATE' && !existing) {
        this.events.emit(EVENTS.attendanceAbsent, {
          instituteId,
          date: day.date,
          sectionId: enrollment.sectionId,
          students: [{ studentId: day.studentId, status: 'LATE' }],
        } satisfies AttendanceAbsentEvent);
      }
    }
    const unknown = [...new Set(valid.filter((p) => !studentOf.has(p.userId)).map((p) => p.userId))];
    return { received: input.punches.length, invalidTimes: invalid, studentsMarked: marked, unknownUserIds: unknown };
  }

  // ---------------------------------------------------------------- reports

  /** Sections in scope for a report (filters + teacher limits), with their class/shift names. */
  private async sectionsFor(user: AuthUser, yearId: string, f: { classId?: string; shiftId?: string; sectionId?: string }) {
    const allowed = await accessibleSections(this.db, user, yearId);
    return this.db.section.findMany({
      where: {
        classId: f.classId,
        shiftId: f.shiftId,
        ...(f.sectionId ? { id: f.sectionId } : {}),
        ...(allowed ? { id: { in: f.sectionId ? allowed.filter((s) => s === f.sectionId) : allowed } } : {}),
      },
      include: { class: true, shift: true },
      orderBy: [{ class: { numericValue: 'asc' } }, { shift: { serial: 'asc' } }, { name: 'asc' }],
    });
  }

  /** One row per student for a day: status (or not taken), in/out time. */
  async dailyDetails(user: AuthUser, date: string, f: { classId?: string; shiftId?: string; sectionId?: string; status?: string }) {
    const year = await this.yearFor(date);
    const sections = await this.sectionsFor(user, year.id, f);
    const enrollments = await this.db.studentEnrollment.findMany({
      where: { academicYearId: year.id, sectionId: { in: sections.map((s) => s.id) }, student: { deletedAt: null, isActive: true } },
      include: { student: { select: { id: true, studentCode: true, name: true, guardianMobile: true } } },
    });
    const records = await this.db.attendanceRecord.findMany({
      where: { date: dateOnly(date), periodKey: '', studentId: { in: enrollments.map((e) => e.studentId) } },
    });
    const byStudent = new Map(records.map((r) => [r.studentId, r]));
    const sectionById = new Map(sections.map((s) => [s.id, s]));
    const rows = enrollments
      .map((e) => {
        const s = sectionById.get(e.sectionId)!;
        const r = byStudent.get(e.studentId);
        return {
          studentId: e.studentId,
          studentCode: e.student.studentCode,
          name: e.student.name,
          guardianMobile: e.student.guardianMobile,
          class: s.class.name,
          classNo: s.class.numericValue,
          shift: s.shift.name,
          section: s.name,
          roll: e.roll,
          status: (r?.status ?? 'NOT_TAKEN') as Status | 'NOT_TAKEN',
          inAt: r?.inAt ? dhakaTime(r.inAt) : null,
          outAt: r?.outAt ? dhakaTime(r.outAt) : null,
        };
      })
      .filter((r) => !f.status || r.status === f.status)
      .sort((a, b) => a.classNo - b.classNo || a.section.localeCompare(b.section) || a.roll - b.roll);
    return { date, academicYear: year.name, rows };
  }

  /** Counts per section for a day. */
  async dailySummary(user: AuthUser, date: string, f: { classId?: string; shiftId?: string }) {
    const { rows } = await this.dailyDetails(user, date, f);
    const bySection = new Map<string, { class: string; shift: string; section: string; total: number; notTaken: number } & Counts>();
    for (const r of rows) {
      const key = `${r.class}|${r.shift}|${r.section}`;
      const cur = bySection.get(key) ?? { class: r.class, shift: r.shift, section: r.section, total: 0, notTaken: 0, ...zero() };
      cur.total++;
      if (r.status === 'NOT_TAKEN') cur.notTaken++;
      else bump(cur, r.status);
      bySection.set(key, cur);
    }
    const sections = [...bySection.values()].map((s) => ({ ...s, percent: percent(s) }));
    const totals = sections.reduce(
      (t, s) => ({ total: t.total + s.total, notTaken: t.notTaken + s.notTaken, present: t.present + s.present, late: t.late + s.late, absent: t.absent + s.absent, leave: t.leave + s.leave }),
      { total: 0, notTaken: 0, ...zero() },
    );
    return { date, sections, totals: { ...totals, percent: percent(totals) } };
  }

  /** Students × days grid for one section and month, with totals per student. */
  async monthlyDetails(user: AuthUser, month: string, sectionId: string) {
    const { from, to } = monthRange(month);
    const year = await this.yearFor(from);
    await assertSectionAccess(this.db, user, sectionId, year.id);
    const section = await this.db.section.findFirst({ where: { id: sectionId }, include: { class: true, shift: true } });
    if (!section) throw new BadRequestException('Section not found');
    const students = await this.roster(sectionId, year.id);
    const [records, holidays] = await Promise.all([
      this.db.attendanceRecord.findMany({
        where: { studentId: { in: students.map((s) => s.id) }, periodKey: '', date: { gte: dateOnly(from), lte: dateOnly(to) } },
      }),
      this.db.holiday.findMany({ where: { fromDate: { lte: dateOnly(to) }, toDate: { gte: dateOnly(from) } } }),
    ]);
    const days = eachDay(from, to);
    const holidayDays = new Set(
      holidays.flatMap((h) => eachDay(dateKey(h.fromDate) < from ? from : dateKey(h.fromDate), dateKey(h.toDate) > to ? to : dateKey(h.toDate))),
    );
    const takenDays = new Set(records.map((r) => dateKey(r.date)));
    const grid = new Map(records.map((r) => [`${r.studentId}|${dateKey(r.date)}`, r.status as Status]));
    return {
      month,
      section: { id: section.id, label: `${section.class.name} / ${section.shift.name} / ${section.name}` },
      days: days.map((d) => ({ date: d, holiday: holidayDays.has(d), taken: takenDays.has(d) })),
      workingDays: takenDays.size,
      students: students.map((s) => {
        const counts = zero();
        const marks: Record<string, Status> = {};
        for (const d of days) {
          const st = grid.get(`${s.id}|${d}`);
          if (st) {
            marks[d] = st;
            bump(counts, st);
          }
        }
        return { studentId: s.id, studentCode: s.studentCode, name: s.name, roll: s.roll, marks, ...counts, percent: percent(counts) };
      }),
    };
  }

  /** Totals per section over a date range (also used for the monthly summary). */
  async sectionSummary(user: AuthUser, from: string, to: string, f: { classId?: string; shiftId?: string }) {
    if (from > to) throw new BadRequestException('The start date is after the end date');
    const year = await this.yearFor(from);
    const sections = await this.sectionsFor(user, year.id, f);
    const records = await this.db.attendanceRecord.findMany({
      where: { sectionId: { in: sections.map((s) => s.id) }, periodKey: '', date: { gte: dateOnly(from), lte: dateOnly(to) } },
      select: { sectionId: true, date: true, status: true },
    });
    const enrolled = await this.db.studentEnrollment.groupBy({
      by: ['sectionId'],
      where: { academicYearId: year.id, sectionId: { in: sections.map((s) => s.id) }, student: { deletedAt: null, isActive: true } },
      _count: { _all: true },
    });
    const students = new Map(enrolled.map((e) => [e.sectionId, e._count._all]));
    return {
      from,
      to,
      sections: sections.map((s) => {
        const mine = records.filter((r) => r.sectionId === s.id);
        const counts = zero();
        mine.forEach((r) => bump(counts, r.status as Status));
        return {
          sectionId: s.id,
          class: s.class.name,
          shift: s.shift.name,
          section: s.name,
          students: students.get(s.id) ?? 0,
          workingDays: new Set(mine.map((r) => dateKey(r.date))).size,
          ...counts,
          percent: percent(counts),
        };
      }),
    };
  }

  /** Today's figures for the dashboard (current year, daily attendance). */
  async today() {
    const date = dhakaDateString();
    const year = await this.db.academicYear.findFirst({ where: { isCurrent: true } });
    if (!year) return { present: 0, absent: 0, late: 0, leave: 0, total: 0 };
    const [grouped, total] = await Promise.all([
      this.db.attendanceRecord.groupBy({ by: ['status'], where: { date: dateOnly(date), periodKey: '', academicYearId: year.id }, _count: { _all: true } }),
      this.db.studentEnrollment.count({ where: { academicYearId: year.id, student: { deletedAt: null, isActive: true } } }),
    ]);
    const c = (s: DbStatus) => grouped.find((g) => g.status === s)?._count._all ?? 0;
    return { present: c('PRESENT') + c('LATE'), absent: c('ABSENT'), late: c('LATE'), leave: c('LEAVE'), total };
  }
}
