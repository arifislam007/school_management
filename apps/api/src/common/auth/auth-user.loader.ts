import { Injectable } from '@nestjs/common';
import { SystemRole, type AuthUser } from '@school/shared';
import { PrismaService } from '../prisma/prisma.service';

const CACHE_TTL_MS = 30_000;

/**
 * Loads the user + roles + permissions for each authenticated request.
 * A short cache keeps this to roughly one query per user every 30 seconds; call
 * `invalidate()` after changing a user's roles or a role's permissions.
 */
@Injectable()
export class AuthUserLoader {
  private readonly cache = new Map<string, { user: AuthUser | null; expires: number }>();

  constructor(private readonly prisma: PrismaService) {}

  async load(userId: string): Promise<AuthUser | null> {
    const hit = this.cache.get(userId);
    if (hit && hit.expires > Date.now()) return hit.user;

    // Raw client: the request context has no institute yet at this point.
    const row = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null, isActive: true },
      include: {
        roles: {
          where: { role: { deletedAt: null } },
          include: { role: { include: { permissions: true } } },
        },
      },
    });

    const user: AuthUser | null = row
      ? {
          id: row.id,
          instituteId: row.instituteId,
          username: row.username,
          fullName: row.fullName,
          userType: row.userType,
          roles: row.roles.map((r) => r.role.name),
          permissions: [
            ...new Set(row.roles.flatMap((r) => r.role.permissions.map((p) => p.permission))),
          ].sort(),
          isSuperAdmin: row.roles.some((r) => r.role.isSystem && r.role.name === SystemRole.SuperAdmin),
          mustChangePassword: row.mustChangePassword,
        }
      : null;

    this.cache.set(userId, { user, expires: Date.now() + CACHE_TTL_MS });
    return user;
  }

  invalidate(userId?: string): void {
    if (userId) this.cache.delete(userId);
    else this.cache.clear();
  }
}
