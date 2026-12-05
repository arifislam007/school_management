import { z } from 'zod';
import { isoDate } from './attendance';

const optionalText = (max: number) => z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().trim().max(max).optional());
const nullableId = z.preprocess((v) => (v === '' || v === undefined ? null : v), z.string().uuid().nullable());
/** Taka with up to 2 decimals. */
const money = (max = 100_000_000) =>
  z.coerce
    .number()
    .min(0)
    .max(max)
    .refine((v) => Math.round(v * 100) === Number((v * 100).toFixed(6)), 'Use at most 2 decimal places');
const positiveMoney = (max = 100_000_000) => money(max).refine((v) => v > 0, 'Must be more than 0');

export const LEDGER_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
export const VOUCHER_TYPES = ['RECEIPT', 'PAYMENT', 'CONTRA', 'JOURNAL'] as const;
export const FEE_KINDS = ['ADMISSION', 'MONTHLY', 'EXAM', 'OTHER'] as const;
export const PAYMENT_METHODS = ['CASH', 'BANK', 'BKASH', 'NAGAD', 'ROCKET', 'CARD'] as const;
export const WAIVER_TYPES = ['PERCENT', 'AMOUNT'] as const;
export type LedgerType = (typeof LEDGER_TYPES)[number];
export type VoucherType = (typeof VOUCHER_TYPES)[number];
export type FeeKind = (typeof FEE_KINDS)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

// ---------------------------------------------------------------- ledgers and vouchers

export const ledgerSchema = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1).max(100),
  nameBn: optionalText(100),
  type: z.enum(LEDGER_TYPES),
  isCashBank: z.boolean().default(false),
  /** Positive: debit balance (assets, expenses). Negative: credit balance. */
  openingBalance: z.coerce.number().min(-100_000_000).max(100_000_000).default(0),
  isActive: z.boolean().default(true),
  note: optionalText(300),
});
export type LedgerInput = z.input<typeof ledgerSchema>;

const voucherLine = z.object({
  ledgerId: z.string().uuid(),
  debit: money().default(0),
  credit: money().default(0),
  note: optionalText(200),
});

/**
 * One form for every voucher type. Receipt, payment and contra vouchers give the cash/bank
 * ledger as `cashLedgerId` and the other side as lines with `amount`; the server builds the
 * debits and credits. Journal vouchers give balanced debit and credit lines directly.
 */
export const voucherSchema = z
  .object({
    type: z.enum(VOUCHER_TYPES),
    date: isoDate,
    narration: optionalText(500),
    party: optionalText(150),
    cashLedgerId: nullableId.optional(),
    items: z.array(z.object({ ledgerId: z.string().uuid(), amount: positiveMoney(), note: optionalText(200) })).max(50).default([]),
    lines: z.array(voucherLine).max(50).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.type === 'JOURNAL') {
      if (v.lines.length < 2) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'A journal needs at least one debit and one credit line' });
      const dr = v.lines.reduce((s, l) => s + Math.round(l.debit * 100), 0);
      const cr = v.lines.reduce((s, l) => s + Math.round(l.credit * 100), 0);
      if (dr !== cr) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Total debit and total credit must be equal' });
      if (dr === 0) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Enter the amounts' });
      v.lines.forEach((l, i) => {
        if ((l.debit > 0) === (l.credit > 0)) ctx.addIssue({ code: 'custom', path: ['lines', i], message: 'Each line is either a debit or a credit' });
      });
    } else {
      if (!v.cashLedgerId) ctx.addIssue({ code: 'custom', path: ['cashLedgerId'], message: 'Choose the cash or bank account' });
      if (!v.items.length) ctx.addIssue({ code: 'custom', path: ['items'], message: 'Add at least one line' });
    }
  });
export type VoucherInput = z.input<typeof voucherSchema>;

export const cancelSchema = z.object({ reason: z.string().trim().min(3, 'Write why it is cancelled').max(300) });

