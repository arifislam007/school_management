import { Module } from '@nestjs/common';
import { NoticeController, PublicNoticeController } from './notice.controller';
import { NoticeService } from './notice.service';

@Module({
  controllers: [NoticeController, PublicNoticeController],
  providers: [NoticeService],
  exports: [NoticeService],
})
export class NoticeModule {}
