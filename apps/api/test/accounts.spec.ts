import { dueStatus, expectedDues, outstanding, waiverFor, yearMonths } from '../src/modules/accounts/fee-dues';
import { formatTaka, takaInWords, takaInWordsBn, toPaisa } from '../src/modules/accounts/money';
import { collectSchema, voucherSchema } from '@school/shared';

const year = { name: '2026', startDate: null, endDate: null };
const heads = [
  { id: 'tuition', name: 'Tuition Fee', kind: 'MONTHLY' as const, isActive: true },
  { id: 'exam', name: 'Exam Fee', kind: 'EXAM' as const, isActive: true },
  { id: 'adm', name: 'Admission Fee', kind: 'ADMISSION' as const, isActive: true },
  { id: 'old', name: 'Old', kind: 'OTHER' as const, isActive: false },
];
const exams = [
  { id: 'e1', name: 'Half Yearly', startDate: '2026-06-10' },
  { id: 'e2', name: 'Annual', startDate: null },
];
const rate = (feeHeadId: string, amount: number, extra: Partial<{ groupId: string | null; months: string[]; examIds: string[]; dueDate: string | null }> = {}) => ({
  feeHeadId,
  amount,
  groupId: null,
  months: [],
  examIds: [],
  dueDate: null,
  ...extra,
});

describe('money', () => {
  it('works in paisa', () => {
    expect(toPaisa(0.1) + toPaisa(0.2)).toBe(30);
    expect(toPaisa('1250.50')).toBe(125050);
  });
  it('groups taka the Bangladeshi way', () => {
    expect(formatTaka(1234567.5)).toBe('12,34,567.50');
    expect(formatTaka(500)).toBe('500.00');
  });
  it('writes amounts in words', () => {
    expect(takaInWords(1250.5)).toBe('One Thousand Two Hundred Fifty Taka and Fifty Paisa Only');
    expect(takaInWords(12_00_000)).toBe('Twelve Lakh Taka Only');
    expect(takaInWords(0)).toBe('Zero Taka Only');
    expect(takaInWordsBn(1250)).toBe('এক হাজার দুই শত পঞ্চাশ টাকা মাত্র');
    expect(takaInWordsBn(99)).toBe('নিরানব্বই টাকা মাত্র');
  });
});

describe('fee dues', () => {
  it('lists the months of a year', () => {
    expect(yearMonths(year)).toHaveLength(12);
    expect(yearMonths({ name: '2026-27', startDate: '2026-07-01', endDate: '2027-06-30' })).toEqual([
      '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06',
    ]);
  });

  it('makes one charge per month, exam and yearly fee', () => {
    const dues = expectedDues({ year, groupId: null, rates: [rate('tuition', 50000), rate('exam', 30000, { examIds: ['e1'] }), rate('adm', 200000)], heads, exams, waivers: [] });
    expect(dues.filter((d) => d.feeHeadId === 'tuition')).toHaveLength(12);
    expect(dues.find((d) => d.period === '2026-03')).toMatchObject({ label: 'Tuition Fee - March 2026', dueDate: '2026-03-01', amount: 50000 });
    expect(dues.filter((d) => d.feeHeadId === 'exam')).toEqual([expect.objectContaining({ period: 'EXAM:e1', dueDate: '2026-06-10', label: 'Exam Fee - Half Yearly' })]);
    expect(dues.find((d) => d.feeHeadId === 'adm')).toMatchObject({ period: 'YEAR', dueDate: '2026-01-01' });
  });

  it('charges only the chosen months and every exam when none is chosen', () => {
    const dues = expectedDues({ year, groupId: null, rates: [rate('tuition', 100, { months: ['2026-01', '2026-02'] }), rate('exam', 100)], heads, exams, waivers: [] });
    expect(dues.filter((d) => d.feeHeadId === 'tuition').map((d) => d.period)).toEqual(['2026-01', '2026-02']);
    expect(dues.filter((d) => d.feeHeadId === 'exam').map((d) => d.period).sort()).toEqual(['EXAM:e1', 'EXAM:e2']);
  });

  it("uses the group's own rate over the all-groups rate", () => {
    const rates = [rate('adm', 1000), rate('adm', 1500, { groupId: 'science' })];
    expect(expectedDues({ year, groupId: 'science', rates, heads, exams, waivers: [] })[0].amount).toBe(1500);
    expect(expectedDues({ year, groupId: 'arts', rates, heads, exams, waivers: [] })[0].amount).toBe(1000);
  });

  it('skips turned-off heads and zero amounts', () => {
    expect(expectedDues({ year, groupId: null, rates: [rate('old', 100), rate('adm', 0)], heads, exams, waivers: [] })).toEqual([]);
  });

  it('applies waivers, never more than the charge', () => {
    expect(waiverFor(50000, 'tuition', [{ feeHeadId: 'tuition', type: 'PERCENT', value: 50 }])).toBe(25000);
    expect(waiverFor(50000, 'exam', [{ feeHeadId: 'tuition', type: 'PERCENT', value: 50 }])).toBe(0);
    expect(waiverFor(50000, 'exam', [{ feeHeadId: null, type: 'AMOUNT', value: 10000 }, { feeHeadId: null, type: 'PERCENT', value: 100 }])).toBe(50000);
  });

  it('works out the status', () => {
    expect(dueStatus(500, 0, 0)).toBe('UNPAID');
    expect(dueStatus(500, 100, 200)).toBe('PARTIAL');
    expect(dueStatus(500, 100, 400)).toBe('PAID');
    expect(dueStatus(500, 500, 0)).toBe('WAIVED');
    expect(outstanding({ amount: 500, waiver: 100, paid: 150 })).toBe(250);
  });
});

describe('voucher and collection input', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const id2 = '00000000-0000-4000-8000-000000000002';
  it('needs a balanced journal', () => {
    const bad = voucherSchema.safeParse({ type: 'JOURNAL', date: '2026-01-05', lines: [{ ledgerId: id, debit: 100 }, { ledgerId: id2, credit: 90 }] });
    expect(bad.success).toBe(false);
    const ok = voucherSchema.safeParse({ type: 'JOURNAL', date: '2026-01-05', lines: [{ ledgerId: id, debit: 100 }, { ledgerId: id2, credit: 100 }] });
    expect(ok.success).toBe(true);
  });
  it('needs a cash account for a payment voucher', () => {
    expect(voucherSchema.safeParse({ type: 'PAYMENT', date: '2026-01-05', items: [{ ledgerId: id, amount: 10 }] }).success).toBe(false);
    expect(voucherSchema.safeParse({ type: 'PAYMENT', date: '2026-01-05', cashLedgerId: id2, items: [{ ledgerId: id, amount: 10 }] }).success).toBe(true);
  });
  it('refuses fractions of a paisa and an empty collection', () => {
    expect(collectSchema.safeParse({ studentId: id, date: '2026-01-05', method: 'CASH', extras: [{ feeHeadId: id2, amount: 10.555 }] }).success).toBe(false);
    expect(collectSchema.safeParse({ studentId: id, date: '2026-01-05', method: 'CASH' }).success).toBe(false);
    expect(collectSchema.safeParse({ studentId: id, date: '2026-01-05', method: 'CASH', extras: [{ feeHeadId: id2, amount: 10.5 }] }).success).toBe(true);
  });
});
