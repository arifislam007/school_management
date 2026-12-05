import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ID_CARD_MAX, type IdCardColor, type IdCardOptions, type IdCardTemplate, type idCardExportSchema } from '@school/shared';
import { readFile } from 'node:fs/promises';
import type { z } from 'zod';
import { esc } from '../../../common/pdf/html';
import { PdfService } from '../../../common/pdf/pdf.service';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { StorageService } from '../../../common/storage/storage.service';
import { JobRegistry } from '../../jobs/job-registry';
import { LIST_ORDER, StudentsService } from './students.service';

export const STUDENT_ID_CARD_JOB = 'students.idcards';
export type IdCardExport = z.output<typeof idCardExportSchema>;

const COLORS: Record<IdCardColor, { main: string; dark: string; light: string }> = {
  teal: { main: '#0f766e', dark: '#134e4a', light: '#ccfbf1' },
  blue: { main: '#1d4ed8', dark: '#1e3a8a', light: '#dbeafe' },
  green: { main: '#15803d', dark: '#14532d', light: '#dcfce7' },
  maroon: { main: '#9f1239', dark: '#4c0519', light: '#ffe4e6' },
  purple: { main: '#6d28d9', dark: '#3b0764', light: '#ede9fe' },
  orange: { main: '#c2410c', dark: '#7c2d12', light: '#ffedd5' },
};

/** Landscape designs are 85.6 × 54 mm (bank-card size), portrait ones 54 × 85.6 mm. */
const PORTRAIT: Record<IdCardTemplate, boolean> = { classic: false, minimal: false, modern: true, elegant: true };

const LABELS = {
  en: {
    title: 'STUDENT ID CARD', name: 'Name', id: 'ID', cls: 'Class', section: 'Section', roll: 'Roll', group: 'Group', shift: 'Shift',
    session: 'Session', blood: 'Blood', dob: 'Date of birth', father: 'Father', mother: 'Mother', guardianMobile: 'Guardian mobile',
    address: 'Address', validUntil: 'Valid until', head: 'Head teacher', phone: 'Phone',
    found: 'If found, please return this card to:', rules: ['This card is not transferable.', 'Carry it every day at school.', 'Report a lost card to the office at once.'],
  },
  bn: {
    title: 'শিক্ষার্থী পরিচয়পত্র', name: 'নাম', id: 'আইডি', cls: 'শ্রেণি', section: 'শাখা', roll: 'রোল', group: 'বিভাগ', shift: 'শিফট',
    session: 'শিক্ষাবর্ষ', blood: 'রক্তের গ্রুপ', dob: 'জন্ম তারিখ', father: 'পিতা', mother: 'মাতা', guardianMobile: 'অভিভাবকের মোবাইল',
    address: 'ঠিকানা', validUntil: 'মেয়াদ', head: 'প্রধান শিক্ষক', phone: 'ফোন',
    found: 'কার্ডটি পাওয়া গেলে অনুগ্রহ করে এই ঠিকানায় ফেরত দিন:', rules: ['এই কার্ড হস্তান্তরযোগ্য নয়।', 'প্রতিদিন বিদ্যালয়ে কার্ডটি সঙ্গে রাখুন।', 'কার্ড হারালে দ্রুত অফিসে জানান।'],
  },
} as const;
type L = (typeof LABELS)['en' | 'bn'];

const include = {
  student: true,
  academicYear: { select: { name: true, endDate: true } },
  class: { select: { name: true, nameBn: true } },
  shift: { select: { name: true, nameBn: true } },
  section: { select: { name: true } },
  group: { select: { name: true, nameBn: true } },
} satisfies Prisma.StudentEnrollmentInclude;
type Enrollment = Prisma.StudentEnrollmentGetPayload<{ include: typeof include }>;

interface School {
  name: string;
  address: string;
  phone: string;
  /** Email and website, for the strip at the bottom of the back side. */
  web: string;
  logo: string | null;
  headSign: string | null;
  headName: string;
}

