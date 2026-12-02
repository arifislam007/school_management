import { applyTenantScope, buildModelMeta } from '../src/common/prisma/tenant-scope';

const IID = '11111111-1111-1111-1111-111111111111';
const meta = buildModelMeta([
  { name: 'User', fields: [{ name: 'id' }, { name: 'instituteId' }, { name: 'deletedAt' }] },
  { name: 'UserRole', fields: [{ name: 'id' }, { name: 'instituteId' }] },
  { name: 'Global', fields: [{ name: 'id' }] },
]);

describe('applyTenantScope', () => {
  it('detects tenant and soft-delete columns', () => {
    expect(meta.User).toEqual({ tenant: true, softDelete: true });
    expect(meta.UserRole).toEqual({ tenant: true, softDelete: false });
    expect(meta.Global).toEqual({ tenant: false, softDelete: false });
  });

  it('scopes reads to the institute and hides soft-deleted rows', () => {
    const args = applyTenantScope(meta.User, 'findMany', { where: { fullName: 'A' } }, IID);
    expect(args.where).toEqual({ fullName: 'A', instituteId: IID, deletedAt: null });
  });

  it('keeps an explicit deletedAt filter', () => {
    const args = applyTenantScope(meta.User, 'count', { where: { deletedAt: { not: null } } }, IID);
    expect(args.where).toEqual({ deletedAt: { not: null }, instituteId: IID });
  });

  it('overrides an attempt to read another institute', () => {
    const args = applyTenantScope(meta.User, 'findFirst', { where: { instituteId: 'other' } }, IID);
    expect(args.where.instituteId).toBe(IID);
  });

  it('adds the institute to creates and rejects foreign institutes', () => {
    expect(applyTenantScope(meta.User, 'create', { data: { fullName: 'A' } }, IID).data).toEqual({
      fullName: 'A',
      instituteId: IID,
    });
    expect(() =>
      applyTenantScope(meta.User, 'create', { data: { instituteId: 'other' } }, IID),
    ).toThrow();
  });

  it('scopes createMany, update, delete and upsert', () => {
    expect(applyTenantScope(meta.UserRole, 'createMany', { data: [{ a: 1 }, { a: 2 }] }, IID).data).toEqual([
      { a: 1, instituteId: IID },
      { a: 2, instituteId: IID },
    ]);
    expect(applyTenantScope(meta.User, 'update', { where: { id: 'x' }, data: {} }, IID).where).toEqual({
      id: 'x',
      instituteId: IID,
    });
    expect(applyTenantScope(meta.User, 'deleteMany', {}, IID).where).toEqual({ instituteId: IID });
    const upsert = applyTenantScope(meta.User, 'upsert', { where: { id: 'x' }, create: {}, update: {} }, IID);
    expect(upsert.where.instituteId).toBe(IID);
    expect(upsert.create.instituteId).toBe(IID);
  });

  it('does not scope by institute in system context, but still hides soft-deleted rows', () => {
    const args = applyTenantScope(meta.User, 'findMany', { where: {} }, undefined);
    expect(args.where).toEqual({ deletedAt: null });
  });

  it('leaves models without tenant columns alone', () => {
    expect(applyTenantScope(meta.Global, 'findMany', { where: { id: 1 } }, IID)).toEqual({ where: { id: 1 } });
  });
});
