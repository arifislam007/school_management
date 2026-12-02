import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type Job } from '@prisma/client';
import { RequestContext } from '../../common/context/request-context';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface EnqueueOptions {
  title?: string;
  maxAttempts?: number;
  runAt?: Date;
}

/** Public shape of a job (no internal payload). */
export function presentJob(job: Job) {
  return {
    id: job.id,
    type: job.type,
    title: job.title,
    status: job.status,
    progress: job.progress,
    error: job.error,
    result: job.result,
    hasFile: Boolean(job.fileKey),
    fileName: job.fileName,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
  };
}

@Injectable()
export class JobsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Queues a job for the current institute and user. */
  async enqueue(type: string, payload: Record<string, unknown>, opts: EnqueueOptions = {}) {
    const ctx = RequestContext.get();
    const job = await this.prisma.db.job.create({
      data: {
        instituteId: RequestContext.requireInstituteId(),
        type,
        title: opts.title,
        payload: payload as Prisma.InputJsonValue,
        maxAttempts: opts.maxAttempts ?? 1,
        runAt: opts.runAt ?? new Date(),
        createdBy: ctx?.userId,
      },
    });
    return presentJob(job);
  }

  /** The current user's recent jobs. */
  async mine(limit = 30) {
    const jobs = await this.prisma.db.job.findMany({
      where: { createdBy: RequestContext.get()?.userId ?? '00000000-0000-0000-0000-000000000000' },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return jobs.map(presentJob);
  }

  /** A job belonging to the current user. Others' jobs are reported as not found. */
  async own(id: string): Promise<Job> {
    const job = await this.prisma.db.job.findFirst({ where: { id, createdBy: RequestContext.get()?.userId } });
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }
}
