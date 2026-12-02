import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import type { ApiErrorBody } from '@school/shared';

/** Turns every error into a consistent `{ statusCode, message, errors? }` body. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const body = this.toBody(exception);
    if (body.statusCode >= 500) this.logger.error(exception);
    res.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): ApiErrorBody {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'string') return { statusCode: status, message: response };
      const r = response as { message?: string | string[]; errors?: Record<string, string[]> };
      const message = Array.isArray(r.message) ? r.message.join(', ') : (r.message ?? exception.message);
      return { statusCode: status, message, ...(r.errors ? { errors: r.errors } : {}) };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        const target = (exception.meta?.target as string[] | undefined)
          ?.filter((f) => f !== 'instituteId' && f !== 'institute_id')
          .join(', ');
        return {
          statusCode: HttpStatus.CONFLICT,
          message: target ? `A record with this ${target} already exists` : 'Duplicate record',
        };
      }
      if (exception.code === 'P2025') {
        return { statusCode: HttpStatus.NOT_FOUND, message: 'Record not found' };
      }
      if (exception.code === 'P2003') {
        return { statusCode: HttpStatus.CONFLICT, message: 'Record is referenced by other data' };
      }
    }

    return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Internal server error' };
  }
}
