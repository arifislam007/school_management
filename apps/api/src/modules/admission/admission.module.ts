import { Module } from '@nestjs/common';
import { AcademicModule } from '../academic/academic.module';
import { AdmissionExportJob } from './admission-export.job';
import { AdmissionController, PublicAdmissionController } from './admission.controller';
import { AdmissionService } from './admission.service';

@Module({
  imports: [AcademicModule],
  controllers: [AdmissionController, PublicAdmissionController],
  providers: [AdmissionService, AdmissionExportJob],
})
export class AdmissionModule {}
