import { Injectable, NotFoundException } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { buildWorkbook } from '../../../common/excel/excel';
import { esc } from '../../../common/pdf/html';
import { PdfService } from '../../../common/pdf/pdf.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { StorageService } from '../../../common/storage/storage.service';

export interface FeeExemptQuery {
  academicYearId?: string;
  categoryId?: string;
  classId?: string;
  sectionId?: string;
}

type Lang = 'en' | 'bn';

const L = {
  en: {
    title: 'Full Free and Sponsored Students',
    year: 'Academic year',
    printed: 'Printed',
    summary: 'Summary',
    category: 'Category',
    total: 'Total',
    sl: 'SL',
    id: 'Student ID',
    name: 'Name',
    father: "Father's name",
    cls: 'Class',
    section: 'Section',
    roll: 'Roll',
    mobile: 'Mobile',
    none: 'No Full Free or Sponsored students.',
    head: 'Head Teacher',
    students: 'students',
  },
  bn: {
    title: 'সম্পূর্ণ বিনা বেতন ও স্পন্সরকৃত শিক্ষার্থী',
    year: 'শিক্ষাবর্ষ',
    printed: 'মুদ্রণ',
    summary: 'সারসংক্ষেপ',
    category: 'ক্যাটাগরি',
    total: 'মোট',
    sl: 'ক্রম',
    id: 'আইডি',
    name: 'নাম',
    father: 'পিতার নাম',
    cls: 'শ্রেণি',
    section: 'শাখা',
    roll: 'রোল',
    mobile: 'মোবাইল',
    none: 'কোনো বিনা বেতন বা স্পন্সরকৃত শিক্ষার্থী নেই।',
    head: 'প্রধান শিক্ষক',
    students: 'জন',
  },
} as const;

const CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Noto Sans Bengali', 'Noto Sans', 'Segoe UI', Arial, sans-serif; color: #111; font-size: 9.5pt; }
  .head { display: flex; align-items: center; gap: 4mm; border-bottom: 2px solid #0f766e; padding-bottom: 2mm; margin-bottom: 3mm; }
  .head img { width: 16mm; height: 16mm; object-fit: contain; }
  .school { flex: 1; text-align: center; }
  .school h1 { margin: 0; font-size: 16pt; color: #0f766e; }
  .school div { font-size: 8.5pt; color: #444; }
  h2 { text-align: center; margin: 1mm 0 1mm; font-size: 13pt; }
  .meta { text-align: center; color: #555; font-size: 8.5pt; margin-bottom: 4mm; }
  h3 { margin: 5mm 0 1.5mm; font-size: 11pt; color: #0f766e; }
  table { width: 100%; border-collapse: collapse; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid #999; padding: 1mm 1.5mm; }
  th { background: #e6f2f1; font-weight: 700; }
  .num { text-align: right; }
  .c { text-align: center; }
  .tot td { font-weight: 700; background: #f5f5f5; }
  .summary { width: auto; min-width: 60%; }
  .sign { margin-top: 18mm; display: flex; justify-content: flex-end; }
  .sign div { text-align: center; min-width: 55mm; }
  .sign img { height: 12mm; max-width: 45mm; object-fit: contain; display: block; margin: 0 auto; }
  .sign .line { border-top: 1px solid #333; padding-top: 1mm; }
`;

/**
 * Students in fee-exempt categories (Full Free, Sponsored): numbers for the dashboard, and the
 * list as a printable PDF or Excel file.
 */
@Injectable()
export class FeeExemptReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: PdfService,
    private readonly storage: StorageService,
  ) {}

  private get db() {
    return this.prisma.db;
  }

  private async year(id?: string) {
    const y = id ? await this.db.academicYear.findFirst({ where: { id } }) : await this.db.academicYear.findFirst({ where: { isCurrent: true } });
    if (!y && id) throw new NotFoundException('Academic year not found');
    return y;
  }

  /** The list, sorted by category, class, section and roll, with totals by category and class. */
  async data(q: FeeExemptQuery) {
    const year = await this.year(q.academicYearId);
    const categories = await this.db.studentCategory.findMany({ where: { feeExempt: true }, orderBy: [{ serial: 'asc' }, { name: 'asc' }], select: { id: true, name: true, nameBn: true } });
    if (!year) return { year: null, categories: [], byClass: [], total: 0, rows: [] };
    const rows = await this.db.studentEnrollment.findMany({
      where: {
        academicYearId: year.id,
        categoryId: q.categoryId ? q.categoryId : { in: categories.map((c) => c.id) },
        ...(q.classId ? { classId: q.classId } : {}),
        ...(q.sectionId ? { sectionId: q.sectionId } : {}),
        student: { deletedAt: null, isActive: true },
        status: { in: ['ACTIVE', 'PROMOTED'] },
      },
      select: {
        roll: true,
        categoryId: true,
        student: { select: { id: true, studentCode: true, name: true, nameBn: true, fatherName: true, mobile: true, guardianMobile: true, gender: true } },
        class: { select: { id: true, name: true, nameBn: true, numericValue: true } },
        section: { select: { name: true } },
        shift: { select: { name: true } },
        group: { select: { name: true } },
      },
      orderBy: [{ class: { numericValue: 'asc' } }, { section: { name: 'asc' } }, { roll: 'asc' }],
    });
    const catById = new Map(categories.map((c) => [c.id, c]));
    const list = rows
      .filter((r) => r.categoryId && catById.has(r.categoryId))
      .map((r) => ({
        studentId: r.student.id,
        studentCode: r.student.studentCode,
        name: r.student.name,
        nameBn: r.student.nameBn,
        fatherName: r.student.fatherName,
        mobile: r.student.guardianMobile || r.student.mobile,
        gender: r.student.gender,
        categoryId: r.categoryId!,
        category: catById.get(r.categoryId!)!.name,
        categoryBn: catById.get(r.categoryId!)!.nameBn,
        classId: r.class.id,
        class: r.class.name,
        classBn: r.class.nameBn,
        classNo: r.class.numericValue,
        section: r.section.name,
        shift: r.shift.name,
        group: r.group?.name ?? null,
        roll: r.roll,
      }));
    const classMap = new Map<string, { classId: string; class: string; classBn: string | null; classNo: number; counts: Record<string, number>; total: number }>();
    for (const r of list) {
      const c = classMap.get(r.classId) ?? { classId: r.classId, class: r.class, classBn: r.classBn, classNo: r.classNo, counts: {}, total: 0 };
      c.counts[r.categoryId] = (c.counts[r.categoryId] ?? 0) + 1;
      c.total++;
      classMap.set(r.classId, c);
    }
    return {
      year: { id: year.id, name: year.name },
      categories: categories.map((c) => ({ ...c, count: list.filter((r) => r.categoryId === c.id).length })),
      byClass: [...classMap.values()].sort((a, b) => a.classNo - b.classNo),
      total: list.length,
      rows: list,
    };
  }

  /** Counts for the dashboard: this year's Full Free and Sponsored students, by category and class. */
  async dashboard() {
    const d = await this.data({});
    return {
      total: d.total,
      categories: d.categories.map((c) => ({ id: c.id, name: c.name, nameBn: c.nameBn, count: c.count })),
      byClass: d.byClass.map((c) => ({ className: c.class, classNameBn: c.classBn, total: c.total, counts: c.counts })),
    };
  }

  private async image(key?: string | null): Promise<string | null> {
    if (!key) return null;
    try {
      const buf = await readFile(this.storage.resolve(key));
      const ext = key.split('.').pop()?.toLowerCase();
      return `data:${ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  async pdfFile(q: FeeExemptQuery, lang: Lang = 'en'): Promise<{ buffer: Buffer; fileName: string }> {
    const d = await this.data(q);
    const t = L[lang];
    const inst = await this.db.institute.findFirst({ select: { name: true, nameBn: true, address: true, phone: true, logoKey: true, headTeacherName: true, headSignatureKey: true } });
    const [logo, sign] = await Promise.all([this.image(inst?.logoKey), this.image(inst?.headSignatureKey)]);
    const bn = (s: string | number) => (lang === 'bn' ? String(s).replace(/\d/g, (x) => '০১২৩৪৫৬৭৮৯'[Number(x)]) : String(s));
    const cat = (c: { name: string; nameBn: string | null }) => esc((lang === 'bn' && c.nameBn) || c.name);
    const now = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10).split('-').reverse().join('/');

    const summary = `<table class="summary"><tr><th>${t.cls}</th>${d.categories.map((c) => `<th class="c">${cat(c)}</th>`).join('')}<th class="c">${t.total}</th></tr>
      ${d.byClass.map((c) => `<tr><td>${esc((lang === 'bn' && c.classBn) || c.class)}</td>${d.categories.map((k) => `<td class="c">${bn(c.counts[k.id] ?? 0)}</td>`).join('')}<td class="c"><b>${bn(c.total)}</b></td></tr>`).join('')}
      <tr class="tot"><td>${t.total}</td>${d.categories.map((k) => `<td class="c">${bn(k.count)}</td>`).join('')}<td class="c">${bn(d.total)}</td></tr></table>`;

    const lists = d.categories
      .filter((c) => c.count > 0)
      .map((c) => {
        const rows = d.rows.filter((r) => r.categoryId === c.id);
        return `<h3>${cat(c)} (${bn(rows.length)} ${t.students})</h3>
          <table><tr><th style="width:9mm">${t.sl}</th><th style="width:22mm">${t.id}</th><th>${t.name}</th><th>${t.father}</th><th style="width:20mm">${t.cls}</th><th style="width:16mm">${t.section}</th><th style="width:11mm">${t.roll}</th><th style="width:26mm">${t.mobile}</th></tr>
          ${rows
            .map(
              (r, i) => `<tr><td class="c">${bn(i + 1)}</td><td>${esc(r.studentCode)}</td><td>${esc((lang === 'bn' && r.nameBn) || r.name)}</td><td>${esc(r.fatherName ?? '')}</td>
              <td>${esc((lang === 'bn' && r.classBn) || r.class)}${r.group ? ` (${esc(r.group)})` : ''}</td><td>${esc(r.section)}</td><td class="c">${bn(r.roll)}</td><td>${esc(r.mobile ?? '')}</td></tr>`,
            )
            .join('')}</table>`;
      })
      .join('');

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(t.title)}</title><style>${CSS}</style></head><body>
      <div class="head">${logo ? `<img src="${logo}" alt="">` : '<div style="width:16mm"></div>'}
        <div class="school"><h1>${esc((lang === 'bn' && inst?.nameBn) || inst?.name || '')}</h1><div>${esc(inst?.address ?? '')}${inst?.phone ? ` · ${esc(inst.phone)}` : ''}</div></div>
        <div style="width:16mm"></div></div>
      <h2>${esc(t.title)}</h2>
      <div class="meta">${t.year}: ${esc(bn(d.year?.name ?? ''))} · ${t.total}: ${bn(d.total)} ${t.students} · ${t.printed}: ${bn(now)}</div>
      ${d.total ? `<h3>${t.summary}</h3>${summary}${lists}` : `<p class="c">${t.none}</p>`}
      <div class="sign"><div>${sign ? `<img src="${sign}" alt="">` : '<div style="height:12mm"></div>'}<div class="line">${t.head}${inst?.headTeacherName ? `<br>${esc(inst.headTeacherName)}` : ''}</div></div></div>
    </body></html>`;
    const buffer = await this.pdf.render(html, { footer: `${(lang === 'bn' && inst?.nameBn) || inst?.name || ''} · ${t.title}` });
    return { buffer, fileName: `free-students-${d.year?.name ?? ''}.pdf` };
  }

  async excelFile(q: FeeExemptQuery): Promise<{ buffer: Buffer; fileName: string }> {
    const d = await this.data(q);
    type Row = (typeof d.rows)[number];
    const buffer = await buildWorkbook(
      'Free students',
      [
        { header: 'Category', width: 14, value: (r: Row) => r.category },
        { header: 'Student ID', width: 13, value: (r: Row) => r.studentCode },
        { header: 'Name', width: 26, value: (r: Row) => r.name },
        { header: "Father's name", width: 24, value: (r: Row) => r.fatherName },
        { header: 'Class', width: 12, value: (r: Row) => r.class },
        { header: 'Group', width: 12, value: (r: Row) => r.group },
        { header: 'Section', width: 10, value: (r: Row) => r.section },
        { header: 'Roll', width: 7, value: (r: Row) => r.roll },
        { header: 'Mobile', width: 14, value: (r: Row) => r.mobile },
      ],
      d.rows,
      { title: `Full Free and Sponsored students, ${d.year?.name ?? ''}: ${d.total}` },
    );
    return { buffer, fileName: `free-students-${d.year?.name ?? ''}.xlsx` };
  }
}
