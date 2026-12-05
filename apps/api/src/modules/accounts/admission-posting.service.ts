import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Prisma } from '@prisma/client';
import { EVENTS, type AdmissionPaidEvent } from '@school/shared';
import { RequestContext } from '../../common/context/request-context';
import { dhakaDateString } from '../../common/dates';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AccountsService } from './accounts.service';

/**
 * Online admission form fees reach the books on their own: each paid payment becomes a receipt
 * voucher (Dr gateway or cash, Cr Admission Form Fee). Posting is idempotent per payment.
 */
@Injectable()
export class AdmissionPostingService {
  private readonly logger = new Logger(AdmissionPostingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  @OnEvent(EVENTS.admissionPaid, { async: true, promisify: true })
  async onAdmissionPaid(event: AdmissionPaidEvent): Promise<void> {
    try {
      await RequestContext.run({ instituteId: event.instituteId, userName: 'Online admission' }, () => this.postPayments(event.applicationId));
    } catch (err) {
      this.logger.error({ err, applicationId: event.applicationId }, 'Posting the admission payment to accounts failed');
    }
  }

  /** Posts paid admission payments that have no voucher yet (one application, or all). Returns how many were posted. */
  async postPayments(applicationId?: string): Promise<number> {
    const instituteId = RequestContext.requireInstituteId();
    await this.accounts.ensureDefaults(instituteId);
    const payments = await this.prisma.db.payment.findMany({ where: { status: 'PAID', ...(applicationId ? { applicationId } : {}) }, orderBy: { createdAt: 'asc' }, take: 5000 });
    if (!payments.length) return 0;
    const posted = new Set(
      (await this.prisma.db.voucher.findMany({ where: { source: 'ADMISSION', sourceId: { in: payments.map((p) => p.id) } }, select: { sourceId: true } })).map((v) => v.sourceId),
    );
    const todo = payments.filter((p) => !posted.has(p.id) && Number(p.amount) > 0);
    if (!todo.length) return 0;
    const [income, cash, gateway] = await Promise.all([
      this.accounts.systemLedger('ADMISSION_FORM', instituteId),
      this.accounts.systemLedger('CASH', instituteId),
      this.accounts.systemLedger('GATEWAY', instituteId),
    ]);
    const apps = await this.prisma.db.admissionApplication.findMany({ where: { id: { in: todo.map((p) => p.applicationId) } }, select: { id: true, applicationNo: true, name: true } });
    const appById = new Map(apps.map((a) => [a.id, a]));
    let count = 0;
    for (const p of todo) {
      const app = appById.get(p.applicationId);
      try {
        await this.prisma.db.$transaction((tx) =>
          this.accounts.post(tx, instituteId, {
            type: 'RECEIPT',
            date: dhakaDateString(p.verifiedAt ?? p.createdAt),
            narration: `Admission form fee ${app?.applicationNo ?? ''} (${p.provider}${p.providerRef ? ` ${p.providerRef}` : ''})`.trim(),
            party: app?.name ?? null,
            source: 'ADMISSION',
            sourceId: p.id,
            lines: [
              { ledgerId: p.provider === 'CASH' ? cash.id : gateway.id, debit: Number(p.amount) },
              { ledgerId: income.id, credit: Number(p.amount) },
            ],
          }),
        );
        count++;
      } catch (err) {
        // Another request posted it at the same moment: the unique source key keeps it single.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      }
    }
    return count;
  }
}
