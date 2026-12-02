import { Module } from '@nestjs/common';
import { SmsEventsListener } from './sms-events.listener';
import { SmsSettingsService } from './sms-settings.service';
import { SmsController } from './sms.controller';
import { SmsService } from './sms.service';

@Module({
  controllers: [SmsController],
  providers: [SmsService, SmsSettingsService, SmsEventsListener],
  exports: [SmsService, SmsSettingsService],
})
export class SmsModule {}
