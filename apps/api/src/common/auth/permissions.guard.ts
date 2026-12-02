import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthUser } from '@school/shared';
import { PERMISSIONS_KEY } from './decorators';

export function hasPermissions(user: AuthUser | undefined, required: string[]): boolean {
  if (required.length === 0) return true;
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  const granted = new Set(user.permissions);
  return required.every((p) => granted.has(p));
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required =
      this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    const user = context.switchToHttp().getRequest().user as AuthUser | undefined;
    if (!hasPermissions(user, required)) {
      throw new ForbiddenException('You do not have permission to perform this action');
    }
    return true;
  }
}
