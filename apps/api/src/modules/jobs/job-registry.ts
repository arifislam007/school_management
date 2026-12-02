import { Injectable } from '@nestjs/common';
import type { Job } from '@prisma/client';

export interface JobOutput {
  /** Saved in the job's `result` column. */
  result?: Record<string, unknown>;
  /** A file the user can download from "My downloads". */
  file?: { buffer: Buffer; name: string; extension: string };
}

export interface JobContext {
  /** Report progress 0–100 (throttled writes). */
  progress(percent: number): Promise<void>;
}

export type JobHandler = (job: Job, ctx: JobContext) => Promise<JobOutput | void>;

/** Modules register their background job handlers here by type name. */
@Injectable()
export class JobRegistry {
  private readonly handlers = new Map<string, JobHandler>();

  register(type: string, handler: JobHandler): void {
    if (this.handlers.has(type)) throw new Error(`Job handler already registered: ${type}`);
    this.handlers.set(type, handler);
  }

  get(type: string): JobHandler | undefined {
    return this.handlers.get(type);
  }

  types(): string[] {
    return [...this.handlers.keys()];
  }
}
