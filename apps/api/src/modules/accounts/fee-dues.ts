/**
 * Pure rules for student fee dues: which charges a student owes in a year, and their status.
 * All money is in paisa (integers). No database access here, so it is easy to test.
 */

export type Kind = 'ADMISSION' | 'MONTHLY' | 'EXAM' | 'OTHER';
export type DueStatus = 'UNPAID' | 'PARTIAL' | 'PAID' | 'WAIVED';

export interface RateIn {
  feeHeadId: string;
  groupId: string | null;
  amount: number;
  months: string[];
  examIds: string[];
  dueDate: string | null;
}
export interface HeadIn {
  id: string;
  name: string;
  kind: Kind;
  isActive: boolean;
}
export interface ExamIn {
  id: string;
  name: string;
  startDate: string | null;
}
export interface WaiverIn {
  feeHeadId: string | null;
  type: 'PERCENT' | 'AMOUNT';
  /** Percent as a number (50 = 50%), or paisa for AMOUNT. */
  value: number;
}
export interface YearIn {
  name: string;
  startDate: string | null;
  endDate: string | null;
}
export interface ExpectedDue {
  feeHeadId: string;
  period: string;
  label: string;
  dueDate: string;
  amount: number;
  waiver: number;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** First day of the academic year: its start date, else 1 January of the year in its name. */
export function yearStart(year: YearIn): string {
  if (year.startDate) return year.startDate;
  const y = /\d{4}/.exec(year.name)?.[0] ?? String(new Date().getUTCFullYear());
  return `${y}-01-01`;
}

/** Every month of the academic year as YYYY-MM (January to December when the year has no dates). */
export function yearMonths(year: YearIn): string[] {
  const start = yearStart(year);
  const end = year.endDate ?? `${start.slice(0, 4)}-12-31`;
  const out: string[] = [];
  let [y, m] = start.slice(0, 7).split('-').map(Number);
  const [ey, em] = end.slice(0, 7).split('-').map(Number);
  while ((y < ey || (y === ey && m <= em)) && out.length < 24) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/** The waiver on one charge: percent waivers and fixed waivers add up, never more than the charge. */
export function waiverFor(amount: number, feeHeadId: string, waivers: WaiverIn[]): number {
  let off = 0;
  for (const w of waivers) {
    if (w.feeHeadId && w.feeHeadId !== feeHeadId) continue;
    off += w.type === 'PERCENT' ? Math.round((amount * w.value) / 100) : w.value;
  }
  return Math.min(amount, Math.max(0, off));
}

/**
 * The charges one student owes in a year. A rate for the student's group replaces the
 * all-groups rate of the same fee head. Inactive heads and zero amounts are skipped.
 */
export function expectedDues(input: {
  year: YearIn;
  groupId: string | null;
  rates: RateIn[];
  heads: HeadIn[];
  exams: ExamIn[];
  waivers: WaiverIn[];
}): ExpectedDue[] {
  const heads = new Map(input.heads.map((h) => [h.id, h]));
  const exams = new Map(input.exams.map((e) => [e.id, e]));
  const start = yearStart(input.year);
  const allMonths = yearMonths(input.year);

  const chosen = new Map<string, RateIn>();
  for (const r of input.rates) {
    if (r.groupId && r.groupId !== input.groupId) continue;
    const prev = chosen.get(r.feeHeadId);
    if (!prev || (r.groupId && !prev.groupId)) chosen.set(r.feeHeadId, r);
  }

  const out: ExpectedDue[] = [];
  for (const r of chosen.values()) {
    const head = heads.get(r.feeHeadId);
    if (!head?.isActive || r.amount <= 0) continue;
    const add = (period: string, label: string, dueDate: string) =>
      out.push({ feeHeadId: head.id, period, label, dueDate, amount: r.amount, waiver: waiverFor(r.amount, head.id, input.waivers) });

    if (head.kind === 'MONTHLY') {
      const months = r.months.length ? r.months.filter((m) => allMonths.includes(m)) : allMonths;
      for (const m of months) add(m, `${head.name} - ${monthLabel(m)}`, `${m}-01`);
    } else if (head.kind === 'EXAM') {
      const ids = r.examIds.length ? r.examIds : input.exams.map((e) => e.id);
      for (const id of ids) {
        const exam = exams.get(id);
        if (exam) add(`EXAM:${exam.id}`, `${head.name} - ${exam.name}`, exam.startDate ?? start);
      }
    } else {
      add('YEAR', `${head.name} ${input.year.name}`, r.dueDate ?? start);
    }
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.label.localeCompare(b.label));
}

export function dueStatus(amount: number, waiver: number, paid: number): DueStatus {
  const net = amount - waiver;
  if (net <= 0) return waiver > 0 ? 'WAIVED' : 'PAID';
  if (paid >= net) return 'PAID';
  return paid > 0 ? 'PARTIAL' : 'UNPAID';
}

/** What is still owed on a charge. */
export const outstanding = (d: { amount: number; waiver: number; paid: number }): number => Math.max(0, d.amount - d.waiver - d.paid);
