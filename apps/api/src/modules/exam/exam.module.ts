import { Module } from '@nestjs/common';
import { ExamSettingsService } from './exam-settings.service';
import { ExamController, SpecialExamController } from './exam.controller';
import { MarksService } from './marks.service';
import { ResultService } from './result.service';
import { SpecialExamService } from './special-exam.service';

@Module({
  controllers: [ExamController, SpecialExamController],
  providers: [ExamSettingsService, MarksService, ResultService, SpecialExamService],
  exports: [ResultService, ExamSettingsService],
})
export class ExamModule {}
