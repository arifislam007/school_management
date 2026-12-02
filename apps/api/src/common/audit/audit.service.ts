import { Injectable, Logger } from '@nestjs/common';
import { AuditAction, Prisma } from '@prisma/client';
import { RequestContext } from '../context/request-context';
import { PrismaService } from '../prisma/prisma.service';

const SECRET_FIELDS = new Set(['passwordHash', 'tokenHash', 'password']);

export interface AuditEntry {
  module: string;
  entity: string;
  entityId?: string;
  action: AuditAction;
  before?: unknown;
  after?: unknown;
}

/** Removes secrets and normalises Dates so snapshots are safe to store as JSON. */
export function sanitizeSnapshot(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (key, v) => (SECRET_FIELDS.has(key) ? undefined : v)),
  ) as Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Records a create/update/delete. Never throws: auditing must not break the main action. */
  async log(entry: AuditEntry): Promise<void> {
    const ctx = RequestContext.get();
    if (!ctx?.instituteId) return;
    try {
      await this.prisma.db.auditLog.create({
        data: {
          instituteId: ctx.instituteId,
          actorId: ctx.userId,
          actorName: ctx.userName,
          ip: ctx.ip,
          module: entry.module,
          entity: entry.entity,
          entityId: entry.entityId,
          action: entry.action,
          before: sanitizeSnapshot(entry.before),
          after: sanitizeSnapshot(entry.after),
        },
      });
    } catch (err) {
      this.logger.error({ err, entry: { ...entry, before: undefined, after: undefined } }, 'Audit log failed');
    }
  }
}
