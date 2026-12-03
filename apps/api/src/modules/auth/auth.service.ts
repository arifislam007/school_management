import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Prisma, User } from '@prisma/client';
import type { AuthUser, LoginResponse } from '@school/shared';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { AuthUserLoader } from '../../common/auth/auth-user.loader';
import { PrismaService } from '../../common/prisma/prisma.service';
import type { Env } from '../../config/env';
import { durationToSeconds, generateOpaqueToken, hashToken } from './token.util';

export const BCRYPT_ROUNDS = 12;
const RESET_TOKEN_TTL_MINUTES = 30;
// Used when the username does not exist, so the response time does not reveal it.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

export interface ClientMeta {
  ip?: string;
  userAgent?: string;
}

export interface IssuedSession extends LoginResponse {
  refreshToken: string;
  refreshExpiresAt: Date;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlDays: number;
  private readonly webUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly loader: AuthUserLoader,
    config: ConfigService<Env, true>,
  ) {
    this.accessTtlSeconds = durationToSeconds(config.get('JWT_ACCESS_TTL', { infer: true }));
    this.refreshTtlDays = config.get('JWT_REFRESH_TTL_DAYS', { infer: true });
    this.webUrl = (config.get('WEB_URL', { infer: true }) ?? '').replace(/\/$/, '');
  }

  async login(username: string, password: string, meta: ClientMeta): Promise<IssuedSession> {
    const user = await this.prisma.user.findFirst({
      where: { username: { equals: username, mode: 'insensitive' }, deletedAt: null },
    });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) {
      await this.auditAuth('LOGIN_FAILED', user, meta, { username, reason: user ? 'wrong password' : 'unknown username' });
      throw new UnauthorizedException('Invalid username or password');
    }
    if (!user.isActive) {
      await this.auditAuth('LOGIN_FAILED', user, meta, { username: user.username, reason: 'account disabled' });
      throw new ForbiddenException('This account has been disabled');
    }

    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.auditAuth('LOGIN', user, meta, { username: user.username, userAgent: meta.userAgent?.slice(0, 200) });
    return this.issueSession(user, randomUUID(), meta);
  }

  /**
   * Login, failed login and logout go to the audit log. Never the password: only the username
   * typed and the reason. An unknown username is filed under the school (one school per install).
   */
  private async auditAuth(
    action: 'LOGIN' | 'LOGIN_FAILED' | 'LOGOUT',
    user: { id: string; instituteId: string; fullName?: string | null; username: string } | null,
    meta: ClientMeta,
    details: Record<string, unknown>,
  ): Promise<void> {
    try {
      const instituteId =
        user?.instituteId ??
        (await this.prisma.institute.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true } }))?.id;
      if (!instituteId) return;
      await this.prisma.auditLog.create({
        data: {
          instituteId,
          actorId: user?.id ?? null,
          actorName: user ? (user.fullName ?? user.username) : String(details.username ?? '').slice(0, 100),
          ip: meta.ip ?? null,
          module: 'auth',
          entity: 'User',
          entityId: user?.id ?? null,
          action,
          after: details as Prisma.InputJsonValue,
        },
      });
    } catch (err) {
      this.logger.error({ err }, 'Could not write the login audit entry');
    }
  }

  /**
   * Rotates a refresh token. Presenting a token that was already rotated means it was
   * copied by someone else, so the whole token family is revoked.
   */
  async refresh(rawToken: string | undefined, meta: ClientMeta): Promise<IssuedSession> {
    if (!rawToken) throw new UnauthorizedException('Missing refresh token');
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: { user: true },
    });
    if (!stored) throw new UnauthorizedException('Invalid refresh token');

    if (stored.revokedAt) {
      await this.revokeFamily(stored.familyId);
      this.logger.warn({ userId: stored.userId, familyId: stored.familyId }, 'Refresh token reuse detected');
      throw new UnauthorizedException('Session expired, please log in again');
    }
    if (stored.expiresAt < new Date()) throw new UnauthorizedException('Session expired, please log in again');
    if (!stored.user.isActive || stored.user.deletedAt) {
      await this.revokeFamily(stored.familyId);
      throw new UnauthorizedException('This account has been disabled');
    }

    const session = await this.issueSession(stored.user, stored.familyId, meta);
    const next = await this.prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashToken(session.refreshToken) },
      select: { id: true },
    });
    // Conditional update: if two refresh calls race, only one wins.
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date(), replacedBy: next.id },
    });
    if (count === 0) {
      await this.revokeFamily(stored.familyId);
      throw new UnauthorizedException('Session expired, please log in again');
    }
    return session;
  }

  async logout(rawToken: string | undefined, meta: ClientMeta = {}): Promise<void> {
    if (!rawToken) return;
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: { user: true },
    });
    if (!stored) return;
    await this.revokeFamily(stored.familyId);
    if (!stored.revokedAt) await this.auditAuth('LOGOUT', stored.user, meta, { username: stored.user.username });
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.prisma.user.findFirstOrThrow({ where: { id: userId, deletedAt: null } });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Validation failed',
        errors: { currentPassword: ['Current password is incorrect'] },
      });
    }
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      throw new BadRequestException({
        statusCode: 400,
        message: 'Validation failed',
        errors: { newPassword: ['New password must be different from the current one'] },
      });
    }
    await this.setPassword(userId, newPassword, false);
  }

  /**
   * Creates a password reset token. Until SMS is available (Phase 5) the reset link is
   * written to the server log for an administrator to pass on. Always succeeds silently
   * so callers cannot discover which usernames exist.
   */
  async requestPasswordReset(username: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { username: { equals: username, mode: 'insensitive' }, deletedAt: null, isActive: true },
    });
    if (!user) return;

    const { raw, hash } = generateOpaqueToken(32);
    await this.prisma.passwordResetToken.create({
      data: {
        instituteId: user.instituteId,
        userId: user.id,
        tokenHash: hash,
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60_000),
      },
    });
    const link = `${this.webUrl}/en/reset-password?token=${raw}`;
    this.logger.warn({ userId: user.id, username: user.username, link }, 'Password reset requested');
  }

  async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    const token = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(rawToken) },
    });
    if (!token || token.usedAt || token.expiresAt < new Date()) {
      throw new BadRequestException('This reset link is invalid or has expired');
    }
    const { count } = await this.prisma.passwordResetToken.updateMany({
      where: { id: token.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (count === 0) throw new BadRequestException('This reset link is invalid or has expired');
    await this.setPassword(token.userId, newPassword, false);
  }

  /** Sets a password and signs the user out everywhere. */
  async setPassword(userId: string, newPassword: string, mustChange: boolean): Promise<void> {
    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash, mustChangePassword: mustChange },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    this.loader.invalidate(userId);
  }

  async me(userId: string): Promise<AuthUser> {
    const user = await this.loader.load(userId);
    if (!user) throw new UnauthorizedException();
    return user;
  }

  private async issueSession(user: User, familyId: string, meta: ClientMeta): Promise<IssuedSession> {
    this.loader.invalidate(user.id);
    const authUser = await this.loader.load(user.id);
    if (!authUser) throw new UnauthorizedException('This account has been disabled');

    const accessToken = await this.jwt.signAsync({ sub: user.id, iid: user.instituteId });
    const { raw, hash } = generateOpaqueToken();
    const refreshExpiresAt = new Date(Date.now() + this.refreshTtlDays * 86_400_000);
    await this.prisma.refreshToken.create({
      data: {
        instituteId: user.instituteId,
        userId: user.id,
        tokenHash: hash,
        familyId,
        expiresAt: refreshExpiresAt,
        ip: meta.ip,
        userAgent: meta.userAgent?.slice(0, 255),
      },
    });

    return {
      accessToken,
      expiresIn: this.accessTtlSeconds,
      user: authUser,
      refreshToken: raw,
      refreshExpiresAt,
    };
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
