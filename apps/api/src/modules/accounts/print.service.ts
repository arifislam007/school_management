import { Injectable } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { esc } from '../../common/pdf/html';
import { PdfService } from '../../common/pdf/pdf.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { AccountsService } from './accounts.service';
import { FeesService } from './fees.service';
import { bnDigits, formatTaka, takaInWords, takaInWordsBn } from './money';

type Lang = 'en' | 'bn';

const L = {
  en: {
    receipt: 'Money Receipt',
    studentCopy: 'Student copy',
    officeCopy: 'Office copy',
    no: 'Receipt No',
    date: 'Date',
    id: 'Student ID',
    name: 'Name',
    cls: 'Class',
    section: 'Section',
    roll: 'Roll',
    year: 'Year',
    sl: 'SL',
    particulars: 'Particulars',
    amount: 'Amount (Tk)',
    total: 'Total',
    inWords: 'In words',
    method: 'Paid by',
    ref: 'Ref',
    receivedBy: 'Received by',
    cancelled: 'CANCELLED',
    voucher: { RECEIPT: 'Receipt Voucher', PAYMENT: 'Payment Voucher', CONTRA: 'Contra Voucher', JOURNAL: 'Journal Voucher' },
    voucherNo: 'Voucher No',
    paidTo: 'Paid to',
    receivedFrom: 'Received from',
    code: 'Code',
    account: 'Account',
    debit: 'Debit (Tk)',
    credit: 'Credit (Tk)',
    narration: 'Narration',
    preparedBy: 'Prepared by',
    checkedBy: 'Checked by',
    approvedBy: 'Approved by',
    methods: { CASH: 'Cash', BANK: 'Bank', BKASH: 'bKash', NAGAD: 'Nagad', ROCKET: 'Rocket', CARD: 'Card' },
  },
  bn: {
    receipt: 'মানি রিসিপ্ট',
    studentCopy: 'শিক্ষার্থীর কপি',
    officeCopy: 'অফিস কপি',
    no: 'রসিদ নং',
    date: 'তারিখ',
    id: 'আইডি',
    name: 'নাম',
    cls: 'শ্রেণি',
    section: 'শাখা',
    roll: 'রোল',
    year: 'বর্ষ',
    sl: 'ক্রম',
    particulars: 'বিবরণ',
    amount: 'টাকা',
    total: 'মোট',
    inWords: 'কথায়',
    method: 'পরিশোধের মাধ্যম',
    ref: 'রেফ',
    receivedBy: 'গ্রহণকারী',
    cancelled: 'বাতিল',
    voucher: { RECEIPT: 'প্রাপ্তি ভাউচার', PAYMENT: 'পরিশোধ ভাউচার', CONTRA: 'কন্ট্রা ভাউচার', JOURNAL: 'জার্নাল ভাউচার' },
    voucherNo: 'ভাউচার নং',
    paidTo: 'প্রাপক',
    receivedFrom: 'প্রদানকারী',
    code: 'কোড',
    account: 'হিসাব',
    debit: 'ডেবিট (টাকা)',
    credit: 'ক্রেডিট (টাকা)',
    narration: 'বিবরণ',
    preparedBy: 'প্রস্তুতকারী',
    checkedBy: 'যাচাইকারী',
    approvedBy: 'অনুমোদনকারী',
    methods: { CASH: 'নগদ', BANK: 'ব্যাংক', BKASH: 'বিকাশ', NAGAD: 'নগদ (মোবাইল)', ROCKET: 'রকেট', CARD: 'কার্ড' },
  },
} as const;

const CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Noto Sans Bengali', 'Noto Sans', 'Segoe UI', Arial, sans-serif; color: #111; font-size: 10.5pt; }
  .copy { position: relative; height: 131mm; padding: 4mm 5mm; border: 1px solid #333; border-radius: 2mm; overflow: hidden; }
  .cut { height: 5mm; border-bottom: 1px dashed #888; margin-bottom: 5mm; text-align: center; font-size: 7pt; color: #888; }
  .head { display: flex; align-items: center; gap: 4mm; border-bottom: 2px solid #0f766e; padding-bottom: 2mm; }
  .head img { width: 15mm; height: 15mm; object-fit: contain; }
  .school { flex: 1; text-align: center; }
  .school h1 { margin: 0; font-size: 15pt; color: #0f766e; }
  .school div { font-size: 8.5pt; color: #444; }
  .tag { font-size: 8pt; border: 1px solid #0f766e; color: #0f766e; padding: 1mm 2mm; border-radius: 1mm; white-space: nowrap; }
  .title { text-align: center; margin: 2mm 0; }
  .title span { background: #0f766e; color: #fff; padding: 1mm 6mm; border-radius: 3mm; font-weight: 700; letter-spacing: .5px; }
  table { width: 100%; border-collapse: collapse; }
  .info td { padding: .6mm 1mm; font-size: 9.5pt; }
  .info td.k { color: #555; width: 24mm; white-space: nowrap; }
  .items { margin-top: 2mm; }
  .items th, .items td { border: 1px solid #999; padding: 1mm 2mm; font-size: 9.5pt; }
  .items th { background: #e6f2f1; }
  .num { text-align: right; white-space: nowrap; }
  .total td { font-weight: 700; background: #f5f5f5; }
  .words { margin-top: 1.5mm; font-size: 9.5pt; }
  .foot { position: absolute; left: 5mm; right: 5mm; bottom: 4mm; display: flex; justify-content: space-between; align-items: flex-end; font-size: 9pt; }
  .sign { text-align: center; min-width: 45mm; }
  .sign img { height: 10mm; max-width: 40mm; object-fit: contain; display: block; margin: 0 auto; }
  .sign .line { border-top: 1px solid #333; padding-top: .5mm; }
  .void { position: absolute; top: 45%; left: 10%; right: 10%; text-align: center; transform: rotate(-18deg); font-size: 46pt; font-weight: 800; color: rgba(200,0,0,.18); border: 4px solid rgba(200,0,0,.18); border-radius: 4mm; }
  .voucher { position: relative; border: 1px solid #333; border-radius: 2mm; padding: 6mm; min-height: 130mm; }
  .voucher .items th, .voucher .items td { font-size: 10pt; padding: 1.5mm 2mm; }
  .vfoot { display: flex; justify-content: space-between; margin-top: 22mm; font-size: 9.5pt; }
`;

export interface DueReport {
  asOf: string;
  year: string;
  students: number;
  total: number;
  byHead: { feeHead: string; amount: number }[];
  byClass: { class: string; classBn: string | null; students: number; due: number }[];
  rows: {
    studentCode: string; name: string; fatherName: string | null; mobile: string | null; class: string; classBn: string | null; classNo: number;
    section: string; roll: number; dueFrom: string | null; due: number; lines: { label: string; due: number }[];
  }[];
}

const DUE_L = {
  en: {
    title: 'Fee Due Report', year: 'Year', asOf: 'Due by', printed: 'Printed', students: 'students', totalDue: 'Total due', head: 'Fee head', cls: 'Class',
    section: 'Section', sl: 'SL', id: 'Student ID', name: 'Name', father: 'Father', roll: 'Roll', mobile: 'Mobile', items: 'Unpaid items', from: 'Due since',
    itemsShort: 'items', due: 'Due (Tk)', tk: 'Tk', subtotal: 'Subtotal', total: 'Total', grand: 'Grand total due', none: 'Nothing is due.',
    accountant: 'Accountant', headTeacher: 'Head Teacher',
  },
  bn: {
    title: 'বকেয়া ফি রিপোর্ট', year: 'বর্ষ', asOf: 'যে তারিখ পর্যন্ত', printed: 'মুদ্রণ', students: 'জন', totalDue: 'মোট বকেয়া', head: 'ফি খাত', cls: 'শ্রেণি',
    section: 'শাখা', sl: 'ক্রম', id: 'আইডি', name: 'নাম', father: 'পিতা', roll: 'রোল', mobile: 'মোবাইল', items: 'বকেয়া খাত', from: 'যেদিন থেকে বকেয়া',
    itemsShort: 'টি খাত', due: 'বকেয়া (টাকা)', tk: '৳', subtotal: 'উপমোট', total: 'মোট', grand: 'সর্বমোট বকেয়া', none: 'কোনো বকেয়া নেই।',
    accountant: 'হিসাবরক্ষক', headTeacher: 'প্রধান শিক্ষক',
  },
} as const;

const DUE_CSS = `
  body { font-size: 9pt; }
  h2 { text-align: center; margin: 2mm 0 1mm; font-size: 14pt; }
  .meta { text-align: center; color: #555; font-size: 8.5pt; margin-bottom: 3mm; }
  .cards { display: flex; gap: 4mm; justify-content: center; margin-bottom: 3mm; }
  .cards div { border: 1px solid #0f766e; border-radius: 2mm; padding: 1.5mm 6mm; text-align: center; }
  .cards b { display: block; font-size: 12pt; color: #b42318; }
  .cards span { font-size: 8pt; color: #555; }
  .two { display: flex; gap: 4mm; align-items: flex-start; }
  .two table { flex: 1; }
  h3 { margin: 5mm 0 1.5mm; font-size: 10.5pt; color: #0f766e; page-break-after: avoid; }
  h3 span { font-weight: 400; color: #444; font-size: 9pt; }
  th, td { border: 1px solid #999; padding: 0.8mm 1.5mm; font-size: 8.8pt; vertical-align: top; }
  th { background: #e6f2f1; }
  tr { page-break-inside: avoid; }
  .c { text-align: center; }
  .sub { font-size: 7.5pt; color: #666; }
  table.lines { width: 100%; }
  table.lines td { border: none; border-bottom: 1px dotted #ccc; padding: 0.3mm 0; font-size: 8pt; }
  table.lines tr:last-child td { border-bottom: none; }
`;

interface School {
  name: string;
  address: string;
  phone: string;
  logo: string | null;
  headName: string;
}

@Injectable()
export class PrintService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly pdf: PdfService,
    private readonly fees: FeesService,
    private readonly accounts: AccountsService,
  ) {}

  private async image(key?: string | null): Promise<string | null> {
    if (!key) return null;
    try {
      const buf = await readFile(this.storage.resolve(key));
      const ext = key.split('.').pop()?.toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  private async school(lang: Lang): Promise<School> {
    const inst = await this.prisma.db.institute.findFirst({ select: { name: true, nameBn: true, address: true, phone: true, logoKey: true, headTeacherName: true } });
    return {
      name: (lang === 'bn' && inst?.nameBn) || inst?.name || '',
      address: inst?.address ?? '',
      phone: inst?.phone ?? '',
      logo: await this.image(inst?.logoKey),
      headName: inst?.headTeacherName ?? '',
    };
  }

  private header(school: School, tag: string) {
    return `<div class="head">${school.logo ? `<img src="${school.logo}" alt="">` : '<div style="width:15mm"></div>'}
      <div class="school"><h1>${esc(school.name)}</h1><div>${esc(school.address)}${school.phone ? ` · ${esc(school.phone)}` : ''}</div></div>
      <div class="tag">${esc(tag)}</div></div>`;
  }

  private dmy(d: string, lang: Lang) {
    const s = `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
    return lang === 'bn' ? bnDigits(s) : s;
  }

  private money(v: number, lang: Lang) {
    return lang === 'bn' ? bnDigits(formatTaka(v)) : formatTaka(v);
  }

  /** A4 page with two identical receipts (student copy and office copy) and a cut line between them. */
  async receiptPdf(id: string, lang: Lang = 'en'): Promise<{ buffer: Buffer; fileName: string }> {
    const r = await this.fees.receipt(id);
    const t = L[lang];
    const [school, user] = await Promise.all([
      this.school(lang),
      r.receivedById ? this.prisma.user.findFirst({ where: { id: r.receivedById }, select: { fullName: true, signatureKey: true } }) : null,
    ]);
    const signature = await this.image(user?.signatureKey);
    const n = (v: number | string) => (lang === 'bn' ? bnDigits(String(v)) : String(v));
    const e = r.enrollment;
    const copy = (tag: string) => `<div class="copy">
      ${this.header(school, tag)}
      <div class="title"><span>${esc(t.receipt)}</span></div>
      <table class="info">
        <tr><td class="k">${t.no}</td><td><b>${esc(r.receiptNo)}</b></td><td class="k">${t.date}</td><td>${this.dmy(r.date, lang)}</td></tr>
        <tr><td class="k">${t.id}</td><td>${esc(r.student?.studentCode ?? '')}</td><td class="k">${t.year}</td><td>${esc(e ? n(e.year) : '')}</td></tr>
        <tr><td class="k">${t.name}</td><td colspan="3"><b>${esc((lang === 'bn' && r.student?.nameBn) || r.student?.name || '')}</b></td></tr>
        <tr><td class="k">${t.cls}</td><td>${esc(e ? (lang === 'bn' && e.classBn) || e.class : '')}${e?.group ? ` (${esc(e.group)})` : ''}</td><td class="k">${t.section} / ${t.roll}</td><td>${esc(e ? `${e.section} / ${n(e.roll)}` : '')}</td></tr>
      </table>
      <table class="items">
        <tr><th style="width:10mm">${t.sl}</th><th>${t.particulars}</th><th class="num" style="width:32mm">${t.amount}</th></tr>
        ${r.items.map((i, k) => `<tr><td>${n(k + 1)}</td><td>${esc(i.label)}</td><td class="num">${this.money(i.amount, lang)}</td></tr>`).join('')}
        <tr class="total"><td></td><td>${t.total}</td><td class="num">${this.money(r.total, lang)}</td></tr>
      </table>
      <div class="words"><b>${t.inWords}:</b> ${esc(lang === 'bn' ? takaInWordsBn(r.total) : takaInWords(r.total))}</div>
      <div class="words"><b>${t.method}:</b> ${esc(t.methods[r.method as keyof typeof t.methods] ?? r.method)}${r.reference ? ` (${t.ref}: ${esc(r.reference)})` : ''}${r.note ? ` · ${esc(r.note)}` : ''}</div>
      <div class="foot"><div style="color:#666;font-size:7.5pt">${esc(r.voucher?.voucherNo ?? '')}</div>
        <div class="sign">${signature ? `<img src="${signature}" alt="">` : '<div style="height:10mm"></div>'}<div class="line">${t.receivedBy}${r.receivedBy ? `: ${esc(r.receivedBy)}` : ''}</div></div></div>
      ${r.status === 'CANCELLED' ? `<div class="void">${t.cancelled}</div>` : ''}
    </div>`;
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(r.receiptNo)}</title><style>${CSS}</style></head><body>
      ${copy(t.studentCopy)}<div class="cut">✂</div>${copy(t.officeCopy)}</body></html>`;
    const buffer = await this.pdf.render(html, { margin: '8mm' });
    return { buffer, fileName: `receipt-${r.receiptNo}.pdf` };
  }

  /**
   * The due report on A4: totals by fee head and by class, then each class and section with its
   * students. `detailed` lists every unpaid item with its amount under the student.
   */
  async duesPdf(d: DueReport, lang: Lang = 'en', detailed = false, scope = ''): Promise<{ buffer: Buffer; fileName: string }> {
    const t = DUE_L[lang];
    const school = await this.school(lang);
    const n = (v: string | number) => (lang === 'bn' ? bnDigits(String(v)) : String(v));
    const m = (v: number) => this.money(v, lang);
    const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
    const groups = new Map<string, DueReport['rows']>();
    for (const r of d.rows) {
      const key = `${r.classNo}|${r.class}|${r.section}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const cls = (r: { class: string; classBn?: string | null }) => esc((lang === 'bn' && r.classBn) || r.class);
    const sections = [...groups.values()]
      .map((rows) => {
        const first = rows[0];
        const sub = rows.reduce((s2, r) => s2 + Math.round(r.due * 100), 0) / 100;
        return `<h3>${cls(first)} · ${t.section} ${esc(first.section)} <span>(${n(rows.length)} ${t.students}, ${t.tk} ${m(sub)})</span></h3>
        <table><tr><th style="width:8mm">${t.sl}</th><th style="width:20mm">${t.id}</th><th>${t.name}</th><th style="width:11mm">${t.roll}</th><th style="width:25mm">${t.mobile}</th>
          <th>${detailed ? t.items : t.from}</th><th class="num" style="width:24mm">${t.due}</th></tr>
        ${rows
          .map(
            (r, i) => `<tr><td class="c">${n(i + 1)}</td><td>${esc(r.studentCode)}</td><td>${esc(r.name)}${r.fatherName ? `<div class="sub">${t.father}: ${esc(r.fatherName)}</div>` : ''}</td>
            <td class="c">${n(r.roll)}</td><td>${esc(r.mobile ?? '')}</td>
            <td>${
              detailed
                ? `<table class="lines">${r.lines.map((l) => `<tr><td>${esc(l.label)}</td><td class="num">${m(l.due)}</td></tr>`).join('')}</table>`
                : `${r.dueFrom ? this.dmy(r.dueFrom, lang) : ''} <span class="sub">(${n(r.lines.length)} ${t.itemsShort})</span>`
            }</td>
            <td class="num"><b>${m(r.due)}</b></td></tr>`,
          )
          .join('')}
        <tr class="tot"><td colspan="6">${t.subtotal}</td><td class="num">${m(sub)}</td></tr></table>`;
      })
      .join('');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(t.title)}</title><style>${CSS}${DUE_CSS}</style></head><body>
      ${this.header(school, t.title)}
      <h2>${esc(t.title)}</h2>
      <div class="meta">${t.year}: ${esc(n(d.year))} · ${t.asOf}: ${this.dmy(d.asOf, lang)}${scope ? ` · ${esc(scope)}` : ''} · ${t.printed}: ${this.dmy(today, lang)}</div>
      <div class="cards"><div><b>${n(d.students)}</b><span>${t.students}</span></div><div><b>${t.tk} ${m(d.total)}</b><span>${t.totalDue}</span></div></div>
      ${
        d.rows.length
          ? `<div class="two">
          <table><tr><th>${t.head}</th><th class="num">${t.due}</th></tr>${d.byHead.map((h) => `<tr><td>${esc(h.feeHead)}</td><td class="num">${m(h.amount)}</td></tr>`).join('')}
            <tr class="tot"><td>${t.total}</td><td class="num">${m(d.total)}</td></tr></table>
          <table><tr><th>${t.cls}</th><th class="c">${t.students}</th><th class="num">${t.due}</th></tr>${d.byClass.map((c) => `<tr><td>${cls(c)}</td><td class="c">${n(c.students)}</td><td class="num">${m(c.due)}</td></tr>`).join('')}
            <tr class="tot"><td>${t.total}</td><td class="c">${n(d.students)}</td><td class="num">${m(d.total)}</td></tr></table>
        </div>${sections}
        <table style="margin-top:4mm"><tr class="tot"><td>${t.grand}</td><td class="num" style="width:40mm">${t.tk} ${m(d.total)}</td></tr></table>`
          : `<p class="c">${t.none}</p>`
      }
      <div class="vfoot"><div class="sign"><div class="line">${t.accountant}</div></div><div class="sign"><div class="line">${t.headTeacher}${school.headName ? `: ${esc(school.headName)}` : ''}</div></div></div>
    </body></html>`;
    const buffer = await this.pdf.render(html, { footer: `${school.name} · ${t.title} · ${this.dmy(d.asOf, lang)}` });
    return { buffer, fileName: `fee-dues-${d.asOf}.pdf` };
  }

  async voucherPdf(id: string, lang: Lang = 'en'): Promise<{ buffer: Buffer; fileName: string }> {
    const v = await this.accounts.getVoucher(id);
    const t = L[lang];
    const school = await this.school(lang);
    const dr = v.lines.reduce((s, l) => s + l.debit, 0);
    const cr = v.lines.reduce((s, l) => s + l.credit, 0);
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(v.voucherNo)}</title><style>${CSS}</style></head><body>
      <div class="voucher">
        ${this.header(school, v.voucherNo)}
        <div class="title"><span>${esc(t.voucher[v.type])}</span></div>
        <table class="info">
          <tr><td class="k">${t.voucherNo}</td><td><b>${esc(v.voucherNo)}</b></td><td class="k">${t.date}</td><td>${this.dmy(v.date, lang)}</td></tr>
          ${v.party ? `<tr><td class="k">${v.type === 'RECEIPT' ? t.receivedFrom : t.paidTo}</td><td colspan="3">${esc(v.party)}</td></tr>` : ''}
        </table>
        <table class="items">
          <tr><th style="width:18mm">${t.code}</th><th>${t.account}</th><th class="num" style="width:32mm">${t.debit}</th><th class="num" style="width:32mm">${t.credit}</th></tr>
          ${v.lines
            .map(
              (l) => `<tr><td>${esc(l.ledger.code)}</td><td>${esc((lang === 'bn' && l.ledger.nameBn) || l.ledger.name)}${l.note ? `<div style="font-size:8pt;color:#555">${esc(l.note)}</div>` : ''}</td>
              <td class="num">${l.debit ? this.money(l.debit, lang) : ''}</td><td class="num">${l.credit ? this.money(l.credit, lang) : ''}</td></tr>`,
            )
            .join('')}
          <tr class="total"><td></td><td>${t.total}</td><td class="num">${this.money(dr, lang)}</td><td class="num">${this.money(cr, lang)}</td></tr>
        </table>
        <div class="words"><b>${t.inWords}:</b> ${esc(lang === 'bn' ? takaInWordsBn(v.amount) : takaInWords(v.amount))}</div>
        ${v.narration ? `<div class="words"><b>${t.narration}:</b> ${esc(v.narration)}</div>` : ''}
        <div class="vfoot">
          <div class="sign"><div class="line">${t.preparedBy}${v.createdBy ? `: ${esc(v.createdBy)}` : ''}</div></div>
          <div class="sign"><div class="line">${t.checkedBy}</div></div>
          <div class="sign"><div class="line">${t.approvedBy}${school.headName ? `: ${esc(school.headName)}` : ''}</div></div>
        </div>
        ${v.status === 'CANCELLED' ? `<div class="void">${t.cancelled}</div>` : ''}
      </div></body></html>`;
    const buffer = await this.pdf.render(html, { margin: '10mm' });
    return { buffer, fileName: `voucher-${v.voucherNo}.pdf` };
  }
}
