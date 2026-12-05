import { Module } from '@nestjs/common';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { AdmissionPostingService } from './admission-posting.service';
import { FeesController } from './fees.controller';
import { FeesService } from './fees.service';
import { PrintService } from './print.service';
import { ReportsService } from './reports.service';

/** Accounts (ledgers, vouchers, books) and student fees (dues, waivers, money receipts). */
@Module({
  controllers: [AccountsController, FeesController],
  providers: [AccountsService, FeesService, ReportsService, PrintService, AdmissionPostingService],
  exports: [AccountsService, FeesService, ReportsService],
})
export class AccountsModule {}
