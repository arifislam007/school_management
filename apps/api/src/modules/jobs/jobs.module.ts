import { Global, Module } from '@nestjs/common';
import { JobRegistry } from './job-registry';
import { JobRunnerService } from './job-runner.service';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';

@Global()
@Module({
  controllers: [JobsController],
  providers: [JobRegistry, JobsService, JobRunnerService],
  exports: [JobRegistry, JobsService],
})
export class JobsModule {}
