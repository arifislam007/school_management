import { BadRequestException } from '@nestjs/common';
import { ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, type AuthUser } from '@school/shared';
import { sanitizeSnapshot } from '../src/common/audit/audit.service';
import { hasPermissions } from '../src/common/auth/permissions.guard';
import { durationToSeconds, generateOpaqueToken, hashToken } from '../src/modules/auth/token.util';
import { normalizePermissions } from '../src/modules/roles/roles.service';

const user = (overrides: Partial<AuthUser> = {}): AuthUser => ({
  id: 'u',
  instituteId: 'i',
  username: 'teacher',
  fullName: 'Teacher',
  userType: 'TEACHER',
  roles: ['SubjectTeacher'],
  permissions: ['exam:view', 'exam:mark_entry'],
  isSuperAdmin: false,
  mustChangePassword: false,
  ...overrides,
});

describe('hasPermissions', () => {
  it('allows routes without requirements', () => {
    expect(hasPermissions(undefined, [])).toBe(true);
  });
  it('requires every listed permission', () => {
    expect(hasPermissions(user(), ['exam:view', 'exam:mark_entry'])).toBe(true);
    expect(hasPermissions(user(), ['exam:view', 'exam:publish'])).toBe(false);
  });
  it('lets SuperAdmin through everything', () => {
    expect(hasPermissions(user({ isSuperAdmin: true, permissions: [] }), ['users:delete'])).toBe(true);
  });
  it('denies anonymous access to protected routes', () => {
    expect(hasPermissions(undefined, ['users:view'])).toBe(false);
  });
});

describe('permission catalog', () => {
  it('default role permissions only use known keys', () => {
    const known = new Set(ALL_PERMISSIONS);
    for (const perms of Object.values(DEFAULT_ROLE_PERMISSIONS)) {
      for (const p of perms) expect(known.has(p)).toBe(true);
    }
  });
  it('rejects unknown permissions and de-duplicates', () => {
    expect(normalizePermissions(['users:view', 'users:view'])).toEqual(['users:view']);
    expect(() => normalizePermissions(['users:fly'])).toThrow(BadRequestException);
  });
});

describe('tokens', () => {
  it('stores only the hash of an opaque token', () => {
    const { raw, hash } = generateOpaqueToken();
    expect(raw.length).toBeGreaterThanOrEqual(64);
    expect(hash).toBe(hashToken(raw));
    expect(hash).not.toContain(raw);
  });
  it('parses durations', () => {
    expect(durationToSeconds('15m')).toBe(900);
    expect(durationToSeconds('1h')).toBe(3600);
    expect(durationToSeconds('7d')).toBe(604800);
    expect(durationToSeconds('120')).toBe(120);
    expect(() => durationToSeconds('soon')).toThrow();
  });
});

describe('sanitizeSnapshot', () => {
  it('removes secrets from audit snapshots, including nested ones', () => {
    const out = sanitizeSnapshot({ username: 'a', passwordHash: 'x', nested: { tokenHash: 'y', ok: 1 } });
    expect(out).toEqual({ username: 'a', nested: { ok: 1 } });
  });
});
