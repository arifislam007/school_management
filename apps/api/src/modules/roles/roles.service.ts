import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ALL_PERMISSIONS, MENUS, SystemRole, type RoleInput } from '@school/shared';
import { AuditService } from '../../common/audit/audit.service';
import { AuthUserLoader } from '../../common/auth/auth-user.loader';
import { RequestContext } from '../../common/context/request-context';
import { PrismaService } from '../../common/prisma/prisma.service';

const VALID_PERMISSIONS = new Set(ALL_PERMISSIONS);

export function normalizePermissions(perms: string[] | undefined): string[] {
  const list = [...new Set(perms ?? [])];
  const invalid = list.filter((p) => !VALID_PERMISSIONS.has(p));
  if (invalid.length) throw new BadRequestException(`Unknown permissions: ${invalid.join(', ')}`);
  return list.sort();
}

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly loader: AuthUserLoader,
  ) {}

  catalog() {
    return MENUS;
  }

  async list() {
    const roles = await this.prisma.db.role.findMany({
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: {
        permissions: { select: { permission: true } },
        _count: { select: { users: { where: { user: { deletedAt: null } } } } },
      },
    });
    return roles.map(({ permissions, _count, ...r }) => ({
      ...r,
      permissions: permissions.map((p) => p.permission).sort(),
      userCount: _count.users,
    }));
  }

  async get(id: string) {
    const role = await this.prisma.db.role.findFirst({
      where: { id },
      include: { permissions: { select: { permission: true } } },
    });
    if (!role) throw new NotFoundException('Role not found');
    const { permissions, ...rest } = role;
    return { ...rest, permissions: permissions.map((p) => p.permission).sort() };
  }

  async create(input: RoleInput) {
    const instituteId = RequestContext.requireInstituteId();
    const permissions = normalizePermissions(input.permissions);
    await this.assertNameFree(input.name);
    const role = await this.prisma.db.role.create({
      data: {
        instituteId,
        name: input.name,
        description: input.description,
        permissions: { create: permissions.map((permission) => ({ permission, instituteId })) },
      },
    });
    const dto = await this.get(role.id);
    await this.audit.log({ module: 'roles', entity: 'Role', entityId: role.id, action: 'CREATE', after: dto });
    return dto;
  }

  async update(id: string, input: Partial<RoleInput>) {
    const before = await this.get(id);
    const instituteId = RequestContext.requireInstituteId();

    if (before.isSystem && input.name && input.name !== before.name) {
      throw new ForbiddenException('System roles cannot be renamed');
    }
    if (before.isSystem && before.name === SystemRole.SuperAdmin && input.permissions) {
      throw new ForbiddenException('SuperAdmin always has every permission');
    }
    if (input.name && input.name !== before.name) await this.assertNameFree(input.name);
    const permissions = input.permissions ? normalizePermissions(input.permissions) : undefined;

    await this.prisma.db.$transaction(async (tx) => {
      await tx.role.update({
        where: { id },
        data: { name: input.name, description: input.description },
      });
      if (permissions) {
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        await tx.rolePermission.createMany({
          data: permissions.map((permission) => ({ roleId: id, permission, instituteId })),
        });
      }
    });

    this.loader.invalidate();
    const after = await this.get(id);
    await this.audit.log({ module: 'roles', entity: 'Role', entityId: id, action: 'UPDATE', before, after });
    return after;
  }

  async remove(id: string) {
    const before = await this.get(id);
    if (before.isSystem) throw new ForbiddenException('System roles cannot be deleted');
    const users = await this.prisma.db.userRole.count({ where: { roleId: id, user: { deletedAt: null } } });
    if (users > 0) {
      throw new ConflictException(`This role is assigned to ${users} user(s). Reassign them first.`);
    }
    await this.prisma.db.role.update({
      where: { id },
      data: { deletedAt: new Date(), name: `${before.name}__deleted__${Date.now()}` },
    });
    this.loader.invalidate();
    await this.audit.log({ module: 'roles', entity: 'Role', entityId: id, action: 'DELETE', before });
  }

  private async assertNameFree(name: string) {
    const exists = await this.prisma.db.role.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
    });
    if (exists) throw new ConflictException('A role with this name already exists');
  }
}