interface Card {
  front: string;
  back: string;
}

const CSS = `
  @page { size: A4; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Noto Sans', 'Noto Sans Bengali', 'Nirmala UI', 'Vrinda', Arial, sans-serif; color: #111; }
  /* The padding keeps each card's dotted cut line on its own page. */
  .sheet { display: grid; justify-content: center; align-content: start; padding: 1mm 0; page-break-after: always; }
  .sheet:last-child { page-break-after: auto; }
  .sheet.land { grid-template-columns: repeat(2, 85.6mm); grid-auto-rows: 54mm; column-gap: 8mm; row-gap: 2.5mm; }
  .sheet.port { grid-template-columns: repeat(3, 54mm); grid-auto-rows: 85.6mm; column-gap: 6mm; row-gap: 4mm; }
  .card { position: relative; overflow: hidden; border-radius: 3mm; background: #fff; font-size: 6.6pt; line-height: 1.25;
          outline: 0.2mm dashed #c4c4c4; outline-offset: 0.7mm; }
  .land .card { width: 85.6mm; height: 54mm; }
  .port .card { width: 54mm; height: 85.6mm; }
  .blank { outline: none; }
  .logo { object-fit: contain; background: #fff; border-radius: 50%; }
  .photo { overflow: hidden; background: #f3f4f6; display: flex; align-items: center; justify-content: center; color: #9ca3af; font-weight: 700; }
  .photo img { width: 100%; height: 100%; object-fit: cover; }
  .info { border-collapse: collapse; width: 100%; }
  .info td { padding: 0.25mm 0; vertical-align: top; }
  .info td.k { color: #555; white-space: nowrap; padding-right: 2mm; width: 1%; }
  .info td.v { font-weight: 600; }
  .nm { font-weight: 800; font-size: 8.6pt; line-height: 1.15; }
  .idp { display: inline-block; color: #fff; font-weight: 700; border-radius: 2mm; padding: 0.3mm 2mm; font-size: 7pt; letter-spacing: .2px; }
  .sg { text-align: center; font-size: 5.6pt; color: #333; }
  .sg .pic { height: 6mm; display: flex; align-items: flex-end; justify-content: center; }
  .sg .pic img { max-height: 100%; max-width: 22mm; object-fit: contain; }
  .sg .ln { border-top: 0.25mm solid #444; padding-top: 0.3mm; min-width: 18mm; }

  /* classic: colour header, photo left */
  .cl-top { display: flex; align-items: center; gap: 2mm; padding: 1.8mm 2.5mm; color: #fff; height: 12.5mm; }
  .cl-top .logo { width: 9mm; height: 9mm; padding: 0.4mm; }
  .cl-school { font-weight: 800; font-size: 8.4pt; line-height: 1.1; }
  .cl-addr { font-size: 5.4pt; opacity: .9; }
  .cl-badge { text-align: center; font-weight: 800; font-size: 6.2pt; letter-spacing: 1.2px; padding: 0.5mm 0; }
  .cl-body { display: flex; gap: 2.5mm; padding: 1.5mm 2.5mm 0; }
  .cl-body .photo { width: 19mm; height: 23mm; border-radius: 1.5mm; border: 0.5mm solid; flex: none; }
  .cl-body .main { flex: 1; min-width: 0; }
  .cl-foot { position: absolute; left: 0; right: 0; bottom: 0; height: 3.6mm; color: #fff; font-size: 5.6pt; padding: 0 2.5mm; display: flex; align-items: center; }
  .cl-sg { position: absolute; right: 2.5mm; bottom: 4.2mm; }
  .cl-id { position: absolute; left: 2.5mm; bottom: 4.6mm; width: 19mm; text-align: center; }
  .cl-id .idp { padding: 0.3mm 1mm; font-size: 6.4pt; }

  /* modern: angled header, round photo */
  .mo-top { position: absolute; left: 0; right: 0; top: 0; height: 31mm; clip-path: polygon(0 0, 100% 0, 100% 70%, 0 100%); color: #fff; text-align: center; padding: 2.2mm 2mm 0; }
  .mo-top .logo { width: 8.5mm; height: 8.5mm; padding: 0.4mm; }
  .mo-school { font-weight: 800; font-size: 7.2pt; line-height: 1.1; margin-top: 0.6mm; }
  .mo-photo { position: absolute; top: 19.5mm; left: 50%; transform: translateX(-50%); width: 23mm; height: 23mm; border-radius: 50%; border: 0.9mm solid #fff; box-shadow: 0 0 0 0.35mm; }
  .mo-main { position: absolute; top: 44mm; left: 3mm; right: 3mm; text-align: center; }
  .mo-main .idp { margin: 0.8mm 0 1.2mm; }
  .mo-main .info, .el-in .info { width: auto; margin: 0 auto; text-align: left; }
  .mo-sg { position: absolute; right: 3mm; bottom: 5.3mm; }
  .mo-valid { position: absolute; left: 3mm; bottom: 5.6mm; font-size: 5.6pt; color: #444; }
  .mo-foot { position: absolute; left: 0; right: 0; bottom: 0; height: 4.4mm; color: #fff; text-align: center; font-weight: 800; font-size: 6pt; letter-spacing: 1px; line-height: 4.4mm; }

  /* minimal: white, thin frame, ink-friendly */
  .mi { border: 0.5mm solid; padding: 2mm 2.5mm; }
  .mi-top { display: flex; align-items: center; gap: 1.8mm; padding-bottom: 1.2mm; border-bottom: 0.3mm solid; }
  .mi-top .logo { width: 7.5mm; height: 7.5mm; }
  .mi-school { flex: 1; font-weight: 800; font-size: 7.8pt; line-height: 1.1; }
  .mi-tag { font-size: 5.4pt; font-weight: 700; letter-spacing: .8px; text-align: right; }
  .mi-body { display: flex; gap: 2.5mm; margin-top: 1.5mm; }
  .mi-body .main { flex: 1; min-width: 0; }
  .mi-body .photo { width: 18mm; height: 22mm; border: 0.3mm solid #999; flex: none; }
  .mi-id { font-weight: 800; font-size: 7.6pt; margin: 0.4mm 0 0.6mm; }
  .mi-valid { position: absolute; left: 2.5mm; bottom: 2mm; font-size: 5.6pt; color: #444; }
  .mi-sg { position: absolute; right: 2.5mm; bottom: 1.6mm; }

  /* elegant: side stripe, framed photo */
  .el-side { position: absolute; left: 0; top: 0; bottom: 0; width: 7.5mm; color: #fff; display: flex; align-items: center; justify-content: center; }
  /* Rotated normal text: vertical writing mode would break joined Bangla letters apart. */
  .el-side span { display: inline-block; transform: rotate(-90deg); font-weight: 800; letter-spacing: 1.5px; font-size: 6.4pt; white-space: nowrap; }
  .el-in { position: absolute; left: 7.5mm; right: 0; top: 0; bottom: 0; padding: 2.4mm 2.5mm 0; text-align: center; }
  .el-in .logo { width: 8mm; height: 8mm; }
  .el-school { font-weight: 800; font-size: 7pt; line-height: 1.1; margin-top: 0.5mm; }
  .el-addr { font-size: 5pt; color: #555; }
  .el-photo { width: 21mm; height: 25mm; margin: 1.8mm auto 1.2mm; border-radius: 1.5mm; border: 0.6mm solid; }
  .el-in .idp { margin: 0.6mm 0 1mm; }
  .el-sg { position: absolute; right: 2.5mm; bottom: 2mm; }
  .el-valid { position: absolute; left: 10mm; bottom: 2.3mm; font-size: 5.4pt; color: #444; }

  /* back side */
  .bk-top { color: #fff; text-align: center; font-weight: 700; font-size: 5.8pt; padding: 1mm 2mm; }
  .bk { padding: 1.5mm 2.5mm 0; }
  .bk-return { margin-top: 1.2mm; border: 0.3mm solid; border-radius: 1.5mm; padding: 0.8mm 1.5mm; text-align: center; line-height: 1.2; }
  .bk-return .q { font-weight: 700; font-size: 5.8pt; }
  .bk-school { font-weight: 800; font-size: 7pt; }
  .bk-addr { font-size: 5.8pt; color: #222; }
  .bk .info { font-size: 6pt; }
  .bk ul { margin: 1mm 0 0; padding-left: 3mm; font-size: 5.4pt; color: #333; }
  .port .bk { padding-top: 3mm; }
  .port .bk-return { margin-top: 2.5mm; padding: 1.5mm; }
  .port .bk-return .q { font-size: 6.4pt; margin-bottom: 0.5mm; }
  .port .bk-school { font-size: 8pt; }
  .port .bk-addr { font-size: 6.4pt; }
  .port .bk .info { font-size: 6.8pt; }
  .port .bk .info td { padding-top: 0.5mm; padding-bottom: 0.5mm; }
  .port .bk ul { font-size: 6pt; margin-top: 2.5mm; }
  .port .bk li { margin-bottom: 0.6mm; }
  .bk-foot { position: absolute; left: 0; right: 0; bottom: 0; height: 3.4mm; color: #fff; text-align: center; font-size: 5.4pt; line-height: 3.4mm; }
`;

