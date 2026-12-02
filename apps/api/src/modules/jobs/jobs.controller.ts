import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { StorageService } from '../../common/storage/storage.service';
import { JobsService, presentJob } from './jobs.service';

/** "My downloads": the current user's background jobs and their files. */
@ApiTags('Jobs')
@ApiBearerAuth()
@Controller('jobs')
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    private readonly storage: StorageService,
  ) {}

  @Get()
  mine() {
    return this.jobs.mine();
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return presentJob(await this.jobs.own(id));
  }

  @Get(':id/download')
  async download(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const job = await this.jobs.own(id);
    if (!job.fileKey) throw new NotFoundException('This job has no file');
    const name = (job.fileName ?? 'download').replace(/[^\w.\- ]/g, '_');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    return new StreamableFile(this.storage.open(job.fileKey));
  }
}
