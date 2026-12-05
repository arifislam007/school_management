import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { LedgerType, Prisma, VoucherType } from '@prisma/client';
import type { ledgerSchema, PaymentMethod, voucherListSchema, voucherSchema } from '@school/shared';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { dateKey, dateOnly } from '../../common/dates';
import { paginated } from '../../common/pagination';
import { PrismaService, type ScopedPrisma } from '../../common/prisma/prisma.service';
import { fromPaisa, taka, toPaisa } from './money';

/** The client inside `prisma.db.$transaction(async (tx) => ...)`: still scoped to the institute. */
export type Tx = Omit<ScopedPrisma, '$extends' | '$transaction' | '$connect' | '$disconnect' | '$on'>;

interface DefaultLedger {
  code: string;
  name: string;
  nameBn: string;
  type: LedgerType;
  isCashBank?: boolean;
  systemKey: string;
}

/** The chart of accounts every school starts with. Codes: 1 assets, 3 equity, 4 income, 5 expenses. */
const DEFAULT_LEDGERS: DefaultLedger[] = [
  { code: '1001', name: 'Cash in Hand', nameBn: 'হাতে নগদ', type: 'ASSET', isCashBank: true, systemKey: 'CASH' },
  { code: '1002', name: 'Bank Account', nameBn: 'ব্যাংক হিসাব', type: 'ASSET', isCashBank: true, systemKey: 'BANK' },
  { code: '1003', name: 'Mobile Banking (bKash/Nagad)', nameBn: 'মোবাইল ব্যাংকিং (বিকাশ/নগদ)', type: 'ASSET', isCashBank: true, systemKey: 'MOBILE' },
  { code: '1004', name: 'Online Payment Gateway', nameBn: 'অনলাইন পেমেন্ট গেটওয়ে', type: 'ASSET', isCashBank: true, systemKey: 'GATEWAY' },
  { code: '3001', name: 'Capital Fund', nameBn: 'মূলধন তহবিল', type: 'EQUITY', systemKey: 'FUND' },
  { code: '4001', name: 'Admission Fee', nameBn: 'ভর্তি ফি', type: 'INCOME', systemKey: 'FEE_ADMISSION' },
  { code: '4002', name: 'Tuition Fee', nameBn: 'মাসিক বেতন', type: 'INCOME', systemKey: 'FEE_MONTHLY' },
  { code: '4003', name: 'Exam Fee', nameBn: 'পরীক্ষার ফি', type: 'INCOME', systemKey: 'FEE_EXAM' },
  { code: '4004', name: 'Session and Other Fees', nameBn: 'সেশন ও অন্যান্য ফি', type: 'INCOME', systemKey: 'FEE_OTHER' },
  { code: '4010', name: 'Admission Form Fee (online)', nameBn: 'ভর্তি ফরম ফি (অনলাইন)', type: 'INCOME', systemKey: 'ADMISSION_FORM' },
  { code: '4090', name: 'Other Income', nameBn: 'অন্যান্য আয়', type: 'INCOME', systemKey: 'OTHER_INCOME' },
  { code: '5001', name: 'Salary and Allowances', nameBn: 'বেতন ও ভাতা', type: 'EXPENSE', systemKey: 'EXP_SALARY' },
  { code: '5002', name: 'Electricity and Utilities', nameBn: 'বিদ্যুৎ ও অন্যান্য বিল', type: 'EXPENSE', systemKey: 'EXP_UTILITY' },
  { code: '5003', name: 'Stationery and Printing', nameBn: 'স্টেশনারি ও মুদ্রণ', type: 'EXPENSE', systemKey: 'EXP_STATIONERY' },
  { code: '5004', name: 'Repair and Maintenance', nameBn: 'মেরামত ও রক্ষণাবেক্ষণ', type: 'EXPENSE', systemKey: 'EXP_REPAIR' },
  { code: '5005', name: 'Exam Expenses', nameBn: 'পরীক্ষা সংক্রান্ত খরচ', type: 'EXPENSE', systemKey: 'EXP_EXAM' },
  { code: '5099', name: 'Miscellaneous Expenses', nameBn: 'বিবিধ খরচ', type: 'EXPENSE', systemKey: 'EXP_MISC' },
];

