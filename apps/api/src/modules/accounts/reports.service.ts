import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { dueReportSchema } from '@school/shared';
import type { z } from 'zod';
import { dateKey, dateOnly, dhakaDateString } from '../../common/dates';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AccountsService } from './accounts.service';
import { outstanding } from './fee-dues';
import { FeesService } from './fees.service';
import { fromPaisa, taka, toPaisa } from './money';

const POSTED = { status: 'POSTED' as const };

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly fees: FeesService,
  ) {}

  private get db() {
    return this.prisma.db;
  }

  /** Debit minus credit per ledger, in paisa, for posted vouchers matching the date filter. */
  private async movements(date: Prisma.DateTimeFilter, ledgerIds?: string[]): Promise<Map<string, { dr: number; cr: number }>> {
    const rows = await this.db.voucherLine.groupBy({
      by: ['ledgerId'],
      where: { voucher: { ...POSTED, date }, ...(ledgerIds ? { ledgerId: { in: ledgerIds } } : {}) },
      _sum: { debit: true, credit: true },
    });
    return new Map(rows.map((r) => [r.ledgerId, { dr: toPaisa(r._sum.debit), cr: toPaisa(r._sum.credit) }]));
  }

  // ================================================================ fee reports

  /** Money collected between two days: totals by fee head, method, collector and day, plus every receipt. */
  async collection(from: string, to: string) {
    const where: Prisma.MoneyReceiptWhereInput = { status: 'ACTIVE', date: { gte: dateOnly(from), lte: dateOnly(to) } };
    const receipts = await this.db.moneyReceipt.findMany({ where, include: { items: true }, orderBy: [{ date: 'asc' }, { receiptNo: 'asc' }], take: 20_000 });
    const [heads, students, enrollments, users] = await Promise.all([
      this.db.feeHead.findMany({ select: { id: true, name: true, nameBn: true, kind: true } }),
      this.db.student.findMany({ where: { id: { in: [...new Set(receipts.map((r) => r.studentId))] } }, select: { id: true, studentCode: true, name: true } }),
      this.db.studentEnrollment.findMany({
        where: { id: { in: receipts.map((r) => r.enrollmentId).filter((x): x is string => Boolean(x)) } },
        select: { id: true, roll: true, class: { select: { name: true } }, section: { select: { name: true } } },
      }),
      this.prisma.user.findMany({ where: { id: { in: receipts.map((r) => r.receivedBy).filter((x): x is string => Boolean(x)) } }, select: { id: true, fullName: true } }),
    ]);
    const headMap = new Map(heads.map((h) => [h.id, h]));
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const enrMap = new Map(enrollments.map((e) => [e.id, e]));
    const userMap = new Map(users.map((u) => [u.id, u.fullName]));
    const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
    const byHead = new Map<string, number>();
    const byMethod = new Map<string, number>();
    const byUser = new Map<string, number>();
    const byDay = new Map<string, number>();
    let total = 0;
    for (const r of receipts) {
      const t = toPaisa(r.total);
      total += t;
      add(byMethod, r.method, t);
      add(byUser, r.receivedBy ?? '', t);
      add(byDay, dateKey(r.date), t);
      for (const i of r.items) add(byHead, i.feeHeadId, toPaisa(i.amount));
    }
    const list = (m: Map<string, number>) => [...m].map(([key, p]) => ({ key, amount: fromPaisa(p) }));
    return {
      from,
      to,
      total: fromPaisa(total),
      count: receipts.length,
      byHead: list(byHead).map((x) => ({ feeHeadId: x.key, feeHead: headMap.get(x.key)?.name ?? '', kind: headMap.get(x.key)?.kind ?? 'OTHER', amount: x.amount })).sort((a, b) => b.amount - a.amount),
      byMethod: list(byMethod).map((x) => ({ method: x.key, amount: x.amount })),
      byCollector: list(byUser).map((x) => ({ userId: x.key || null, name: userMap.get(x.key) ?? '—', amount: x.amount })),
      byDay: list(byDay).map((x) => ({ date: x.key, amount: x.amount })).sort((a, b) => a.date.localeCompare(b.date)),
      receipts: receipts.map((r) => {
        const s = studentMap.get(r.studentId);
        const e = r.enrollmentId ? enrMap.get(r.enrollmentId) : undefined;
        return {
          id: r.id,
          receiptNo: r.receiptNo,
          date: dateKey(r.date),
          studentCode: s?.studentCode ?? '',
          name: s?.name ?? '',
          class: e ? `${e.class.name} ${e.section.name}` : '',
          roll: e?.roll ?? null,
          method: r.method,
          reference: r.reference,
          heads: [...new Set(r.items.map((i) => headMap.get(i.feeHeadId)?.name ?? ''))].join(', '),
          total: taka(r.total),
          receivedBy: (r.receivedBy && userMap.get(r.receivedBy)) || '',
        };
      }),
    };
  }

  /** Who owes what on a day: one row per student, largest first, with totals by fee head. */
  async dues(q: z.output<typeof dueReportSchema>) {
    // Make sure students admitted since the fee table was saved have their charges.
    await this.fees.syncDues({ academicYearId: q.academicYearId, ...(q.classId ? { classIds: [q.classId] } : {}) });
    const enrollments = await this.db.studentEnrollment.findMany({
      where: {
        academicYearId: q.academicYearId,
        status: { in: ['ACTIVE', 'PROMOTED'] },
        student: { deletedAt: null },
        ...(q.classId ? { classId: q.classId } : {}),
        ...(q.sectionId ? { sectionId: q.sectionId } : {}),
      },
      select: {
        id: true,
        roll: true,
        student: { select: { id: true, studentCode: true, name: true, mobile: true, guardianMobile: true, fatherName: true } },
        class: { select: { id: true, name: true, nameBn: true, numericValue: true } },
        section: { select: { id: true, name: true } },
      },
    });
    const fees = await this.db.studentFee.findMany({
      where: {
        enrollmentId: { in: enrollments.map((e) => e.id) },
        status: { in: ['UNPAID', 'PARTIAL'] },
        dueDate: { lte: dateOnly(q.asOf) },
        ...(q.feeHeadId ? { feeHeadId: q.feeHeadId } : {}),
      },
      orderBy: { dueDate: 'asc' },
    });
    const heads = await this.db.feeHead.findMany({ select: { id: true, name: true } });
    const headName = new Map(heads.map((h) => [h.id, h.name]));
    const byEnrollment = new Map<string, typeof fees>();
    for (const f of fees) byEnrollment.set(f.enrollmentId, [...(byEnrollment.get(f.enrollmentId) ?? []), f]);
    const byHead = new Map<string, number>();
    const rows = enrollments
      .map((e) => {
        const list = byEnrollment.get(e.id) ?? [];
        let due = 0;
        const lines: { label: string; dueDate: string; due: number }[] = [];
        for (const f of list) {
          const left = outstanding({ amount: toPaisa(f.amount), waiver: toPaisa(f.waiver), paid: toPaisa(f.paid) });
          due += left;
          byHead.set(f.feeHeadId, (byHead.get(f.feeHeadId) ?? 0) + left);
          if (left > 0) lines.push({ label: f.label, dueDate: dateKey(f.dueDate), due: fromPaisa(left) });
        }
        return {
          studentId: e.student.id,
          studentCode: e.student.studentCode,
          name: e.student.name,
          fatherName: e.student.fatherName,
          mobile: e.student.guardianMobile || e.student.mobile,
          class: e.class.name,
          classBn: e.class.nameBn,
          classNo: e.class.numericValue,
          section: e.section.name,
          roll: e.roll,
          items: list.length,
          lines,
          dueFrom: list[0] ? dateKey(list[0].dueDate) : null,
          details: list.map((f) => f.label).join(', '),
          due: fromPaisa(due),
        };
      })
      .filter((r) => r.due > 0)
      .sort((a, b) => a.classNo - b.classNo || a.section.localeCompare(b.section) || a.roll - b.roll);
    const classMap = new Map<string, { class: string; classBn: string | null; classNo: number; students: number; due: number }>();
    for (const r of rows) {
      const c = classMap.get(r.class) ?? { class: r.class, classBn: r.classBn, classNo: r.classNo, students: 0, due: 0 };
      c.students++;
      c.due += toPaisa(r.due);
      classMap.set(r.class, c);
    }
    const year = await this.db.academicYear.findFirst({ where: { id: q.academicYearId }, select: { name: true } });
    return {
      asOf: q.asOf,
      year: year?.name ?? '',
      byClass: [...classMap.values()].sort((a, b) => a.classNo - b.classNo).map((c) => ({ ...c, due: fromPaisa(c.due) })),
      students: rows.length,
      total: fromPaisa(rows.reduce((s, r) => s + toPaisa(r.due), 0)),
      byHead: [...byHead].map(([id, p]) => ({ feeHeadId: id, feeHead: headName.get(id) ?? '', amount: fromPaisa(p) })).sort((a, b) => b.amount - a.amount),
      rows,
    };
  }

  /** Words for the report heading: which class, section and fee head it covers. */
  async dueScope(q: z.output<typeof dueReportSchema>, lang: 'en' | 'bn'): Promise<string> {
    const [cls, sec, head] = await Promise.all([
      q.classId ? this.db.classLevel.findFirst({ where: { id: q.classId }, select: { name: true, nameBn: true } }) : null,
      q.sectionId ? this.db.section.findFirst({ where: { id: q.sectionId }, select: { name: true } }) : null,
      q.feeHeadId ? this.db.feeHead.findFirst({ where: { id: q.feeHeadId }, select: { name: true, nameBn: true } }) : null,
    ]);
    const pick = (o: { name: string; nameBn?: string | null } | null) => (o ? (lang === 'bn' && o.nameBn) || o.name : '');
    return [pick(cls), sec ? `${lang === 'bn' ? 'শাখা' : 'Section'} ${sec.name}` : '', pick(head)].filter(Boolean).join(' · ');
  }

  // ================================================================ account reports

  /**
   * A ledger's entries between two days with a running balance. For a cash or bank ledger this
   * is the cash book / bank book. "Particulars" names the other side of each voucher.
   */
  async ledgerStatement(ledgerId: string, from: string, to: string) {
    await this.accounts.ensureDefaults();
    const ledger = await this.db.ledger.findFirst({ where: { id: ledgerId } });
    if (!ledger) throw new NotFoundException('Ledger not found');
    const before = (await this.movements({ lt: dateOnly(from) }, [ledgerId])).get(ledgerId) ?? { dr: 0, cr: 0 };
    const opening = toPaisa(ledger.openingBalance) + before.dr - before.cr;
    const lines = await this.db.voucherLine.findMany({
      where: { ledgerId, voucher: { ...POSTED, date: { gte: dateOnly(from), lte: dateOnly(to) } } },
      include: {
        voucher: {
          select: {
            id: true,
            voucherNo: true,
            type: true,
            date: true,
            narration: true,
            party: true,
            lines: { select: { ledgerId: true, ledger: { select: { name: true } } } },
          },
        },
      },
      orderBy: [{ voucher: { date: 'asc' } }, { voucher: { voucherNo: 'asc' } }, { serial: 'asc' }],
      take: 20_000,
    });
    let balance = opening;
    let dr = 0;
    let cr = 0;
    const rows = lines.map((l) => {
      const d = toPaisa(l.debit);
      const c = toPaisa(l.credit);
      dr += d;
      cr += c;
      balance += d - c;
      return {
        voucherId: l.voucher.id,
        date: dateKey(l.voucher.date),
        voucherNo: l.voucher.voucherNo,
        type: l.voucher.type,
        particulars: [...new Set(l.voucher.lines.filter((x) => x.ledgerId !== ledgerId).map((x) => x.ledger.name))].join(', '),
        narration: l.note || l.voucher.narration || l.voucher.party || '',
        debit: fromPaisa(d),
        credit: fromPaisa(c),
        balance: fromPaisa(balance),
      };
    });
    return {
      ledger: { id: ledger.id, code: ledger.code, name: ledger.name, type: ledger.type, isCashBank: ledger.isCashBank },
      from,
      to,
      opening: fromPaisa(opening),
      totalDebit: fromPaisa(dr),
      totalCredit: fromPaisa(cr),
      closing: fromPaisa(balance),
      rows,
    };
  }

  /** Every ledger's balance on a day, in debit and credit columns. */
  async trialBalance(date: string) {
    await this.accounts.ensureDefaults();
    const [ledgers, moves] = await Promise.all([
      this.db.ledger.findMany({ orderBy: { code: 'asc' } }),
      this.movements({ lte: dateOnly(date) }),
    ]);
    let dr = 0;
    let cr = 0;
    const rows = ledgers
      .map((l) => {
        const m = moves.get(l.id) ?? { dr: 0, cr: 0 };
        const bal = toPaisa(l.openingBalance) + m.dr - m.cr;
        if (bal > 0) dr += bal;
        else cr -= bal;
        return { ledgerId: l.id, code: l.code, name: l.name, type: l.type, debit: fromPaisa(Math.max(bal, 0)), credit: fromPaisa(Math.max(-bal, 0)) };
      })
      .filter((r) => r.debit || r.credit);
    return { date, rows, totalDebit: fromPaisa(dr), totalCredit: fromPaisa(cr), balanced: dr === cr, difference: fromPaisa(dr - cr) };
  }

  /** Income and expenses between two days, and the surplus or deficit. */
  async incomeExpenditure(from: string, to: string) {
    await this.accounts.ensureDefaults();
    const [ledgers, moves] = await Promise.all([
      this.db.ledger.findMany({ where: { type: { in: ['INCOME', 'EXPENSE'] } }, orderBy: { code: 'asc' } }),
      this.movements({ gte: dateOnly(from), lte: dateOnly(to) }),
    ]);
    const side = (type: 'INCOME' | 'EXPENSE') =>
      ledgers
        .filter((l) => l.type === type)
        .map((l) => {
          const m = moves.get(l.id) ?? { dr: 0, cr: 0 };
          return { ledgerId: l.id, code: l.code, name: l.name, amount: type === 'INCOME' ? m.cr - m.dr : m.dr - m.cr };
        })
        .filter((r) => r.amount !== 0);
    const income = side('INCOME');
    const expense = side('EXPENSE');
    const ti = income.reduce((s, r) => s + r.amount, 0);
    const te = expense.reduce((s, r) => s + r.amount, 0);
    const out = (list: typeof income) => list.map((r) => ({ ...r, amount: fromPaisa(r.amount) }));
    return { from, to, income: out(income), expense: out(expense), totalIncome: fromPaisa(ti), totalExpense: fromPaisa(te), surplus: fromPaisa(ti - te) };
  }

  /** Cash and bank balances now, and today's and this month's money in and out. */
  async summary() {
    await this.accounts.ensureDefaults();
    const today = dhakaDateString();
    const monthStart = `${today.slice(0, 7)}-01`;
    const [cashLedgers, moves, todayReceipts, month] = await Promise.all([
      this.db.ledger.findMany({ where: { isCashBank: true, isActive: true }, orderBy: { code: 'asc' } }),
      this.movements({ lte: dateOnly(today) }),
      this.db.moneyReceipt.aggregate({ where: { status: 'ACTIVE', date: dateOnly(today) }, _sum: { total: true }, _count: true }),
      this.incomeExpenditure(monthStart, today),
    ]);
    return {
      date: today,
      balances: cashLedgers.map((l) => {
        const m = moves.get(l.id) ?? { dr: 0, cr: 0 };
        return { ledgerId: l.id, name: l.name, balance: fromPaisa(toPaisa(l.openingBalance) + m.dr - m.cr) };
      }),
      todayCollection: taka(todayReceipts._sum.total),
      todayReceipts: todayReceipts._count,
      monthIncome: month.totalIncome,
      monthExpense: month.totalExpense,
    };
  }
}
