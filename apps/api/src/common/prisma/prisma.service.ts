import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { RequestContext } from '../context/request-context';
import { applyTenantScope, buildModelMeta } from './tenant-scope';

const MODEL_META = buildModelMeta(Prisma.dmmf.datamodel.models);

function createScopedClient(client: PrismaClient) {
  return client.$extends({
    name: 'tenant-scope',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const scoped = applyTenantScope(
            MODEL_META[model],
            operation,
            args as Record<string, unknown>,
            RequestContext.instituteId(),
          );
          return query(scoped as typeof args);
        },
      },
    },
  });
}

export type ScopedPrisma = ReturnType<typeof createScopedClient>;

/**
 * Two ways to reach the database:
 *  - `prisma.db`  → tenant-scoped + soft-delete aware. Use this in feature code.
 *  - `prisma.<model>` (the raw client) → no scoping. Only for auth lookups, seeds and
 *    system jobs that legitimately work across institutes.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  readonly db: ScopedPrisma;

  constructor() {
    super();
    this.db = createScopedClient(this);
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Connected to PostgreSQL');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