const DEFAULT_FEE_HEADS = [
  { name: 'Admission Fee', nameBn: 'ভর্তি ফি', kind: 'ADMISSION', ledgerKey: 'FEE_ADMISSION', serial: 1 },
  { name: 'Tuition Fee', nameBn: 'মাসিক বেতন', kind: 'MONTHLY', ledgerKey: 'FEE_MONTHLY', serial: 2 },
  { name: 'Exam Fee', nameBn: 'পরীক্ষার ফি', kind: 'EXAM', ledgerKey: 'FEE_EXAM', serial: 3 },
  { name: 'Session Fee', nameBn: 'সেশন ফি', kind: 'OTHER', ledgerKey: 'FEE_OTHER', serial: 4 },
] as const;

/** Where money paid by each method is kept, by the default ledger's system key. */
export const METHOD_LEDGER: Record<PaymentMethod, string> = {
  CASH: 'CASH',
  BANK: 'BANK',
  CARD: 'BANK',
  BKASH: 'MOBILE',
  NAGAD: 'MOBILE',
  ROCKET: 'MOBILE',
};

const VOUCHER_PREFIX: Record<VoucherType, string> = { RECEIPT: 'RV', PAYMENT: 'PV', CONTRA: 'CV', JOURNAL: 'JV' };

export interface PostLine {
  ledgerId: string;
  debit?: number;
  credit?: number;
  note?: string | null;
}

export interface PostVoucher {
  type: VoucherType;
  date: string;
  narration?: string | null;
  party?: string | null;
  source?: string;
  sourceId?: string | null;
  lines: PostLine[];
}

/** Next number from a per-institute counter, e.g. RV-26-00012. Runs inside the caller's transaction. */
export async function nextNumber(tx: Tx, instituteId: string, prefix: string, date: string, digits = 5): Promise<string> {
  const yy = date.slice(2, 4);
  const key = `${prefix}${yy}`;
  const seq = await tx.idSequence.upsert({
    where: { instituteId_prefix: { instituteId, prefix: key } },
    create: { instituteId, prefix: key, lastValue: 1 },
    update: { lastValue: { increment: 1 } },
  });
  return `${prefix}-${yy}-${String(seq.lastValue).padStart(digits, '0')}`;
}