@Injectable()
export class IdCardService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: PdfService,
    private readonly storage: StorageService,
    private readonly students: StudentsService,
    private readonly registry: JobRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(STUDENT_ID_CARD_JOB, async (job, ctx) => {
      const out = await this.forExport(job.payload as unknown as IdCardExport, (p) => ctx.progress(p));
      return { result: { cards: out.count }, file: { buffer: out.buffer, name: out.fileName, extension: 'pdf' } };
    });
  }

  private get db() {
    return this.prisma.db;
  }

  /** One student's card, from the current year's enrollment (or the latest one). */
  async forStudent(studentId: string, opts: IdCardOptions) {
    const year = await this.students.currentYear().catch(() => null);
    const enrollment =
      (year && (await this.db.studentEnrollment.findFirst({ where: { studentId, academicYearId: year.id, student: { deletedAt: null } }, include }))) ??
      (await this.db.studentEnrollment.findFirst({ where: { studentId, student: { deletedAt: null } }, include, orderBy: { academicYear: { serial: 'desc' } } }));
    if (!enrollment) throw new NotFoundException('Student not found or not enrolled in any year');
    return this.render([enrollment], opts, enrollment.student.studentCode);
  }

  /** Cards for chosen students, or for everyone the student list shows with these filters. */
  async forExport(input: IdCardExport, progress?: (percent: number) => Promise<void>) {
    const filters = input.filters ?? {};
    const where = await this.check(input);
    const rows = await this.db.studentEnrollment.findMany({ where, include, orderBy: LIST_ORDER });
    await progress?.(20);
    const first = rows[0];
    const scope = input.studentIds?.length
      ? rows.length === 1 ? first.student.studentCode : `${rows.length}-students`
      : [first.class.name, filters.sectionId ? `${first.shift.name}-${first.section.name}` : ''].filter(Boolean).join('-');
    return this.render(rows, input, scope, progress);
  }

  /** The enrollments for this choice; refuses an empty or too large one. */
  async check(input: IdCardExport): Promise<Prisma.StudentEnrollmentWhereInput> {
    const filters = input.filters ?? {};
    let where: Prisma.StudentEnrollmentWhereInput;
    if (input.studentIds?.length) {
      const academicYearId = filters.academicYearId ?? (await this.students.currentYear()).id;
      where = { academicYearId, studentId: { in: input.studentIds }, student: { deletedAt: null } };
    } else {
      where = await this.students.listWhere(filters);
    }
    const count = await this.db.studentEnrollment.count({ where });
    if (!count) throw new BadRequestException('No students match this choice');
    if (count > ID_CARD_MAX) {
      throw new BadRequestException(`${count} students match. Make at most ${ID_CARD_MAX} cards at a time: choose a class or section.`);
    }
    return where;
  }

  // ---------------------------------------------------------------- rendering

  private async render(rows: Enrollment[], opts: IdCardOptions, scope: string, progress?: (percent: number) => Promise<void>) {
    const L = LABELS[opts.lang];
    const school = await this.school(opts.lang);
    const c = COLORS[opts.color];
    const portrait = PORTRAIT[opts.template];

    const cards: Card[] = [];
    for (const [i, e] of rows.entries()) {
      const photo = await this.image(e.student.photoKey);
      cards.push({ front: this.front(opts, L, school, e, photo), back: this.back(opts, L, school, e) });
      if (progress && i % 25 === 24) await progress(20 + (i / rows.length) * 50);
    }

    // A4 sheets: 10 landscape cards (2 × 5) or 9 portrait cards (3 × 3). For double-sided
    // printing each front sheet is followed by its back sheet, mirrored so the backs line up.
    const cols = portrait ? 3 : 2;
    const perSheet = portrait ? 9 : 10;
    const kind = portrait ? 'port' : 'land';
    const style = `--c:${c.main};--d:${c.dark};--l:${c.light}`;
    const blank = '<div class="card blank"></div>';
    const sheets: string[] = [];
    for (let i = 0; i < cards.length; i += perSheet) {
      const chunk = cards.slice(i, i + perSheet);
      const filled = Math.ceil(chunk.length / cols) * cols;
      const fronts = [...chunk.map((k) => k.front), ...Array(filled - chunk.length).fill(blank)];
      sheets.push(`<div class="sheet ${kind}" style="${style}">${fronts.join('')}</div>`);
      if (opts.backSide) {
        const backs = [...chunk.map((k) => k.back), ...Array(filled - chunk.length).fill(blank)];
        const mirrored: string[] = [];
        for (let r = 0; r < backs.length; r += cols) mirrored.push(...backs.slice(r, r + cols).reverse());
        sheets.push(`<div class="sheet ${kind}" style="${style}">${mirrored.join('')}</div>`);
      }
    }
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(L.title)}</title><style>${CSS}</style></head><body>${sheets.join('')}</body></html>`;
    const buffer = await this.pdf.render(html, { margin: '6mm' });
    await progress?.(95);
    const safe = (v: string) => v.replace(/[^\wঀ-৿-]+/g, '-').replace(/^-|-$/g, '');
    return { buffer, fileName: safe(`id-cards-${scope}`) + '.pdf', count: rows.length };
  }

  private async school(lang: 'en' | 'bn'): Promise<School> {
    const inst = await this.db.institute.findFirst({
      select: { name: true, nameBn: true, address: true, phone: true, email: true, website: true, logoKey: true, headTeacherName: true, headSignatureKey: true },
    });
    return {
      name: (lang === 'bn' && inst?.nameBn) || inst?.name || '',
      address: inst?.address ?? '',
      phone: inst?.phone ?? '',
      web: [inst?.email, inst?.website].filter(Boolean).join(' · '),
      logo: await this.image(inst?.logoKey),
      headSign: await this.image(inst?.headSignatureKey),
      headName: inst?.headTeacherName ?? '',
    };
  }

  private async image(key?: string | null): Promise<string | null> {
    if (!key) return null;
    try {
      const buf = await readFile(this.storage.resolve(key));
      const ext = key.split('.').pop()?.toLowerCase();
      const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'svg' ? 'image/svg+xml' : 'image/jpeg';
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- pieces

  private facts(opts: IdCardOptions, e: Enrollment) {
    const bn = opts.lang === 'bn';
    const s = e.student;
    const endDate = opts.validUntil ?? (e.academicYear.endDate ? e.academicYear.endDate.toISOString().slice(0, 10) : '');
    const dmy = (iso: string) => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : '');
    const addr = (s.presentAddress ?? {}) as Record<string, string | undefined>;
    return {
      name: (bn && s.nameBn) || s.name,
      code: s.studentCode,
      cls: (bn && e.class.nameBn) || e.class.name,
      section: e.section.name,
      shift: (bn && e.shift.nameBn) || e.shift.name,
      roll: String(e.roll),
      group: e.group ? (bn && e.group.nameBn) || e.group.name : '',
      session: e.academicYear.name,
      blood: s.bloodGroup ?? '',
      dob: s.dateOfBirth ? dmy(s.dateOfBirth.toISOString().slice(0, 10)) : '',
      father: s.fatherName ?? '',
      mother: s.motherName ?? '',
      guardianMobile: s.guardianMobile ?? s.mobile ?? '',
      address: [...new Set([addr.village, addr.postOffice, addr.upazila, addr.district].map((v) => v?.trim()).filter(Boolean))].join(', '),
      validUntil: dmy(endDate),
      initials: s.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase(),
    };
  }

  private table(rows: [string, string][]): string {
    return `<table class="info">${rows
      .filter(([, v]) => v)
      .map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td class="v">${esc(v)}</td></tr>`)
      .join('')}</table>`;
  }

  private photo(src: string | null, initials: string, cls: string, style = ''): string {
    return `<div class="photo ${cls}" style="${style}">${src ? `<img src="${src}" alt="">` : esc(initials)}</div>`;
  }

  private logo(school: School, cls = ''): string {
    return school.logo ? `<img class="logo ${cls}" src="${school.logo}" alt="">` : '';
  }

  private sign(L: L, school: School, cls: string): string {
    return `<div class="sg ${cls}"><div class="pic">${school.headSign ? `<img src="${school.headSign}" alt="">` : ''}</div><div class="ln">${esc(L.head)}</div></div>`;
  }

  private front(opts: IdCardOptions, L: L, school: School, e: Enrollment, photo: string | null): string {
    const f = this.facts(opts, e);
    const clsLine = `${f.cls}${f.section ? ` · ${f.section}` : ''}`;
    switch (opts.template) {
      case 'modern':
        return `<div class="card">
          <div class="mo-top" style="background:linear-gradient(135deg,var(--c),var(--d))">${this.logo(school)}<div class="mo-school">${esc(school.name)}</div></div>
          ${this.photo(photo, f.initials, 'mo-photo', 'color:var(--c)')}
          <div class="mo-main">
            <div class="nm">${esc(f.name)}</div>
            <div class="idp" style="background:var(--c)">${esc(L.id)}: ${esc(f.code)}</div>
            ${this.table([[L.cls, clsLine], [L.roll, f.roll], [L.group, f.group], [L.shift, f.shift], [L.blood, f.blood]])}
          </div>
          ${f.validUntil ? `<div class="mo-valid">${esc(L.validUntil)}: <b>${esc(f.validUntil)}</b></div>` : ''}
          ${this.sign(L, school, 'mo-sg')}
          <div class="mo-foot" style="background:var(--c)">${esc(L.title)}</div>
        </div>`;
      case 'minimal':
        return `<div class="card mi" style="border-color:var(--c)">
          <div class="mi-top" style="border-color:var(--c)">${this.logo(school)}<div class="mi-school" style="color:var(--d)">${esc(school.name)}</div><div class="mi-tag" style="color:var(--c)">${esc(L.title)}</div></div>
          <div class="mi-body">
            <div class="main">
              <div class="nm">${esc(f.name)}</div>
              <div class="mi-id" style="color:var(--c)">${esc(L.id)}: ${esc(f.code)}</div>
              ${this.table([[L.cls, f.cls], [L.section, `${f.section}${f.shift ? ` (${f.shift})` : ''}`], [L.roll, f.roll], [L.group, f.group], [L.blood, f.blood]])}
            </div>
            ${this.photo(photo, f.initials, '')}
          </div>
          ${f.validUntil ? `<div class="mi-valid">${esc(L.validUntil)}: <b>${esc(f.validUntil)}</b></div>` : ''}
          ${this.sign(L, school, 'mi-sg')}
        </div>`;
      case 'elegant':
        return `<div class="card">
          <div class="el-side" style="background:linear-gradient(180deg,var(--c),var(--d))"><span>${esc(L.title)}</span></div>
          <div class="el-in">
            ${this.logo(school)}
            <div class="el-school" style="color:var(--d)">${esc(school.name)}</div>
            ${school.address ? `<div class="el-addr">${esc(school.address)}</div>` : ''}
            ${this.photo(photo, f.initials, 'el-photo', 'border-color:var(--c)')}
            <div class="nm">${esc(f.name)}</div>
            <div class="idp" style="background:var(--c)">${esc(f.code)}</div>
            ${this.table([[L.cls, clsLine], [L.roll, f.roll], [L.group, f.group], [L.blood, f.blood]])}
          </div>
          ${f.validUntil ? `<div class="el-valid">${esc(L.validUntil)}: <b>${esc(f.validUntil)}</b></div>` : ''}
          ${this.sign(L, school, 'el-sg')}
        </div>`;
      case 'classic':
      default:
        return `<div class="card">
          <div class="cl-top" style="background:linear-gradient(90deg,var(--d),var(--c))">${this.logo(school)}
            <div><div class="cl-school">${esc(school.name)}</div>${school.address ? `<div class="cl-addr">${esc(school.address)}</div>` : ''}</div>
          </div>
          <div class="cl-badge" style="background:var(--l);color:var(--d)">${esc(L.title)}</div>
          <div class="cl-body">
            ${this.photo(photo, f.initials, '', 'border-color:var(--c)')}
            <div class="main">
              <div class="nm" style="color:var(--d)">${esc(f.name)}</div>
              ${this.table([[L.cls, f.cls], [L.section, `${f.section}${f.shift ? ` (${f.shift})` : ''}`], [L.roll, f.roll], [L.group, f.group], [L.session, f.session], [L.blood, f.blood]])}
            </div>
          </div>
          <div class="cl-id"><span class="idp" style="background:var(--c)">${esc(f.code)}</span></div>
          ${this.sign(L, school, 'cl-sg')}
          <div class="cl-foot" style="background:var(--c)">${f.validUntil ? `${esc(L.validUntil)}: ${esc(f.validUntil)}` : ''}</div>
        </div>`;
    }
  }

  private back(opts: IdCardOptions, L: L, school: School, e: Enrollment): string {
    const f = this.facts(opts, e);
    return `<div class="card">
      <div class="bk-top" style="background:var(--c)">${esc(L.title)}</div>
      <div class="bk">
        ${this.table([[L.father, f.father], [L.mother, f.mother], [L.guardianMobile, f.guardianMobile], [L.dob, f.dob], [L.blood, f.blood], [L.address, f.address]])}
        <ul>${L.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
        <div class="bk-return" style="border-color:var(--c)">
          <div class="q" style="color:var(--d)">${esc(L.found)}</div>
          <div class="bk-school" style="color:var(--d)">${esc(school.name)}</div>
          ${school.address ? `<div class="bk-addr">${esc(school.address)}</div>` : ''}
          ${school.phone ? `<div class="bk-addr">${esc(L.phone)}: ${esc(school.phone)}</div>` : ''}
        </div>
      </div>
      <div class="bk-foot" style="background:var(--c)">${esc(school.web || school.name)}</div>
    </div>`;
  }
}
