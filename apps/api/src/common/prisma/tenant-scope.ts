/**
 * Pure helpers that rewrite Prisma query args to enforce:
 *  1. tenant scoping  – every query on a model with `instituteId` is limited to the current institute
 *  2. soft delete     – reads on a model with `deletedAt` skip deleted rows unless the caller
 *                       filters on `deletedAt` explicitly
 *
 * Limitation: nested writes (e.g. `user.create({ data: { roles: { create: [...] } } })`)
 * are not rewritten. Set `instituteId` yourself on nested creates.
 */

export interface ModelMeta {
  tenant: boolean;
  softDelete: boolean;
}

export type ModelMetaMap = Record<string, ModelMeta>;

const READ_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
]);
const WHERE_WRITE_OPS = new Set(['update', 'updateMany', 'delete', 'deleteMany']);

type Args = Record<string, any>;

export function applyTenantScope(
  meta: ModelMeta | undefined,
  operation: string,
  args: Args | undefined,
  instituteId: string | undefined,
): Args {
  const next: Args = { ...(args ?? {}) };
  if (!meta) return next;

  if (READ_OPS.has(operation)) {
    const where: Args = { ...(next.where ?? {}) };
    if (meta.tenant && instituteId) where.instituteId = instituteId;
    if (meta.softDelete && !('deletedAt' in where)) where.deletedAt = null;
    next.where = where;
    return next;
  }

  if (!meta.tenant || !instituteId) return next;

  if (WHERE_WRITE_OPS.has(operation)) {
    next.where = { ...(next.where ?? {}), instituteId };
    return next;
  }

  switch (operation) {
    case 'create':
      next.data = { ...next.data, instituteId: next.data?.instituteId ?? instituteId };
      if (next.data.instituteId !== instituteId) {
        throw new Error('Cannot create a record for another institute');
      }
      break;
    case 'createMany':
    case 'createManyAndReturn': {
      const rows: Args[] = Array.isArray(next.data) ? next.data : [next.data];
      next.data = rows.map((row) => {
        if (row.instituteId && row.instituteId !== instituteId) {
          throw new Error('Cannot create a record for another institute');
        }
        return { ...row, instituteId };
      });
      break;
    }
    case 'upsert':
      next.where = { ...(next.where ?? {}), instituteId };
      next.create = { ...next.create, instituteId };
      break;
  }
  return next;
}

/** Builds model metadata from Prisma's DMMF so new models are scoped automatically. */
export function buildModelMeta(
  models: ReadonlyArray<{ name: string; fields: ReadonlyArray<{ name: string }> }>,
): ModelMetaMap {
  const map: ModelMetaMap = {};
  for (const model of models) {
    const names = new Set(model.fields.map((f) => f.name));
    map[model.name] = { tenant: names.has('instituteId'), softDelete: names.has('deletedAt') };
  }
  return map;
}
