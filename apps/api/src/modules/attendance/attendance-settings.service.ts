import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { z } from 'zod';
import type { deviceMappingSchema, deviceSchema, holidaySchema, leaveSchema, periodSchema, timeConfigSchema } from '@school/shared';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { dateKey, dateOnly } from '../../common/dates';
import { parseSpreadsheet } from '../../common/excel/excel';
import { PrismaService } from '../../common/prisma/prisma.service';
import { generateOpaqueToken, hashToken } from '../auth/token.util';

/* eslint-disable @typescript-eslint/no-explicit-any */

@Injectable()
export class AttendanceSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.db;
  }
  private inst() {
    return RequestContext.requireInstituteId();
  }
  private log(entity: string, entityId: string, action: 'CREATE' | 'UPDATE' | 'DELETE', before?: unknown, after?: unknown) {
    return this.audit.log({ module: 'attendance', entity, entityId, action, before, after });
  }

  // ---------------------------------------------------------------- periods

  periods() {
    return this.db.attendancePeriod.findMany({ orderBy: [{ serial: 'asc' }, { name: 'asc' }] });
  }
  async savePeriod(data: z.output<typeof periodSchema>, id?: string) {
    const row = id
      ? await this.db.attendancePeriod.update({ where: { id: (await this.find('attendancePeriod', id)).id }, data })
      : await this.db.attendancePeriod.create({ data: { ...data, instituteId: this.inst() } });
    await this.log('AttendancePeriod', row.id, id ? 'UPDATE' : 'CREATE', undefined, row);
    return row;
  }
  async removePeriod(id: string) {
    const row = await this.find('attendancePeriod', id);
    const used = await this.db.attendanceRecord.count({ where: { periodKey: id } });
    if (used) throw new ConflictException(`This period has ${used} attendance record(s) and cannot be deleted`);
    await this.db.attendancePeriod.update({ where: { id }, data: { deletedAt: new Date(), name: `${row.name}__deleted__${Date.now()}` } });
    await this.log('AttendancePeriod', id, 'DELETE', row);
  }

  // ---------------------------------------------------------------- times per shift

  async timeConfigs() {
    const [configs, shifts] = await Promise.all([
      this.db.attendanceTimeConfig.findMany(),
      this.db.shift.findMany({ orderBy: { serial: 'asc' }, select: { id: true, name: true } }),
    ]);
    return shifts.map((s) => ({ shift: s, config: configs.find((c) => c.shiftId === s.id) ?? null }));
  }
  async saveTimeConfig(data: z.output<typeof timeConfigSchema>) {
    if (!(await this.db.shift.findFirst({ where: { id: data.shiftId } }))) throw new BadRequestException('Shift not found');
    const existing = await this.db.attendanceTimeConfig.findFirst({ where: { shiftId: data.shiftId, deletedAt: undefined } });
    const row = existing
      ? await this.db.attendanceTimeConfig.update({ where: { id: existing.id }, data: { ...data, deletedAt: null } })
      : await this.db.attendanceTimeConfig.create({ data: { ...data, instituteId: this.inst() } });
    await this.log('AttendanceTimeConfig', row.id, existing ? 'UPDATE' : 'CREATE', existing, row);
    return row;
  }

  // ---------------------------------------------------------------- holidays

  holidays(year?: string) {
    const where = year && /^\d{4}$/.test(year) ? { fromDate: { lte: dateOnly(`${year}-12-31`) }, toDate: { gte: dateOnly(`${year}-01-01`) } } : {};
    return this.db.holiday.findMany({ where, orderBy: { fromDate: 'asc' } });
  }
  async saveHoliday(data: z.output<typeof holidaySchema>, id?: string) {
    const values = { title: data.title, fromDate: dateOnly(data.fromDate), toDate: dateOnly(data.toDate) };
    const row = id
      ? await this.db.holiday.update({ where: { id: (await this.find('holiday', id)).id }, data: values })
      : await this.db.holiday.create({ data: { ...values, instituteId: this.inst() } });
    await this.log('Holiday', row.id, id ? 'UPDATE' : 'CREATE', undefined, row);
    return row;
  }
  async removeHoliday(id: string) {
    const row = await this.find('holiday', id);
    await this.db.holiday.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.log('Holiday', id, 'DELETE', row);
  }
  /** The holiday covering a date, if any. */
  holidayOn(date: string) {
    const d = dateOnly(date);
    return this.db.holiday.findFirst({ where: { fromDate: { lte: d }, toDate: { gte: d } } });
  }

  // ---------------------------------------------------------------- devices

  async devices() {
    const rows = await this.db.attendanceDevice.findMany({ orderBy: { name: 'asc' } });
    return rows.map(({ apiKeyHash: _h, ...d }) => d);
  }
  /** Creates a device. The API key is returned only once. */
  async createDevice(data: z.output<typeof deviceSchema>) {
    const apiKey = `dev_${generateOpaqueToken(24).raw}`;
    const row = await this.db.attendanceDevice.create({
      data: { ...data, instituteId: this.inst(), apiKeyHash: hashToken(apiKey), apiKeyHint: apiKey.slice(-4) },
    });
    await this.log('AttendanceDevice', row.id, 'CREATE', undefined, { name: row.name, deviceCode: row.deviceCode });
    const { apiKeyHash: _h, ...device } = row;
    return { device, apiKey };
  }
  async updateDevice(id: string, data: z.output<typeof deviceSchema>) {
    await this.find('attendanceDevice', id);
    const { apiKeyHash: _h, ...row } = await this.db.attendanceDevice.update({ where: { id }, data });
    await this.log('AttendanceDevice', id, 'UPDATE', undefined, row);
    return row;
  }
  async rotateDeviceKey(id: string) {
    await this.find('attendanceDevice', id);
    const apiKey = `dev_${generateOpaqueToken(24).raw}`;
    await this.db.attendanceDevice.update({ where: { id }, data: { apiKeyHash: hashToken(apiKey), apiKeyHint: apiKey.slice(-4) } });
    await this.log('AttendanceDevice', id, 'UPDATE', undefined, { apiKeyRotated: true });
    return { apiKey };
  }
  async removeDevice(id: string) {
    const row = await this.find('attendanceDevice', id);
    // Replace the key hash so a deleted device can never authenticate again.
    await this.db.attendanceDevice.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false, apiKeyHash: `deleted:${id}:${Date.now()}`, deviceCode: `${row.deviceCode}__deleted__${Date.now()}` },
    });
    await this.log('AttendanceDevice', id, 'DELETE', { name: row.name });
  }

  // ---------------------------------------------------------------- device ↔ student mapping

  async mappings(search?: string) {
    const rows = await this.db.deviceMapping.findMany({ orderBy: { deviceUserId: 'asc' }, take: 1000 });
    const students = await this.db.student.findMany({
      where: { id: { in: rows.map((r) => r.studentId) } },
      select: { id: true, studentCode: true, name: true },
    });
    const byId = new Map(students.map((s) => [s.id, s]));
    const list = rows.map((r) => ({ ...r, student: byId.get(r.studentId) ?? null }));
    const q = search?.trim().toLowerCase();
    return q ? list.filter((r) => r.deviceUserId.toLowerCase().includes(q) || r.student?.name.toLowerCase().includes(q) || r.student?.studentCode.toLowerCase().includes(q)) : list;
  }
  async createMapping(data: z.output<typeof deviceMappingSchema>) {
    if (!(await this.db.student.findFirst({ where: { id: data.studentId } }))) throw new BadRequestException('Student not found');
    const existing = await this.db.deviceMapping.findFirst({ where: { deviceUserId: data.deviceUserId, deletedAt: undefined } });
    if (existing && !existing.deletedAt) throw new ConflictException(`Device user id ${data.deviceUserId} is already mapped`);
    const row = existing
      ? await this.db.deviceMapping.update({ where: { id: existing.id }, data: { studentId: data.studentId, deletedAt: null } })
      : await this.db.deviceMapping.create({ data: { ...data, instituteId: this.inst() } });
    await this.log('DeviceMapping', row.id, 'CREATE', undefined, row);
    return row;
  }
  async removeMapping(id: string) {
    const row = await this.find('deviceMapping', id);
    await this.db.deviceMapping.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.log('DeviceMapping', id, 'DELETE', row);
  }
  /** Excel with "Device User ID" and "Student ID" columns. Replaces existing mappings for those ids. */
  async importMappings(file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Choose an Excel file');
    const sheet = await parseSpreadsheet(file.buffer, file.originalname, 5000);
    const col = (...names: string[]) => sheet.headers.find((h) => names.includes(h.toLowerCase().replace(/[^a-z]/g, '')));
    const devCol = col('deviceuserid', 'cardno', 'cardnumber', 'userid', 'deviceid');
    const idCol = col('studentid', 'studentcode');
    if (!devCol || !idCol) throw new BadRequestException('The file needs "Device User ID" and "Student ID" columns');
    const students = await this.db.student.findMany({
      where: { studentCode: { in: sheet.rows.map((r) => r.values[idCol]) } },
      select: { id: true, studentCode: true },
    });
    const byCode = new Map(students.map((s) => [s.studentCode, s.id]));
    const errors: { row: number; message: string }[] = [];
    let saved = 0;
    for (const r of sheet.rows) {
      const deviceUserId = r.values[devCol];
      const studentId = byCode.get(r.values[idCol]);
      if (!deviceUserId || !studentId) {
        errors.push({ row: r.rowNumber, message: !deviceUserId ? 'Device user id is empty' : `Unknown student ID ${r.values[idCol]}` });
        continue;
      }
      const existing = await this.db.deviceMapping.findFirst({ where: { deviceUserId, deletedAt: undefined } });
      if (existing) await this.db.deviceMapping.update({ where: { id: existing.id }, data: { studentId, deletedAt: null } });
      else await this.db.deviceMapping.create({ data: { deviceUserId, studentId, instituteId: this.inst() } });
      saved++;
    }
    await this.audit.log({ module: 'attendance', entity: 'DeviceMapping', action: 'CREATE', after: { imported: saved, errors: errors.length } });
    return { saved, errors };
  }

  // ---------------------------------------------------------------- leave

  async leaves(query: { studentId?: string; from?: string; to?: string }) {
    const where: Record<string, unknown> = {};
    if (query.studentId) where.studentId = query.studentId;
    if (query.from) where.toDate = { gte: dateOnly(query.from) };
    if (query.to) where.fromDate = { lte: dateOnly(query.to) };
    const rows = await this.db.leaveRecord.findMany({ where, orderBy: { fromDate: 'desc' }, take: 500 });
    const students = await this.db.student.findMany({
      where: { id: { in: rows.map((r) => r.studentId) } },
      select: { id: true, studentCode: true, name: true },
    });
    const byId = new Map(students.map((s) => [s.id, s]));
    return rows.map((r) => ({ ...r, fromDate: dateKey(r.fromDate), toDate: dateKey(r.toDate), student: byId.get(r.studentId) ?? null }));
  }
  async createLeave(data: z.output<typeof leaveSchema>) {
    if (!(await this.db.student.findFirst({ where: { id: data.studentId } }))) throw new BadRequestException('Student not found');
    const overlap = await this.db.leaveRecord.findFirst({
      where: { studentId: data.studentId, fromDate: { lte: dateOnly(data.toDate) }, toDate: { gte: dateOnly(data.fromDate) } },
    });
    if (overlap) throw new ConflictException('This student already has leave on some of these days');
    const row = await this.db.leaveRecord.create({
      data: {
        instituteId: this.inst(),
        studentId: data.studentId,
        fromDate: dateOnly(data.fromDate),
        toDate: dateOnly(data.toDate),
        reason: data.reason,
        createdBy: RequestContext.get()?.userId,
      },
    });
    await this.log('LeaveRecord', row.id, 'CREATE', undefined, row);
    return row;
  }
  async removeLeave(id: string) {
    const row = await this.find('leaveRecord', id);
    await this.db.leaveRecord.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.log('LeaveRecord', id, 'DELETE', row);
  }

  private async find(model: string, id: string): Promise<any> {
    const row = await (this.db as any)[model].findFirst({ where: { id } });
    if (!row) throw new NotFoundException('Not found');
    return row;
  }
}
