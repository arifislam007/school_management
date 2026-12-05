import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { AppThrottlerGuard } from './common/auth/app-throttler.guard';
import { JwtAuthGuard } from './common/auth/jwt-auth.guard';
import { PermissionsGuard } from './common/auth/permissions.guard';
import { CommonModule } from './common/common.module';
import { RequestContextMiddleware } from './common/context/request-context.middleware';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { PrismaModule } from './common/prisma/prisma.module';
import { validateEnv, type Env } from './config/env';
import { AcademicModule } from './modules/academic/academic.module';
import { AccountsModule } from './modules/accounts/accounts.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { AdmissionModule } from './modules/admission/admission.module';
import { ExamModule } from './modules/exam/exam.module';
import { NoticeModule } from './modules/notice/notice.module';
import { RoutineModule } from './modules/routine/routine.module';
import { SmsModule } from './modules/sms/sms.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { MigrationModule } from './modules/migration/migration.module';
import { AuditLogsController } from './modules/audit-logs/audit-logs.controller';
import { AuthModule } from './modules/auth/auth.module';
import { DashboardController } from './modules/dashboard/dashboard.controller';
import { HealthController } from './modules/health/health.controller';
import { InstituteModule } from './modules/institute/institute.module';
import { RolesModule } from './modules/roles/roles.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // apps/api/.env first, then the monorepo root .env
      envFilePath: ['.env', '../../.env'],
      validate: validateEnv,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const isDev = config.get('NODE_ENV', { infer: true }) !== 'production';
        return {
          pinoHttp: {
            level: config.get('LOG_LEVEL', { infer: true }),
            genReqId: (req, res) => {
              const id = (req.headers['x-request-id'] as string) ?? randomUUID();
              res.setHeader('x-request-id', id);
              return id;
            },
            redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
            autoLogging: { ignore: (req) => req.url?.startsWith('/api/health') ?? false },
            transport: isDev ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
          },
        };
      },
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => [
        { name: 'default', ttl: 60_000, limit: config.get('RATE_LIMIT_PER_MINUTE', { infer: true }) },
      ],
    }),
    EventEmitterModule.forRoot(),
    PrismaModule,
    CommonModule,
    AuthModule,
    UsersModule,
    RolesModule,
    InstituteModule,
    JobsModule,
    AcademicModule,
    MigrationModule,
    AttendanceModule,
    RoutineModule,
    NoticeModule,
    SmsModule,
    ExamModule,
    AdmissionModule,
    AccountsModule,
  ],
  controllers: [HealthController, DashboardController, AuditLogsController],
  providers: [
    // Order matters: rate limit → authenticate → authorise.
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useExisting: PermissionsGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('{*splat}');
  }
}
