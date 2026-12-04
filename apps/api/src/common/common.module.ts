import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import type { Env } from '../config/env';
import { AuditService } from './audit/audit.service';
import { AuthUserLoader } from './auth/auth-user.loader';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { PermissionsGuard } from './auth/permissions.guard';
import { PdfService } from './pdf/pdf.service';
import { StorageService } from './storage/storage.service';

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        secret: config.get('JWT_ACCESS_SECRET', { infer: true }),
        signOptions: {
          // e.g. "15m"; cast because @nestjs/jwt types expect a branded string
          expiresIn: config.get('JWT_ACCESS_TTL', { infer: true }) as unknown as number,
        },
      }),
    }),
  ],
  providers: [AuditService, AuthUserLoader, StorageService, PdfService, JwtAuthGuard, PermissionsGuard],
  exports: [AuditService, AuthUserLoader, StorageService, PdfService, JwtAuthGuard, PermissionsGuard],
})
export class CommonModule {}
