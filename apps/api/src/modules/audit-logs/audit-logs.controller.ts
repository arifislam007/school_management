import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { paginationSchema } from '@school/shared';
import { z } from 'zod';
import { RequirePermissions } from '../../common/auth/decorators';
import { paginated, toSkipTake } from '../../common/pagination';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ApiZodQuery, ZodPipe } from '../../common/validation/zod';

const auditQuerySchema = paginationSchema.extend({
  module: z.string().optional(),
  entity: z.string().optional(),
  entityId: z.string().optional(),
  action: z.enum(['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'LOGIN_FAILED', 'LOGOUT']).optional(),
  actorId: z.string().uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
type AuditQuery = z.infer<typeof auditQuerySchema>;

@ApiTags('Audit Log')
@ApiBearerAuth()
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions('audit:view')
  @ApiZodQuery(auditQuerySchema)
  async list(@Query(new ZodPipe(auditQuerySchema)) q: AuditQuery) {
    const where: Prisma.AuditLogWhereInput = {
      module: q.module,
      entity: q.entity,
      entityId: q.entityId,
      action: q.action,
      actorId: q.actorId,
      ...(q.from || q.to ? { createdAt: { gte: q.from, lte: q.to } } : {}),
      ...(q.search
        ? {
            OR: [
              { actorName: { contains: q.search, mode: 'insensitive' } },
              { entity: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.db.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, ...toSkipTake(q) }),
      this.prisma.db.auditLog.count({ where }),
    ]);
    return paginated(items, total, q);
  }
}