@Injectable()
export class AccountsService {
  private readonly ready = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.db;
  }

  // ---------------------------------------------------------------- defaults

  /**
   * Creates the starting chart of accounts and fee heads the first time a school uses the
   * module. Safe to call on every request: it is remembered per institute after the first run.
   */
  async ensureDefaults(instituteId = RequestContext.requireInstituteId()): Promise<void> {
    if (this.ready.has(instituteId)) return;
    const existing = await this.prisma.ledger.findMany({ where: { instituteId, systemKey: { not: null } }, select: { systemKey: true, code: true } });
    const haveKeys = new Set(existing.map((l) => l.systemKey));
    const missing = DEFAULT_LEDGERS.filter((l) => !haveKeys.has(l.systemKey));
    if (missing.length) {
      const usedCodes = new Set((await this.prisma.ledger.findMany({ where: { instituteId }, select: { code: true } })).map((l) => l.code));
      await this.prisma.ledger.createMany({
        data: missing.map((l) => ({
          instituteId,
          code: usedCodes.has(l.code) ? `${l.code}-S` : l.code,
          name: l.name,
          nameBn: l.nameBn,
          type: l.type,
          isCashBank: l.isCashBank ?? false,
          systemKey: l.systemKey,
        })),
        skipDuplicates: true,
      });
    }
    await this.ensureExemptCategories(instituteId);
    const headCount = await this.prisma.feeHead.count({ where: { instituteId } });
    if (!headCount) {
      const ledgers = await this.prisma.ledger.findMany({ where: { instituteId, systemKey: { in: DEFAULT_FEE_HEADS.map((h) => h.ledgerKey) } } });
      const byKey = new Map(ledgers.map((l) => [l.systemKey, l.id]));
      await this.prisma.feeHead.createMany({
        data: DEFAULT_FEE_HEADS.map((h) => ({ instituteId, name: h.name, nameBn: h.nameBn, kind: h.kind, ledgerId: byKey.get(h.ledgerKey)!, serial: h.serial })),
        skipDuplicates: true,
      });
    }
    this.ready.add(instituteId);
  }

  /** Full Free and Sponsored student categories, which pay no fees. Created if the school lacks them. */
  private async ensureExemptCategories(instituteId: string) {
    const existing = await this.prisma.studentCategory.findMany({ where: { instituteId, deletedAt: null }, select: { name: true, serial: true } });
    const has = (pattern: RegExp) => existing.some((c) => pattern.test(c.name));
    const serial = Math.max(0, ...existing.map((c) => c.serial)) + 1;
    const missing = [
      ...(has(/full\s*free/i) ? [] : [{ name: 'Full Free', nameBn: 'সম্পূর্ণ বিনা বেতন' }]),
      ...(has(/sponsor/i) ? [] : [{ name: 'Sponsored', nameBn: 'স্পন্সরকৃত' }]),
    ];
    if (missing.length) {
      await this.prisma.studentCategory.createMany({
        data: missing.map((c, i) => ({ instituteId, ...c, serial: serial + i, feeExempt: true })),
        skipDuplicates: true,
      });
    }
  }

  /** A default ledger by its system key (CASH, BANK, ADMISSION_FORM...). */
  async systemLedger(key: string, instituteId = RequestContext.requireInstituteId()) {
    await this.ensureDefaults(instituteId);
    const l = await this.prisma.ledger.findFirst({ where: { instituteId, systemKey: key } });
    if (!l) throw new NotFoundException(`Ledger ${key} is missing`);
    return l;
  }

  // ---------------------------------------------------------------- ledgers

  async ledgers(q: { type?: LedgerType; cashBank?: boolean; includeInactive?: boolean } = {}) {
    await this.ensureDefaults();
    const rows = await this.db.ledger.findMany({
      where: {
        ...(q.type ? { type: q.type } : {}),
        ...(q.cashBank !== undefined ? { isCashBank: q.cashBank } : {}),
        ...(q.includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ code: 'asc' }],
    });
    return rows.map((l) => this.presentLedger(l));
  }

  private presentLedger(l: Prisma.LedgerGetPayload<object>) {
    return {
      id: l.id,
      code: l.code,
      name: l.name,
      nameBn: l.nameBn,
      type: l.type,
      isCashBank: l.isCashBank,
      isSystem: Boolean(l.systemKey),
      systemKey: l.systemKey,
      openingBalance: taka(l.openingBalance),
      isActive: l.isActive,
      note: l.note,
    };
  }

  async saveLedger(input: z.output<typeof ledgerSchema>, id?: string) {
    await this.ensureDefaults();
    const before = id ? await this.db.ledger.findFirst({ where: { id } }) : null;
    if (id && !before) throw new NotFoundException('Ledger not found');
    const clash = await this.db.ledger.findFirst({ where: { code: input.code, ...(id ? { id: { not: id } } : {}) } });
    if (clash) throw new ConflictException({ statusCode: 409, message: 'Code already used', errors: { code: [`Code ${input.code} is used by ${clash.name}`] } });
    if (before?.systemKey) {
      // The system needs these to stay what they are; only names, code, opening balance and note change.
      if (input.type !== before.type || input.isCashBank !== before.isCashBank) throw new BadRequestException('The type of a built-in ledger cannot be changed');
      if (!input.isActive) throw new BadRequestException('A built-in ledger cannot be turned off');
    }
    if (input.isCashBank && input.type !== 'ASSET') throw new BadRequestException('A cash or bank account must be an asset');
    if (before && input.type !== before.type && (await this.db.voucherLine.count({ where: { ledgerId: before.id } }))) {
      throw new BadRequestException('This ledger already has entries, so its type cannot be changed');
    }
    const data = {
      code: input.code,
      name: input.name,
      nameBn: input.nameBn ?? null,
      type: input.type,
      isCashBank: input.isCashBank,
      openingBalance: input.openingBalance,
      isActive: input.isActive,
      note: input.note ?? null,
    };
    const row = id
      ? await this.db.ledger.update({ where: { id }, data })
      : await this.db.ledger.create({ data: { ...data, instituteId: RequestContext.requireInstituteId() } });
    await this.audit.log({ module: 'accounts', entity: 'Ledger', entityId: row.id, action: id ? 'UPDATE' : 'CREATE', before, after: row });
    return this.presentLedger(row);
  }

  async removeLedger(id: string) {
    const l = await this.db.ledger.findFirst({ where: { id } });
    if (!l) throw new NotFoundException('Ledger not found');
    if (l.systemKey) throw new BadRequestException('A built-in ledger cannot be deleted');
    const [lines, heads] = await Promise.all([this.db.voucherLine.count({ where: { ledgerId: id } }), this.db.feeHead.count({ where: { ledgerId: id } })]);
    if (lines || heads) throw new BadRequestException(`This ledger is in use (${lines} entries, ${heads} fee heads). Turn it off instead.`);
    await this.db.ledger.update({ where: { id }, data: { deletedAt: new Date(), code: `${l.code}~${Date.now()}` } });
    await this.audit.log({ module: 'accounts', entity: 'Ledger', entityId: id, action: 'DELETE', before: l });
  }

  // ---------------------------------------------------------------- vouchers

  /**
   * Writes a balanced voucher inside the caller's transaction. Every ledger must belong to the
   * school and be active. Used by manual vouchers, fee receipts and online admission payments.
   */
  async post(tx: Tx, instituteId: string, v: PostVoucher) {
    const lines = v.lines
      .map((l, i) => ({ ...l, dr: toPaisa(l.debit ?? 0), cr: toPaisa(l.credit ?? 0), serial: i }))
      .filter((l) => l.dr > 0 || l.cr > 0);
    const dr = lines.reduce((s, l) => s + l.dr, 0);
    const cr = lines.reduce((s, l) => s + l.cr, 0);
    if (!lines.length || dr !== cr || dr <= 0) throw new BadRequestException('The voucher does not balance');
    if (lines.some((l) => l.dr > 0 && l.cr > 0)) throw new BadRequestException('Each line is either a debit or a credit');
    const ids = [...new Set(lines.map((l) => l.ledgerId))];
    const found = await tx.ledger.count({ where: { id: { in: ids }, instituteId, isActive: true, deletedAt: null } });
    if (found !== ids.length) throw new BadRequestException('Unknown or inactive ledger');

    const voucherNo = await nextNumber(tx, instituteId, VOUCHER_PREFIX[v.type], v.date);
    const voucher = await tx.voucher.create({
      data: {
        instituteId,
        voucherNo,
        type: v.type,
        date: dateOnly(v.date),
        narration: v.narration ?? null,
        party: v.party ?? null,
        amount: fromPaisa(dr),
        source: v.source ?? 'MANUAL',
        sourceId: v.sourceId ?? null,
        createdBy: RequestContext.get()?.userId ?? null,
      },
    });
    await tx.voucherLine.createMany({
      data: lines.map((l) => ({ instituteId, voucherId: voucher.id, ledgerId: l.ledgerId, debit: fromPaisa(l.dr), credit: fromPaisa(l.cr), note: l.note ?? null, serial: l.serial })),
    });
    return voucher;
  }

  /** A voucher entered by the accountant (receipt, payment, contra or journal). */
  async createVoucher(input: z.output<typeof voucherSchema>) {
    await this.ensureDefaults();
    const instituteId = RequestContext.requireInstituteId();
    let lines: PostLine[];
    if (input.type === 'JOURNAL') {
      lines = input.lines.map((l) => ({ ledgerId: l.ledgerId, debit: l.debit, credit: l.credit, note: l.note }));
    } else {
      const cash = await this.db.ledger.findFirst({ where: { id: input.cashLedgerId!, isActive: true } });
      if (!cash?.isCashBank) throw new BadRequestException({ statusCode: 400, message: 'Validation failed', errors: { cashLedgerId: ['Choose a cash or bank account'] } });
      const others = await this.db.ledger.findMany({ where: { id: { in: input.items.map((i) => i.ledgerId) } } });
      const byId = new Map(others.map((l) => [l.id, l]));
      input.items.forEach((item, i) => {
        const l = byId.get(item.ledgerId);
        const bad = (msg: string) => new BadRequestException({ statusCode: 400, message: 'Validation failed', errors: { [`items.${i}.ledgerId`]: [msg] } });
        if (!l) throw bad('Unknown ledger');
        if (input.type === 'CONTRA' && !l.isCashBank) throw bad('A contra moves money between cash and bank accounts only');
        if (input.type !== 'CONTRA' && l.isCashBank) throw bad('Use a contra voucher to move money between cash and bank');
        if (l.id === cash.id) throw bad('Choose a different account from the cash/bank account');
      });
      const total = input.items.reduce((s, i) => s + toPaisa(i.amount), 0);
      const sideLines = input.items.map((i) => ({ ledgerId: i.ledgerId, amount: i.amount, note: i.note }));
      // RECEIPT: money comes in (Dr cash, Cr income). PAYMENT: money goes out (Dr expense, Cr cash).
      // CONTRA: from the chosen account to the others (Dr others, Cr chosen).
      lines =
        input.type === 'RECEIPT'
          ? [{ ledgerId: cash.id, debit: fromPaisa(total) }, ...sideLines.map((l) => ({ ledgerId: l.ledgerId, credit: l.amount, note: l.note }))]
          : [...sideLines.map((l) => ({ ledgerId: l.ledgerId, debit: l.amount, note: l.note })), { ledgerId: cash.id, credit: fromPaisa(total) }];
    }
    const voucher = await this.db.$transaction((tx) =>
      this.post(tx, instituteId, { type: input.type, date: input.date, narration: input.narration, party: input.party, lines }),
    );
    await this.audit.log({ module: 'accounts', entity: 'Voucher', entityId: voucher.id, action: 'CREATE', after: { voucherNo: voucher.voucherNo, type: voucher.type, amount: taka(voucher.amount) } });
    return this.getVoucher(voucher.id);
  }

  async listVouchers(q: z.output<typeof voucherListSchema>) {
    await this.ensureDefaults();
    const search = q.search?.trim();
    const where: Prisma.VoucherWhereInput = {
      ...(q.type ? { type: q.type } : {}),
      ...(q.includeCancelled ? {} : { status: 'POSTED' }),
      ...(q.from || q.to ? { date: { ...(q.from ? { gte: dateOnly(q.from) } : {}), ...(q.to ? { lte: dateOnly(q.to) } : {}) } } : {}),
      ...(search ? { OR: [{ voucherNo: { contains: search, mode: 'insensitive' } }, { narration: { contains: search, mode: 'insensitive' } }, { party: { contains: search, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.voucher.findMany({
        where,
        orderBy: [{ date: 'desc' }, { voucherNo: 'desc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { lines: { orderBy: { serial: 'asc' }, include: { ledger: { select: { name: true, code: true } } } } },
      }),
      this.db.voucher.count({ where }),
    ]);
    return paginated(
      rows.map((v) => ({
        id: v.id,
        voucherNo: v.voucherNo,
        type: v.type,
        date: dateKey(v.date),
        narration: v.narration,
        party: v.party,
        amount: taka(v.amount),
        status: v.status,
        source: v.source,
        accounts: [...new Set(v.lines.map((l) => l.ledger.name))].join(', '),
      })),
      total,
      q,
    );
  }

  async getVoucher(id: string) {
    const v = await this.db.voucher.findFirst({
      where: { id },
      include: { lines: { orderBy: { serial: 'asc' }, include: { ledger: { select: { id: true, code: true, name: true, nameBn: true, type: true } } } } },
    });
    if (!v) throw new NotFoundException('Voucher not found');
    const userIds = [v.createdBy, v.cancelledBy].filter((x): x is string => Boolean(x));
    const users = userIds.length ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }) : [];
    const name = (uid: string | null) => users.find((u) => u.id === uid)?.fullName ?? null;
    const receipt = v.source === 'FEE_RECEIPT' && v.sourceId ? await this.db.moneyReceipt.findFirst({ where: { id: v.sourceId }, select: { id: true, receiptNo: true } }) : null;
    return {
      id: v.id,
      voucherNo: v.voucherNo,
      type: v.type,
      date: dateKey(v.date),
      narration: v.narration,
      party: v.party,
      amount: taka(v.amount),
      status: v.status,
      source: v.source,
      sourceId: v.sourceId,
      receipt,
      createdBy: name(v.createdBy),
      createdAt: v.createdAt,
      cancelledAt: v.cancelledAt,
      cancelledBy: name(v.cancelledBy),
      cancelReason: v.cancelReason,
      lines: v.lines.map((l) => ({ id: l.id, ledger: l.ledger, debit: taka(l.debit), credit: taka(l.credit), note: l.note })),
    };
  }

  /** Cancels a voucher. Fee receipt vouchers are cancelled with their receipt instead. */
  async cancelVoucher(id: string, reason: string) {
    const v = await this.db.voucher.findFirst({ where: { id } });
    if (!v) throw new NotFoundException('Voucher not found');
    if (v.source === 'FEE_RECEIPT') throw new BadRequestException('This voucher belongs to a money receipt. Cancel the receipt instead.');
    await this.cancelVoucherTx(this.db, id, reason);
    await this.audit.log({ module: 'accounts', entity: 'Voucher', entityId: id, action: 'UPDATE', before: { status: v.status }, after: { status: 'CANCELLED', reason } });
    return this.getVoucher(id);
  }

  async cancelVoucherTx(tx: Tx, id: string, reason: string) {
    const moved = await tx.voucher.updateMany({
      where: { id, status: 'POSTED' },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledBy: RequestContext.get()?.userId ?? null, cancelReason: reason },
    });
    if (!moved.count) throw new ConflictException('This voucher is already cancelled');
  }
}