export const voucherListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  type: z.enum(VOUCHER_TYPES).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  search: optionalText(100),
  includeCancelled: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
});

export const dateRangeSchema = z
  .object({ from: isoDate, to: isoDate })
  .refine((v) => v.from <= v.to, { path: ['to'], message: 'The end date is before the start date' });

export const ledgerStatementSchema = z
  .object({ ledgerId: z.string().uuid(), from: isoDate, to: isoDate })
  .refine((v) => v.from <= v.to, { path: ['to'], message: 'The end date is before the start date' });

export const asOfSchema = z.object({ date: isoDate });

// ---------------------------------------------------------------- fees

export const feeHeadSchema = z.object({
  name: z.string().trim().min(1).max(100),
  nameBn: optionalText(100),
  kind: z.enum(FEE_KINDS),
  /** Income ledger; when empty a new ledger with the head's name is created. */
  ledgerId: nullableId.optional(),
  serial: z.coerce.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
});
export type FeeHeadInput = z.input<typeof feeHeadSchema>;

const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month as YYYY-MM');

/** The whole fee table of one class for one year: replaces what was there. */
export const feeRatesSchema = z.object({
  academicYearId: z.string().uuid(),
  classId: z.string().uuid(),
  rates: z
    .array(
      z.object({
        feeHeadId: z.string().uuid(),
        groupId: nullableId.optional(),
        amount: money(1_000_000),
        months: z.array(yearMonth).max(24).default([]),
        examIds: z.array(z.string().uuid()).max(20).default([]),
        dueDate: z.preprocess((v) => (v === '' ? null : v), isoDate.nullable().optional()),
      }),
    )
    .max(100),
});
export type FeeRatesInput = z.input<typeof feeRatesSchema>;

export const generateDuesSchema = z.object({
  academicYearId: z.string().uuid(),
  classIds: z.array(z.string().uuid()).max(30).default([]),
});

export const waiverSchema = z
  .object({
    studentId: z.string().uuid(),
    academicYearId: z.string().uuid(),
    feeHeadId: nullableId.optional(),
    type: z.enum(WAIVER_TYPES),
    value: positiveMoney(1_000_000),
    reason: z.string().trim().min(2, 'Write the reason').max(300),
  })
  .refine((v) => v.type !== 'PERCENT' || v.value <= 100, { path: ['value'], message: 'At most 100%' });
export type WaiverInput = z.input<typeof waiverSchema>;

export const collectSchema = z
  .object({
    studentId: z.string().uuid(),
    date: isoDate,
    method: z.enum(PAYMENT_METHODS),
    /** Cash or bank ledger; defaults by method. */
    ledgerId: nullableId.optional(),
    reference: optionalText(100),
    note: optionalText(300),
    /** Dues being paid, with the amount paid now (may be less than the due: a part payment). */
    dues: z.array(z.object({ studentFeeId: z.string().uuid(), amount: positiveMoney(1_000_000) })).max(60).default([]),
    /** Charges that were not dues, e.g. a lost ID card. */
    extras: z.array(z.object({ feeHeadId: z.string().uuid(), label: optionalText(100), amount: positiveMoney(1_000_000) })).max(20).default([]),
  })
  .refine((v) => v.dues.length + v.extras.length > 0, { path: ['dues'], message: 'Choose at least one fee to collect' })
  .refine((v) => new Set(v.dues.map((d) => d.studentFeeId)).size === v.dues.length, { path: ['dues'], message: 'A due is listed twice' });
export type CollectInput = z.input<typeof collectSchema>;

export const receiptListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  from: isoDate.optional(),
  to: isoDate.optional(),
  studentId: z.string().uuid().optional(),
  search: optionalText(100),
  includeCancelled: z.enum(['true', 'false']).optional().transform((v) => v === 'true'),
});

export const dueReportSchema = z.object({
  academicYearId: z.string().uuid(),
  classId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  feeHeadId: z.string().uuid().optional(),
  /** Only charges due on or before this day. */
  asOf: isoDate,
});
