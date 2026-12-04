import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  SystemRole,
  type AuthUser,
  type CreateUserInput,
  type Paginated,
  type PaginationQuery,
  type UpdateUserInput,
} from '@school/shared';
import bcrypt from 'bcryptjs';
import { AuditService } from '../../common/audit/audit.service';
import { AuthUserLoader } from '../../common/auth/auth-user.loader';
import { RequestContext } from '../../common/context/request-context';
import { paginated, toSkipTake } from '../../common/pagination';
import { PrismaService } from '../../common/prisma/prisma.service';
import { signatureExtension } from '../../common/storage/signature-image';
import { StorageService } from '../../common/storage/storage.service';
import { AuthService, BCRYPT_ROUNDS } from '../auth/auth.service';

export interface UserListQuery extends PaginationQuery {
  userType?: 'ADMIN' | 'TEACHER' | 'STAFF';
  isActive?: boolean;
  roleId?: string;
}

const userSelect = {
  id: true,
  username: true,
  fullName: true,
  email: true,
  mobile: true,
  designation: true,
  userType: true,
  isActive: true,
  mustChangePassword: true,
  lastLoginAt: true,
  signatureKey: true,
  createdAt: true,
  updatedAt: true,
  roles: { select: { role: { select: { id: true, name: true, isSystem: true } } } },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;

function present(row: UserRow) {
  const { roles, signatureKey, ...rest } = row;
  return { ...rest, hasSignature: Boolean(signatureKey), roles: roles.map((r) => r.role) };
}
export type UserDto = ReturnType<typeof present>;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly loader: AuthUserLoader,
    private readonly auth: AuthService,
    private readonly storage: StorageService,
  ) {}

  async list(q: UserListQuery): Promise<Paginated<UserDto>> {
    const where: Prisma.UserWhereInput = {
      ...(q.userType ? { userType: q.userType } : {}),
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(q.roleId ? { roles: { some: { roleId: q.roleId } } } : {}),
      ...(q.search
        ? {
            OR: [
              { username: { contains: q.search, mode: 'insensitive' } },
              { fullName: { contains: q.search, mode: 'insensitive' } },
              { mobile: { contains: q.search } },
              { email: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.db.user.findMany({
        where,
        select: userSelect,
        orderBy: { createdAt: 'desc' },
        ...toSkipTake(q),
      }),
      this.prisma.db.user.count({ where }),
    ]);
    return paginated(rows.map(present), total, q);
  }

  async get(id: string): Promise<UserDto> {
    const row = await this.prisma.db.user.findFirst({ where: { id }, select: userSelect });
    if (!row) throw new NotFoundException('User not found');
    return present(row);
  }

  async create(input: CreateUserInput): Promise<UserDto> {
    const instituteId = RequestContext.requireInstituteId();
    await this.assertRolesExist(input.roleIds);
    const taken = await this.prisma.user.findUnique({ where: { username: input.username } });
    if (taken) throw new ConflictException('This username is already taken');

    const created = await this.prisma.db.user.create({
      data: {
        instituteId,
        username: input.username,
        fullName: input.fullName,
        email: input.email,
        mobile: input.mobile,
        designation: input.designation,
        userType: input.userType,
        isActive: input.isActive ?? true,
        mustChangePassword: true,
        passwordHash: await bcrypt.hash(input.password, BCRYPT_ROUNDS),
        roles: { create: input.roleIds.map((roleId) => ({ roleId, instituteId })) },
      },
      select: userSelect,
    });
    const dto = present(created);
    await this.audit.log({ module: 'users', entity: 'User', entityId: dto.id, action: 'CREATE', after: dto });
    return dto;
  }

  async update(id: string, input: UpdateUserInput, actor: AuthUser): Promise<UserDto> {
    const before = await this.get(id);
    const instituteId = RequestContext.requireInstituteId();

    if (id === actor.id && input.isActive === false) {
      throw new BadRequestException('You cannot disable your own account');
    }
    if (input.roleIds) {
      await this.assertRolesExist(input.roleIds);
      await this.assertKeepsASuperAdmin(id, input.roleIds);
    }
    if (input.isActive === false) await this.assertKeepsASuperAdmin(id, []);

    const updated: UserRow = await this.prisma.db.$transaction(async (tx): Promise<UserRow> => {
      if (input.roleIds) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({
          data: input.roleIds.map((roleId) => ({ userId: id, roleId, instituteId })),
        });
      }
      return tx.user.update({
        where: { id },
        data: {
          fullName: input.fullName,
          email: input.email,
          mobile: input.mobile,
          designation: input.designation,
          userType: input.userType,
          isActive: input.isActive,
        },
        select: userSelect,
      }) as Promise<UserRow>;
    });

    if (input.isActive === false) {
      await this.prisma.db.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    this.loader.invalidate(id);
    const dto = present(updated);
    await this.audit.log({ module: 'users', entity: 'User', entityId: id, action: 'UPDATE', before, after: dto });
    return dto;
  }

  async remove(id: string, actor: AuthUser): Promise<void> {
    if (id === actor.id) throw new BadRequestException('You cannot delete your own account');
    const before = await this.get(id);
    await this.assertKeepsASuperAdmin(id, []);

    await this.prisma.db.$transaction([
      // Free the username so it can be reused, while keeping the row for history.
      this.prisma.db.user.update({
        where: { id },
        data: { deletedAt: new Date(), isActive: false, username: `${before.username}__deleted__${Date.now()}` },
      }),
      this.prisma.db.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    this.loader.invalidate(id);
    await this.audit.log({ module: 'users', entity: 'User', entityId: id, action: 'DELETE', before });
  }

  async adminResetPassword(id: string, newPassword: string): Promise<void> {
    await this.get(id);
    await this.auth.setPassword(id, newPassword, true);
    await this.audit.log({
      module: 'users',
      entity: 'User',
      entityId: id,
      action: 'UPDATE',
      after: { passwordReset: true },
    });
  }

  private async assertRolesExist(roleIds: string[]): Promise<void> {
    const count = await this.prisma.db.role.count({ where: { id: { in: roleIds } } });
    if (count !== new Set(roleIds).size) throw new BadRequestException('One or more roles do not exist');
  }

  /** Prevents removing the last active SuperAdmin, which would lock everyone out of admin tasks. */
  private async assertKeepsASuperAdmin(userId: string, nextRoleIds: string[]): Promise<void> {
    const superRole = await this.prisma.db.role.findFirst({
      where: { name: SystemRole.SuperAdmin, isSystem: true },
    });
    if (!superRole || nextRoleIds.includes(superRole.id)) return;

    const isSuper = await this.prisma.db.userRole.count({ where: { userId, roleId: superRole.id } });
    if (!isSuper) return;

    const others = await this.prisma.db.user.count({
      where: { id: { not: userId }, isActive: true, roles: { some: { roleId: superRole.id } } },
    });
    if (others === 0) {
      throw new ForbiddenException('At least one active SuperAdmin must remain');
    }
  }
  // ---------------------------------------------------------------- signature

  /** A user's signature, printed where they sign (for example as class teacher). */
  async setSignature(id: string, file: Express.Multer.File | undefined) {
    const ext = signatureExtension(file);
    const user = await this.prisma.db.user.findFirst({ where: { id }, select: { id: true, signatureKey: true } });
    if (!user) throw new NotFoundException('User not found');
    const key = await this.storage.save(`signatures/${RequestContext.requireInstituteId()}`, file!.buffer, ext);
    await this.prisma.db.user.update({ where: { id }, data: { signatureKey: key } });
    await this.storage.remove(user.signatureKey);
    await this.audit.log({ module: 'users', entity: 'User', entityId: id, action: 'UPDATE', before: { signatureKey: user.signatureKey }, after: { signatureKey: key } });
    return { hasSignature: true };
  }

  async removeSignature(id: string) {
    const user = await this.prisma.db.user.findFirst({ where: { id }, select: { id: true, signatureKey: true } });
    if (!user) throw new NotFoundException('User not found');
    if (!user.signatureKey) return;
    await this.prisma.db.user.update({ where: { id }, data: { signatureKey: null } });
    await this.storage.remove(user.signatureKey);
    await this.audit.log({ module: 'users', entity: 'User', entityId: id, action: 'UPDATE', before: { signatureKey: user.signatureKey }, after: { signatureKey: null } });
  }

  async signatureKey(id: string): Promise<string> {
    const user = await this.prisma.db.user.findFirst({ where: { id }, select: { signatureKey: true } });
    if (!user?.signatureKey) throw new NotFoundException('No signature uploaded');
    return user.signatureKey;
  }
}
