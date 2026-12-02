import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate limits by client IP, and for login/forgot-password also by the username tried.
 * Per-account limits slow down password guessing without letting one person lock out
 * everyone who shares the school's internet connection.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const ip = (req.ip as string) ?? 'unknown';
    const url = String(req.originalUrl ?? req.url ?? '');
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    if (username && /\/auth\/(login|forgot-password)/.test(url)) return `${ip}|${username}`;
    return ip;
  }
}
