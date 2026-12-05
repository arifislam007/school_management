import { Module } from '@nestjs/common';
import { SetupController } from './setup/setup.controller';
import { SetupService } from './setup/setup.service';
import { FeeExemptReportService } from './students/fee-exempt-report.service';
import { IdCardService } from './students/id-card.service';
import { PromotionService } from './students/promotion.service';
import { StudentExportJob } from './students/student-export.job';
import { StudentImportService } from './students/student-import.service';
import { StudentsController } from './students/students.controller';
import { StudentsService } from './students/students.service';

@Module({
  controllers: [SetupController, StudentsController],
  providers: [SetupService, StudentsService, StudentImportService, PromotionService, StudentExportJob, IdCardService, FeeExemptReportService],
  exports: [StudentsService, SetupService, FeeExemptReportService],
})
export class AcademicModule {}
