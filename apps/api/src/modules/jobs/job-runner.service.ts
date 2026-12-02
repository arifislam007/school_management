import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { Job } from '@prisma/client';
import { RequestContext } from '../../common/context/request-context';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { JobRegistry } from './job-registry';

const POLL_MS = 1500;
const CONCURRENCY = 2;
const STUCK_AFTER_MINUTES = 30;

/** Retry delay: 30s, 2m, 8m, ... */
export const retryDelayMs = (attempt: number) => 30_000 * 4 ** Math.max(0, attempt - 1);

/**
 * Polls the `jobs` table and runs handlers. Each job runs inside a request context for its
 * institute and creator, so tenant scoping and audit logging work exactly as in a request.
 */
@Injectable()
export class JobRunnerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(JobRunnerService.name);
  private timer?: NodeJS.Timeout;
  private running = 0;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: JobRegistry,
    private readonly storage: StorageService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.JOBS_ENABLED === 'false') return;
    // Jobs left RUNNING by a crash are retried (or failed if out of attempts).
    const cutoff = new Date(Date.now() - STUCK_AFTER_MINUTES * 60_000);
    await this.prisma.job.updateMany({
      where: { status: 'RUNNING', startedAt: { lt: cutoff } },
      data: { status: 'QUEUED', runAt: new Date() },
    });
    this.timer = setInterval(() => void this.tick(), POLL_MS);
    this.logger.log(`Job runner started (${this.registry.types().length} job types)`);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    while (!this.stopping && this.running < CONCURRENCY) {
      const job = await this.claim();
      if (!job) return;
      this.running++;
      void this.execute(job).finally(() => this.running--);
    }
  }

  /** Atomically takes the next due job. */
  private async claim(): Promise<Job | null> {
    const rows = await this.prisma.$queryRaw<Job[]>`
      UPDATE jobs SET status = 'RUNNING', started_at = now(), attempts = attempts + 1, updated_at = now()
      WHERE id = (
        SELECT id FROM jobs WHERE status = 'QUEUED' AND run_at <= now()
        ORDER BY run_at, created_at FOR UPDATE SKIP LOCKED LIMIT 1
      )
      RETURNING id`;
    if (!rows.length) return null;
    return this.prisma.job.findUnique({ where: { id: rows[0].id } });
  }

  private async execute(job: Job): Promise<void> {
    const handler = this.registry.get(job.type);
    if (!handler) {
      await this.finish(job.id, { status: 'FAILED', error: `No handler for job type ${job.type}` });
      return;
    }

    let lastWrite = 0;
    const ctx = {
      progress: async (percent: number) => {
        const now = Date.now();
        if (now - lastWrite < 1000 && percent < 100) return;
        lastWrite = now;
        await this.prisma.job.update({ where: { id: job.id }, data: { progress: Math.min(100, Math.max(0, Math.round(percent))) } });
      },
    };

    try {
      const output = await RequestContext.run({ instituteId: job.instituteId, userId: job.createdBy ?? undefined, userName: 'Background job' }, () =>
        handler(job, ctx),
      );
      let fileKey: string | undefined;
      if (output?.file) {
        fileKey = await this.storage.save(`exports/${job.instituteId}`, output.file.buffer, output.file.extension);
      }
      await this.finish(job.id, {
        status: 'SUCCEEDED',
        progress: 100,
        result: output?.result as never,
        fileKey,
        fileName: output?.file?.name,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const retry = job.attempts < job.maxAttempts;
      this.logger.warn({ jobId: job.id, type: job.type, attempt: job.attempts, retry, err: message }, 'Job failed');
      await this.prisma.job.update({
        where: { id: job.id },
        data: retry
          ? { status: 'QUEUED', error: message, runAt: new Date(Date.now() + retryDelayMs(job.attempts)) }
          : { status: 'FAILED', error: message, finishedAt: new Date() },
      });
    }
  }

  private async finish(id: string, data: Record<string, unknown>): Promise<void> {
    await this.prisma.job.update({ where: { id }, data: { ...data, finishedAt: new Date() } });
  }
}
