import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { SETUP_ENTITIES, type SetupEntity } from '@school/shared';
import { AuditService } from '../../../common/audit/audit.service';
import { RequestContext } from '../../../common/context/request-context';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { SETUP, type EntityConfig } from './setup.registry';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Generic list/create/update/delete for the academic setup lists. */
@Injectable()
export class SetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  config(entity: string): EntityConfig {
    if (!(SETUP_ENTITIES as readonly string[]).includes(entity)) {
      throw new NotFoundException(`Unknown setup list: ${entity}`);
    }
    return SETUP[entity as SetupEntity];
  }

  private delegate(cfg: EntityConfig, client: any = this.prisma.db): any {
    return client[cfg.model];
  }

  async list(entity: string, query: Record<string, string | undefined>) {
    const cfg = this.config(entity);
    const where: Record<string, unknown> = {};
    for (const f of cfg.filters ?? []) {
      if (query[f]) where[f] = query[f];
    }
    if (query.search && cfg.searchFields?.length) {
      where.OR = cfg.searchFields.map((f) => ({ [f]: { contains: query.search, mode: 'insensitive' } }));
    }
    return this.delegate(cfg).findMany({ where, orderBy: cfg.orderBy, include: cfg.include });
  }

  async create(entity: string, body: unknown) {
    const cfg = this.config(entity);
    const data = this.parse(cfg, body);
    await cfg.validate?.(this.prisma.db, data);

    const created = await this.prisma.db.$transaction(async (tx: any) => {
      const row = await this.delegate(cfg, tx).create({
        data: { ...data, instituteId: RequestContext.requireInstituteId() },
      });
      await cfg.afterSave?.(tx, row);
      return row;
    });
    await this.audit.log({ module: 'academic', entity: cfg.model, entityId: created.id, action: 'CREATE', after: created });
    return this.one(cfg, created.id);
  }

  async update(entity: string, id: string, body: unknown) {
    const cfg = this.config(entity);
    const before = await this.one(cfg, id);
    // Validate the merged record so cross-field rules see the full picture.
    const data = this.parse(cfg, { ...this.plain(before), ...(body as object) });
    await cfg.validate?.(this.prisma.db, data, id);

    await this.prisma.db.$transaction(async (tx: any) => {
      const row = await this.delegate(cfg, tx).update({ where: { id }, data });
      await cfg.afterSave?.(tx, row);
    });
    const after = await this.one(cfg, id);
    await this.audit.log({ module: 'academic', entity: cfg.model, entityId: id, action: 'UPDATE', before, after });
    return after;
  }

  async remove(entity: string, id: string) {
    const cfg = this.config(entity);
    const before = await this.one(cfg, id);
    const reason = await cfg.inUse?.(this.prisma.db, id, before);
    if (reason) throw new ConflictException(`Cannot delete this ${cfg.label.toLowerCase()}. ${reason}`);

    await this.delegate(cfg).update({
      where: { id },
      data: {
        deletedAt: new Date(),
        ...(cfg.renameOnDelete ? { name: `${before.name}__deleted__${Date.now()}` } : {}),
      },
    });
    await this.audit.log({ module: 'academic', entity: cfg.model, entityId: id, action: 'DELETE', before });
  }

  /** All lookup lists in one call, for dropdowns across the app. */
  async options() {
    const db = this.prisma.db;
    const [years, classes, shifts, sections, groups, categories] = await Promise.all([
      db.academicYear.findMany({
        orderBy: [{ serial: 'desc' }, { name: 'desc' }],
        select: { id: true, name: true, isActive: true, isCurrent: true },
      }),
      db.classLevel.findMany({
        orderBy: [{ numericValue: 'asc' }, { serial: 'asc' }],
        select: { id: true, name: true, nameBn: true, numericValue: true, hasGroups: true },
      }),
      db.shift.findMany({ orderBy: [{ serial: 'asc' }, { name: 'asc' }], select: { id: true, name: true, nameBn: true } }),
      db.section.findMany({
        orderBy: [{ class: { numericValue: 'asc' } }, { serial: 'asc' }, { name: 'asc' }],
        select: { id: true, name: true, classId: true, shiftId: true, class: { select: { name: true } }, shift: { select: { name: true } } },
      }),
      db.studyGroup.findMany({ orderBy: [{ serial: 'asc' }, { name: 'asc' }], select: { id: true, name: true, nameBn: true } }),
      db.studentCategory.findMany({ orderBy: [{ serial: 'asc' }, { name: 'asc' }], select: { id: true, name: true, nameBn: true, feeExempt: true } }),
    ]);
    return {
      years,
      classes,
      shifts,
      sections: sections.map(({ class: c, shift: s, ...rest }) => ({
        ...rest,
        label: `${c.name} / ${s.name} / ${rest.name}`,
      })),
      groups,
      categories,
    };
  }

  /** Active users who can be assigned to teach. */
  teachers() {
    return this.prisma.db.user.findMany({
      where: { isActive: true, userType: { in: ['TEACHER', 'ADMIN'] } },
      orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true, username: true, userType: true },
    });
  }

  private async one(cfg: EntityConfig, id: string): Promise<any> {
    const row = await this.delegate(cfg).findFirst({ where: { id }, include: cfg.include });
    if (!row) throw new NotFoundException(`${cfg.label} not found`);
    return row;
  }

  private parse(cfg: EntityConfig, body: unknown): Record<string, any> {
    const result = cfg.schema.safeParse(body);
    if (!result.success) {
      const errors: Record<string, string[]> = {};
      for (const issue of result.error.issues) (errors[issue.path.join('.') || '_'] ??= []).push(issue.message);
      throw new BadRequestException({ statusCode: 400, message: 'Validation failed', errors });
    }
    return result.data;
  }

  /** Drops relations and system columns so a stored row can be re-validated as input. */
  private plain(row: Record<string, any>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      if (['id', 'instituteId', 'legacyId', 'createdAt', 'updatedAt', 'deletedAt'].includes(k)) continue;
      if (v !== null && typeof v === 'object' && !(v instanceof Date)) continue;
      out[k] = v;
    }
    return out;
  }
}
