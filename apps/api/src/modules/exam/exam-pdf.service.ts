import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import type { ExamPdfInput, PdfLang } from '@school/shared';
import { readFile } from 'node:fs/promises';
import { dateKey, dhakaDateString } from '../../common/dates';
import { esc } from '../../common/pdf/html';
import { PdfService } from '../../common/pdf/pdf.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { StorageService } from '../../common/storage/storage.service';
import { JobRegistry } from '../jobs/job-registry';
import { ExamSettingsService } from './exam-settings.service';
import type { PartOutcome } from './grading';
import { ResultService } from './result.service';

export const EXAM_PDF_JOB = 'exam.pdf';

interface Signature {
  img: string | null;
  name: string;
}

type ResultRow = Awaited<ReturnType<ResultService['results']>>[number];

const LABELS = {
  en: {
    resultCard: 'Result Card', tabulation: 'Tabulation Sheet', draft: 'DRAFT – NOT PUBLISHED', eiin: 'EIIN',
    name: 'Student name', id: 'Student ID', cls: 'Class', section: 'Section', group: 'Group', shift: 'Shift', roll: 'Roll',
    father: "Father's name", mother: "Mother's name", code: 'Code', subject: 'Subject', full: 'Full marks', parts: 'Marks by part',
    obtained: 'Obtained', grade: 'Grade', gp: 'GP', total: 'Total', gpa: 'GPA', gpaNo4: 'GPA without 4th', result: 'Result',
    passed: 'Passed', failed: 'Failed', position: 'Position', inClass: 'in class', inSection: 'in section', of: 'of',
    attendance: 'Attendance', days: 'days', remarks: 'Remarks', fourth: '4th', absent: 'Ab', scale: 'Grading',
    classTeacher: 'Class teacher', head: 'Head teacher', guardian: 'Guardian', printed: 'Printed', failedSubjects: 'Failed subjects',
    students: 'Students', missing: 'Missing marks',
    academicYear: 'Academic Year', exam: 'Exam', subjectsHead: 'Name of Subjects', fullMarks: 'Full Marks', totalMarks: 'Total Marks',
    letterGrade: 'Letter Grade', gradePoint: 'Grade Point', merit: 'Merit', studentName: 'Name',
    admitCard: 'Admit Card', examRoutine: 'Exam routine', date: 'Date', day: 'Day', time: 'Time', room: 'Room', instructions: 'Instructions',
    examController: 'Exam controller', studentSign: "Student's signature", photo: 'Photo',
  },
  bn: {
    resultCard: 'ফলাফল কার্ড', tabulation: 'টেবুলেশন শিট', draft: 'খসড়া – প্রকাশিত নয়', eiin: 'ইআইআইএন',
    name: 'শিক্ষার্থীর নাম', id: 'শিক্ষার্থী আইডি', cls: 'শ্রেণি', section: 'শাখা', group: 'বিভাগ', shift: 'শিফট', roll: 'রোল',
    father: 'পিতার নাম', mother: 'মাতার নাম', code: 'কোড', subject: 'বিষয়', full: 'পূর্ণমান', parts: 'অংশভিত্তিক নম্বর',
    obtained: 'প্রাপ্ত', grade: 'গ্রেড', gp: 'জিপি', total: 'মোট', gpa: 'জিপিএ', gpaNo4: '৪র্থ বিষয় ছাড়া জিপিএ', result: 'ফলাফল',
    passed: 'উত্তীর্ণ', failed: 'অনুত্তীর্ণ', position: 'মেধাক্রম', inClass: 'শ্রেণিতে', inSection: 'শাখায়', of: 'এর মধ্যে',
    attendance: 'উপস্থিতি', days: 'দিন', remarks: 'মন্তব্য', fourth: '৪র্থ', absent: 'অনু', scale: 'গ্রেডিং',
    classTeacher: 'শ্রেণি শিক্ষক', head: 'প্রধান শিক্ষক', guardian: 'অভিভাবক', printed: 'মুদ্রণ', failedSubjects: 'অকৃতকার্য বিষয়',
    students: 'শিক্ষার্থী', missing: 'অনুপস্থিত নম্বর',
    academicYear: 'শিক্ষাবর্ষ', exam: 'পরীক্ষা', subjectsHead: 'বিষয়ের নাম', fullMarks: 'পূর্ণমান', totalMarks: 'মোট নম্বর',
    letterGrade: 'লেটার গ্রেড', gradePoint: 'গ্রেড পয়েন্ট', merit: 'মেধাক্রম', studentName: 'নাম',
    admitCard: 'প্রবেশপত্র', examRoutine: 'পরীক্ষার সময়সূচি', date: 'তারিখ', day: 'বার', time: 'সময়', room: 'কক্ষ', instructions: 'নির্দেশনা',
    examController: 'পরীক্ষা নিয়ন্ত্রক', studentSign: 'শিক্ষার্থীর স্বাক্ষর', photo: 'ছবি',
  },
} as const;
type L = Record<keyof (typeof LABELS)['en'], string>;

const CSS = `
  @page { size: auto; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Noto Sans', 'Noto Sans Bengali', 'Nirmala UI', 'Vrinda', Arial, sans-serif; color: #111; font-size: 11px; }
  .page { position: relative; page-break-after: always; }
  .page:last-child { page-break-after: auto; }
  .head { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #0f766e; padding-bottom: 6px; margin-bottom: 8px; }
  .head img { height: 58px; width: 58px; object-fit: contain; }
  .head .t { flex: 1; text-align: center; }
  .head h1 { font-size: 17px; margin: 0; }
  .head h2 { font-size: 13px; margin: 1px 0; font-weight: 500; }
  .head .sub { font-size: 10px; color: #444; }
  .doc { text-align: center; margin: 4px 0 8px; }
  .doc span { display: inline-block; border: 1.5px solid #0f766e; color: #0f766e; font-weight: 700; padding: 3px 14px; border-radius: 12px; font-size: 12px; letter-spacing: .5px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #999; padding: 3px 5px; vertical-align: middle; }
  th { background: #e6f2f1; font-weight: 600; }
  .info td { border: none; padding: 2px 4px; }
  .info td.k { color: #555; width: 15%; white-space: nowrap; }
  .info td.v { font-weight: 600; }
  .num { text-align: center; }
  .fail { color: #b91c1c; font-weight: 600; }
  .muted { color: #666; }
  .summary { margin-top: 8px; }
  .summary td { text-align: center; }
  .summary .big { font-size: 15px; font-weight: 700; }
  .scale { margin-top: 8px; width: auto; font-size: 9px; }
  .scale td, .scale th { padding: 1px 6px; }
  .signs { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 18px; }
  .signs > .sg { width: 28%; }
  .sg { text-align: center; }
  .sg-pic { height: 40px; display: flex; align-items: flex-end; justify-content: center; }
  .sg-pic img { max-height: 100%; max-width: 90%; object-fit: contain; }
  .sg-line { border-top: 1px solid #333; padding-top: 2px; }
  .sg-name { font-size: 0.85em; color: #333; }
  .draft { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 46px; font-weight: 800; color: rgba(185, 28, 28, .12); transform: rotate(-24deg); pointer-events: none; }
  /* Tabulation sheet (school format) */
  .ts-school { display: flex; align-items: center; justify-content: center; gap: 10px; text-align: center; margin-bottom: 6px; }
  .ts-school img { height: 46px; width: 46px; object-fit: contain; }
  .ts-school h1 { font-size: 20px; margin: 0; }
  .ts-school div div { font-size: 11px; }
  .ts-table { font-size: 11px; border: 1.5px solid #222; }
  .ts-table th, .ts-table td { border: 1px solid #333; padding: 1px 4px; }
  .ts-table thead { display: table-header-group; }
  .ts-banner { background: #fbf3d3; font-size: 18px; font-weight: 800; padding: 3px; }
  .ts-k th { background: #fff; font-size: 13px; font-weight: 700; }
  .ts-v td { text-align: center; font-size: 12px; }
  .ts-cols th { background: #fdf1e6; font-weight: 700; font-size: 12px; line-height: 1.15; padding: 3px 4px; }
  .ts-cols th.ts-part { min-width: 30px; }
  .ts-subj { text-align: left; width: 26%; }
  .ts-student { break-inside: avoid; page-break-inside: avoid; }
  .ts-bar td { background: #fdf1e6; font-weight: 600; padding: 2px 4px; }
  .ts-bar div { display: flex; justify-content: space-between; gap: 6px; }
  .ts-table td.c { text-align: center; }
  .ts-alt td { background: #fefcf3; }

  /* Admit cards */
  .ac-page.two { display: flex; flex-direction: column; justify-content: space-between; height: 276mm; }
  .ac-page.two .ac { height: 133mm; overflow: hidden; }
  .ac { border: 2px solid #0f766e; border-radius: 6px; padding: 8px 10px; position: relative; }
  .ac-cut { border-top: 1px dashed #999; margin: 0 -8mm; }
  .ac-head { display: flex; align-items: flex-start; gap: 10px; }
  .ac-head > img { height: 44px; width: 44px; object-fit: contain; }
  .ac-t { flex: 1; text-align: center; font-size: 10px; }
  .ac-t h1 { font-size: 16px; margin: 0; }
  .ac-title { display: inline-block; margin-top: 3px; background: #0f766e; color: #fff; font-weight: 700; font-size: 13px; padding: 2px 16px; border-radius: 10px; letter-spacing: .5px; }
  .ac-exam { font-size: 12px; font-weight: 600; margin-top: 2px; }
  .ac-photo { width: 68px; height: 82px; border: 1px solid #999; display: flex; align-items: center; justify-content: center; font-size: 9px; color: #888; overflow: hidden; }
  .ac-photo img { width: 100%; height: 100%; object-fit: cover; }
  .ac-info { margin-top: 6px; }
  .ac-info td { border: none; padding: 1px 4px; font-size: 11px; }
  .ac-info td.k { color: #555; width: 16%; white-space: nowrap; }
  .ac-info td.v { font-weight: 600; width: 34%; }
  .ac-routine { margin-top: 6px; font-size: 10px; }
  .ac-routine th { background: #e6f2f1; padding: 2px 4px; }
  .ac-routine td { padding: 1px 4px; }
  .ac-routine td.c { text-align: center; white-space: nowrap; }
  .ac-ins { margin-top: 5px; font-size: 9.5px; white-space: pre-line; }
  .ac-signs { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 10px; font-size: 10px; }
  .ac-signs > .sg { width: 22%; }
  .ac-signs .sg-pic { height: 32px; }
  .ac-page.two .ac-signs { position: absolute; left: 10px; right: 10px; bottom: 8px; }
`;

/** Part columns on the tabulation sheet; unused slots print "-", as on the school's paper sheet. */
const TAB_PART_SLOTS = 6;

/** Stored part results (JSON) as a typed list. */
const partsOf = (parts: unknown): PartOutcome[] => (Array.isArray(parts) ? (parts as unknown as PartOutcome[]) : []);

@Injectable()
export class ExamPdfService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: PdfService,
    private readonly storage: StorageService,
    private readonly settings: ExamSettingsService,
    private readonly results: ResultService,
    private readonly registry: JobRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(EXAM_PDF_JOB, async (job) => {
      const input = job.payload as ExamPdfInput;
      const { buffer, fileName, count } = await this.build(input);
      return { result: { students: count }, file: { buffer, name: fileName, extension: 'pdf' } };
    });
  }

  private get db() {
    return this.prisma.db;
  }

  /** Builds the PDF for result cards or a tabulation sheet. */
  async build(input: ExamPdfInput): Promise<{ buffer: Buffer; fileName: string; count: number }> {
    if (input.kind === 'admit-cards') return this.admitCards(input);
    const ctx = await this.context(input);
    const L = LABELS[input.lang ?? 'en'];
    if (!ctx.rows.length) throw new BadRequestException('No results for this choice. Process the results for this class first.');
    const safe = (s: string) => s.replace(/[^\wঀ-৿-]+/g, '-').replace(/^-|-$/g, '');
    const scopeName = [ctx.className, ctx.sectionName, input.studentId ? ctx.rows[0].studentCode : ''].filter(Boolean).join('-');
    if (input.kind === 'result-cards') {
      const html = this.page(L, ctx.rows.map((r) => this.card(L, ctx, r)).join(''));
      const buffer = await this.pdf.render(html, { footer: `${ctx.instituteName} · ${ctx.examName}` });
      return { buffer, fileName: safe(`result-cards-${ctx.examName}-${scopeName}`) + '.pdf', count: ctx.rows.length };
    }
    const html = this.page(L, this.tabulation(L, ctx));
    const buffer = await this.pdf.render(html, { footer: `${ctx.instituteName} · ${ctx.examName} · ${L.tabulation}` });
    return { buffer, fileName: safe(`tabulation-${ctx.examName}-${scopeName}`) + '.pdf', count: ctx.rows.length };
  }

  // ---------------------------------------------------------------- data

  private async context(input: ExamPdfInput) {
    const exam = await this.settings.exam(input.examId);
    const lang: PdfLang = input.lang ?? 'en';
    const bn = lang === 'bn';
    let classId = input.classId;
    let sectionId = input.sectionId;
    if (input.studentId) {
      const own = await this.db.resultSummary.findFirst({ where: { examId: input.examId, studentId: input.studentId } });
      if (!own) throw new NotFoundException('No result for this student. Process the exam first.');
      classId = own.classId;
      sectionId = own.sectionId;
    }
    if (!classId) throw new BadRequestException('Choose a class');

    const all = await this.results.results(input.examId, { classId });
    const scoped = await this.results.results(input.examId, { classId, sectionId });
    const rows = (input.studentId ? scoped.filter((r) => r.studentId === input.studentId) : scoped).sort((a, b) => a.section.localeCompare(b.section) || a.roll - b.roll);

    const [institute, klass, section, published, students, scale, sectionCounts] = await Promise.all([
      this.db.institute.findFirst({ select: { name: true, nameBn: true, eiin: true, address: true, logoKey: true } }),
      this.db.classLevel.findFirst({ where: { id: classId }, select: { name: true, nameBn: true } }),
      sectionId ? this.db.section.findFirst({ where: { id: sectionId }, select: { name: true } }) : null,
      this.settings.isPublished(input.examId, classId),
      this.db.student.findMany({ where: { id: { in: rows.map((r) => r.studentId) }, deletedAt: undefined }, select: { id: true, fatherName: true, motherName: true, nameBn: true } }),
      this.settings.gradeScale(),
      this.db.resultSummary.groupBy({ by: ['sectionId'], where: { examId: input.examId, classId }, _count: { _all: true } }),
    ]);
    const sectionSizeByName = new Map<string, number>();
    const sectionRows = await this.db.section.findMany({ where: { id: { in: sectionCounts.map((s) => s.sectionId) } }, select: { id: true, name: true } });
    for (const s of sectionCounts) sectionSizeByName.set(sectionRows.find((x) => x.id === s.sectionId)?.name ?? '', s._count._all);

    return {
      lang,
      rows,
      published,
      instituteName: (bn && institute?.nameBn) || institute?.name || '',
      // The name in the other language, shown under the main one (only if it is different).
      instituteOther: institute?.nameBn && institute.nameBn !== institute.name ? (bn ? institute.name : institute.nameBn) : null,
      eiin: institute?.eiin ?? '',
      address: institute?.address ?? '',
      logo: await this.logoDataUrl(institute?.logoKey),
      examName: (bn && exam.nameBn) || exam.name,
      yearName: (await this.db.academicYear.findFirst({ where: { id: exam.academicYearId }, select: { name: true } }))?.name ?? '',
      className: (bn && klass?.nameBn) || klass?.name || '',
      sectionName: section?.name ?? '',
      classSize: all.length,
      sectionSize: (name: string) => sectionSizeByName.get(name) ?? 0,
      studentExtra: new Map(students.map((s) => [s.id, s])),
      scale: scale.ranges,
      printed: dhakaDateString(),
      sig: await this.signatures(exam.academicYearId, [...new Set(rows.map((r) => r.sectionId))]),
    };
  }

  /**
   * Signatures for printed documents: the head teacher (Institute Profile) and each section's
   * class teacher (Teacher Assignments for the exam's year, with the signature on their user).
   */
  private async signatures(academicYearId: string, sectionIds: string[]) {
    const [inst, assignments] = await Promise.all([
      this.db.institute.findFirst({ select: { headTeacherName: true, headSignatureKey: true } }),
      this.db.teacherAssignment.findMany({
        where: { academicYearId, sectionId: { in: sectionIds }, isClassTeacher: true },
        include: { teacher: { select: { fullName: true, signatureKey: true } } },
      }),
    ]);
    const head: Signature = { img: await this.logoDataUrl(inst?.headSignatureKey), name: inst?.headTeacherName ?? '' };
    const bySection = new Map<string, Signature>();
    for (const a of assignments) bySection.set(a.sectionId, { img: await this.logoDataUrl(a.teacher.signatureKey), name: a.teacher.fullName });
    return { head, classTeacher: (sectionId: string): Signature => bySection.get(sectionId) ?? { img: null, name: '' } };
  }

  /** A signature block: the image (if uploaded) above the line, the role under it, then the name. */
  private sign(label: string, sig?: Signature): string {
    return `<div class="sg">
      <div class="sg-pic">${sig?.img ? `<img src="${sig.img}" alt="">` : ''}</div>
      <div class="sg-line">${esc(label)}</div>
      <div class="sg-name">${sig?.name ? esc(sig.name) : '&nbsp;'}</div>
    </div>`;
  }

  private async logoDataUrl(key?: string | null): Promise<string | null> {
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

  // ---------------------------------------------------------------- templates

  private page(L: L, body: string): string {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(L.resultCard)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
  }

  private header(L: L, ctx: Awaited<ReturnType<ExamPdfService['context']>>, docTitle: string, extra = ''): string {
    return `
      <div class="head">
        ${ctx.logo ? `<img src="${ctx.logo}" alt="">` : '<div style="width:58px"></div>'}
        <div class="t">
          <h1>${esc(ctx.instituteName)}</h1>
          ${ctx.instituteOther ? `<h2>${esc(ctx.instituteOther)}</h2>` : ''}
          <div class="sub">${[ctx.address, ctx.eiin ? `${L.eiin}: ${ctx.eiin}` : ''].filter(Boolean).map(esc).join(' · ')}</div>
        </div>
        <div style="width:58px"></div>
      </div>
      <div class="doc"><span>${esc(docTitle)} · ${esc(ctx.examName)}</span>${extra}</div>`;
  }

  private parts(L: L, parts: PartOutcome[] | unknown): string {
    const list = (Array.isArray(parts) ? parts : []) as PartOutcome[];
    return list
      .map((p) => {
        const v = p.absent ? L.absent : p.obtained === null || p.obtained === undefined ? '—' : String(p.obtained);
        return `<span class="${p.passed ? '' : 'fail'}">${esc(p.code)} ${esc(v)}</span>`;
      })
      .join(' · ');
  }

  private card(L: L, ctx: Awaited<ReturnType<ExamPdfService['context']>>, r: ResultRow): string {
    const extra = ctx.studentExtra.get(r.studentId);
    const name = (ctx.lang === 'bn' && extra?.nameBn) || r.name;
    const info: [string, string][] = [
      [L.name, name],
      [L.id, r.studentCode],
      [L.cls, ctx.className],
      [L.section, r.section],
      [L.roll, String(r.roll)],
      [L.group, r.group || '—'],
      [L.father, extra?.fatherName ?? ''],
      [L.mother, extra?.motherName ?? ''],
      [L.shift, r.shift],
    ];
    const infoRows = [0, 3, 6].map((i) => `<tr>${info.slice(i, i + 3).map(([k, v]) => `<td class="k">${esc(k)}</td><td class="v">${esc(v)}</td>`).join('')}</tr>`).join('');
    const subjects = r.subjects
      .map(
        (s) => `<tr>
          <td class="num">${esc(s.code)}</td>
          <td>${esc(s.name)}${s.isFourth ? ` <span class="muted">(${esc(L.fourth)})</span>` : ''}</td>
          <td class="num">${s.fullMark}</td>
          <td>${this.parts(L, s.parts)}</td>
          <td class="num ${s.passed ? '' : 'fail'}">${s.isMissing ? '—' : s.obtained}</td>
          <td class="num ${s.passed ? '' : 'fail'}">${esc(s.letter)}</td>
          <td class="num">${s.gp.toFixed(2)}</td>
        </tr>`,
      )
      .join('');
    const scale = `<table class="scale"><tr><th>${esc(L.scale)}</th>${ctx.scale.map((b) => `<td>${b.min}–${Math.floor(b.max)}%: <b>${esc(b.letter)}</b> (${b.gp.toFixed(2)})</td>`).join('')}</tr></table>`;
    return `<div class="page">
      ${ctx.published ? '' : `<div class="draft">${esc(L.draft)}</div>`}
      ${this.header(L, ctx, L.resultCard)}
      <table class="info">${infoRows}</table>
      <table style="margin-top:8px">
        <thead><tr><th>${esc(L.code)}</th><th>${esc(L.subject)}</th><th>${esc(L.full)}</th><th>${esc(L.parts)}</th><th>${esc(L.obtained)}</th><th>${esc(L.grade)}</th><th>${esc(L.gp)}</th></tr></thead>
        <tbody>${subjects}</tbody>
      </table>
      <table class="summary">
        <tr><th>${esc(L.total)}</th><th>${esc(L.gpa)}</th><th>${esc(L.gpaNo4)}</th><th>${esc(L.grade)}</th><th>${esc(L.result)}</th><th>${esc(L.position)}</th><th>${esc(L.attendance)}</th></tr>
        <tr>
          <td class="big">${r.totalObtained} / ${r.totalFull}</td>
          <td class="big">${r.gpa.toFixed(2)}</td>
          <td>${r.gpaWithoutFourth.toFixed(2)}</td>
          <td class="big">${esc(r.letter)}</td>
          <td class="${r.passed ? '' : 'fail'}"><b>${esc(r.passed ? L.passed : L.failed)}</b>${r.failedSubjects ? `<br>${esc(L.failedSubjects)}: ${r.failedSubjects}` : ''}</td>
          <td>${r.meritSection ?? '—'} ${esc(L.of)} ${ctx.sectionSize(r.section)} ${esc(L.inSection)}<br>${r.meritClass ?? '—'} ${esc(L.of)} ${ctx.classSize} ${esc(L.inClass)}</td>
          <td>${r.presentDays ?? 0} / ${r.workingDays ?? 0} ${esc(L.days)}</td>
        </tr>
      </table>
      ${r.remarks ? `<p><b>${esc(L.remarks)}:</b> ${esc(r.remarks)}</p>` : ''}
      ${scale}
      <div class="signs">${this.sign(L.classTeacher, ctx.sig.classTeacher(r.sectionId))}${this.sign(L.guardian)}${this.sign(L.head, ctx.sig.head)}</div>
      <div class="muted" style="margin-top:6px;font-size:8px">${esc(L.printed)}: ${esc(ctx.printed)}</div>
    </div>`;
  }

  // ---------------------------------------------------------------- admit cards

  /**
   * Admit cards for a class, a section or one student. Uses the class's exam routine (or, without
   * one, the configured subjects). Each student sees only their own group's subjects and their
   * chosen 4th subject. Results don't need to be processed.
   */
  private async admitCards(input: ExamPdfInput): Promise<{ buffer: Buffer; fileName: string; count: number }> {
    const L = LABELS[input.lang ?? 'en'];
    const bn = input.lang === 'bn';
    const exam = await this.settings.exam(input.examId);
    const db = this.db;

    const enrollments = await db.studentEnrollment.findMany({
      where: {
        academicYearId: exam.academicYearId,
        ...(input.studentId ? { studentId: input.studentId } : { classId: input.classId, ...(input.sectionId ? { sectionId: input.sectionId } : {}) }),
        student: { deletedAt: null, isActive: true },
      },
      include: { student: true, class: true, section: true, shift: true, group: true },
      orderBy: [{ section: { name: 'asc' } }, { roll: 'asc' }],
    });
    if (!enrollments.length) {
      throw new BadRequestException(input.studentId ? 'This student is not enrolled in the year of this exam' : 'No students in this class or section for the exam year');
    }
    const classId = enrollments[0].classId;

    const [examSubjects, routine, fourth, institute, year] = await Promise.all([
      db.examSubject.findMany({ where: { examId: exam.id, classId }, orderBy: { serial: 'asc' } }),
      db.examRoutine.findMany({ where: { examId: exam.id, classId } }),
      db.fourthSubject.findMany({ where: { academicYearId: exam.academicYearId, studentId: { in: enrollments.map((e) => e.studentId) } } }),
      db.institute.findFirst({ select: { name: true, nameBn: true, eiin: true, address: true, logoKey: true } }),
      db.academicYear.findFirst({ where: { id: exam.academicYearId }, select: { name: true } }),
    ]);
    const subjects = await db.subject.findMany({ where: { id: { in: examSubjects.map((s) => s.subjectId) } } });
    const subjectOf = new Map(subjects.map((s) => [s.id, s]));
    const routineOf = new Map(routine.map((r) => [r.subjectId, r]));
    const fourthOf = new Map(fourth.map((f) => [f.studentId, f.subjectId]));

    // Subjects in exam order, or by routine date when there is a routine.
    const ordered = examSubjects
      .map((es) => ({ es, subject: subjectOf.get(es.subjectId), slot: routineOf.get(es.subjectId) }))
      .filter((x) => x.subject)
      .sort((a, b) => (a.slot && b.slot ? dateKey(a.slot.date).localeCompare(dateKey(b.slot.date)) || a.slot.startTime.localeCompare(b.slot.startTime) : a.es.serial - b.es.serial));

    const ctx = {
      instituteName: (bn && institute?.nameBn) || institute?.name || '',
      address: institute?.address ?? '',
      eiin: institute?.eiin ?? '',
      logo: await this.logoDataUrl(institute?.logoKey),
      examName: (bn && exam.nameBn) || exam.name,
      yearName: year?.name ?? '',
    };
    const sig = await this.signatures(exam.academicYearId, [...new Set(enrollments.map((e) => e.sectionId))]);
    const dayNames = bn ? ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const hasRoutine = routine.length > 0;

    const cards = await Promise.all(
      enrollments.map(async (e) => {
        const st = e.student;
        const mine = ordered.filter(({ subject }) => {
          if (!subject) return false;
          if (subject.groupId && subject.groupId !== e.groupId) return false;
          if (subject.type === 'OPTIONAL') {
            const chosen = fourthOf.get(e.studentId);
            return chosen ? chosen === subject.id : true;
          }
          return true;
        });
        const rows = mine
          .map(({ subject, slot }) => {
            const d = slot ? dateKey(slot.date) : '';
            return `<tr>
              <td class="c">${esc(subject!.code)}</td>
              <td>${esc((bn && subject!.nameBn) || subject!.name)}${fourthOf.get(e.studentId) === subject!.id ? ` (${esc(L.fourth)})` : ''}</td>
              ${hasRoutine ? `<td class="c">${esc(d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '')}</td><td class="c">${esc(d ? dayNames[new Date(`${d}T00:00:00Z`).getUTCDay()] : '')}</td><td class="c">${esc(slot ? `${slot.startTime} – ${slot.endTime}` : '')}</td><td class="c">${esc(slot?.room ?? '')}</td>` : ''}
            </tr>`;
          })
          .join('');
        const photo = st.photoKey ? await this.logoDataUrl(st.photoKey) : null;
        const info: [string, string][] = [
          [L.name, (bn && st.nameBn) || st.name],
          [L.id, st.studentCode],
          [L.cls, (bn && e.class.nameBn) || e.class.name],
          [L.section, e.section.name],
          [L.roll, String(e.roll)],
          [L.shift, e.shift?.name ?? ''],
          [L.group, e.group?.name ?? '—'],
          [L.father, st.fatherName ?? ''],
        ];
        return { subjects: mine.length, html: `<div class="ac">
          <div class="ac-head">
            ${ctx.logo ? `<img src="${ctx.logo}" alt="">` : '<div style="width:44px"></div>'}
            <div class="ac-t">
              <h1>${esc(ctx.instituteName)}</h1>
              <div>${[ctx.address, ctx.eiin ? `${L.eiin}: ${ctx.eiin}` : ''].filter(Boolean).map(esc).join(' · ')}</div>
              <div class="ac-title">${esc(L.admitCard)}</div>
              <div class="ac-exam">${esc(ctx.examName)} ${esc(ctx.yearName)}</div>
            </div>
            <div class="ac-photo">${photo ? `<img src="${photo}" alt="">` : esc(L.photo)}</div>
          </div>
          <table class="ac-info">${[0, 2, 4, 6].map((i) => `<tr>${info.slice(i, i + 2).map(([k, v]) => `<td class="k">${esc(k)}</td><td class="v">${esc(v)}</td>`).join('')}</tr>`).join('')}</table>
          ${mine.length ? `<table class="ac-routine">
            <thead><tr><th>${esc(L.code)}</th><th>${esc(L.subject)}</th>${hasRoutine ? `<th>${esc(L.date)}</th><th>${esc(L.day)}</th><th>${esc(L.time)}</th><th>${esc(L.room)}</th>` : ''}</tr></thead>
            <tbody>${rows}</tbody>
          </table>` : ''}
          ${exam.admitInstructions ? `<div class="ac-ins"><b>${esc(L.instructions)}:</b> ${esc(exam.admitInstructions)}</div>` : ''}
          <div class="ac-signs">${this.sign(L.studentSign)}${this.sign(L.classTeacher, sig.classTeacher(e.sectionId))}${this.sign(L.examController)}${this.sign(L.head, sig.head)}</div>
        </div>` };
      }),
    );

    // Two cards per A4 page when they fit (up to 8 subjects), otherwise one per page.
    const perPage = Math.max(...cards.map((c) => c.subjects)) <= 8 ? 2 : 1;
    const pages: string[] = [];
    for (let i = 0; i < cards.length; i += perPage) {
      const chunk = cards.slice(i, i + perPage).map((c) => c.html);
      pages.push(`<div class="page ac-page ${perPage === 2 ? 'two' : 'one'}">${chunk.join('<div class="ac-cut"></div>')}</div>`);
    }
    const html = this.page(L, pages.join(''));
    const buffer = await this.pdf.render(html, {});
    const safe = (v: string) => v.replace(/[^\wঀ-৿-]+/g, '-').replace(/^-|-$/g, '');
    const scope = input.studentId ? enrollments[0].student.studentCode : [enrollments[0].class.name, input.sectionId ? enrollments[0].section.name : ''].filter(Boolean).join('-');
    return { buffer, fileName: safe(`admit-cards-${ctx.examName}-${scope}`) + '.pdf', count: cards.length };
  }

  /**
   * Tabulation sheet in the school's format: one block per student (name bar, then one row per
   * subject with marks by part), grouped by section, each section starting on a new page.
   */
  private tabulation(L: L, ctx: Awaited<ReturnType<ExamPdfService['context']>>): string {
    // Part columns: codes in the order they first appear, padded to the usual number of slots.
    const codes: string[] = [];
    for (const r of ctx.rows) for (const s of r.subjects) for (const part of partsOf(s.parts)) if (!codes.includes(part.code)) codes.push(part.code);
    const slots = [...codes, ...Array(Math.max(0, TAB_PART_SLOTS - codes.length)).fill('')];
    const cols = slots.length + 5;
    const gp = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(Number(n.toFixed(2))));
    const merit = (r: ResultRow) => (ctx.sectionName || ctx.rows.length === 1 ? r.meritSection : r.meritClass) ?? '-';

    // One group per section (a class-wide sheet has several).
    const groups = new Map<string, ResultRow[]>();
    for (const r of ctx.rows) {
      const key = [ctx.className, r.shift, r.section].filter(Boolean).join('-');
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }

    const pages = [...groups.entries()].map(([sectionLabel, rows]) => {
      const head = `
        <tr><th class="ts-banner" colspan="${cols}">${esc(L.tabulation)}</th></tr>
        <tr class="ts-k"><th colspan="1">${esc(L.academicYear)}</th><th colspan="${slots.length + 1}">${esc(L.section)}</th><th colspan="3">${esc(L.exam)}</th></tr>
        <tr class="ts-v"><td colspan="1">${esc(ctx.yearName)}</td><td colspan="${slots.length + 1}">${esc(sectionLabel)}</td><td colspan="3">${esc(ctx.examName)}</td></tr>
        <tr class="ts-cols">
          <th class="ts-subj">${esc(L.subjectsHead)}</th><th>${esc(L.fullMarks)}</th>
          ${slots.map((c) => `<th class="ts-part">${esc(c)}</th>`).join('')}
          <th>${esc(L.totalMarks)}</th><th>${esc(L.letterGrade)}</th><th>${esc(L.gradePoint)}</th>
        </tr>`;
      const blocks = rows
        .map((r) => {
          const bar = `<tr class="ts-bar"><td colspan="${cols}"><div>
            <span>${esc(L.studentName)} : <b>${esc(r.name)}</b></span>
            <span>${esc(L.roll)}: <b>${r.roll}</b></span>
            <span>${esc(L.merit)} <b>${merit(r)}</b></span>
            <span>${esc(L.totalMarks)} : <b>${r.totalObtained}</b></span>
            <span>${esc(L.gpa)} : <b>${gp(r.gpa)}</b></span>
            <span>${esc(L.grade)} : <b class="${r.passed ? '' : 'fail'}">${esc(r.letter)}</b></span>
          </div></td></tr>`;
          const subjectRows = r.subjects
            .map((s, i) => {
              const parts = partsOf(s.parts);
              const cells = slots
                .map((code) => {
                  const part = code ? parts.find((x) => x.code === code) : undefined;
                  if (!part) return '<td class="c">-</td>';
                  const v = part.absent ? L.absent : part.obtained === null || part.obtained === undefined ? '-' : String(part.obtained);
                  return `<td class="c ${part.passed ? '' : 'fail'}">${esc(v)}</td>`;
                })
                .join('');
              return `<tr class="${i % 2 ? 'ts-alt' : ''}">
                <td class="ts-subj">${esc(s.name)}${s.isFourth ? ` (${esc(L.fourth)})` : ''}</td>
                <td class="c">${s.fullMark}</td>
                ${cells}
                <td class="c">${s.isMissing ? '-' : s.obtained}</td>
                <td class="c ${s.passed ? '' : 'fail'}">${esc(s.letter)}</td>
                <td class="c">${gp(s.gp)}</td>
              </tr>`;
            })
            .join('');
          return `<tbody class="ts-student">${bar}${subjectRows}</tbody>`;
        })
        .join('');
      return `<div class="page ts">
        ${ctx.published ? '' : `<div class="draft">${esc(L.draft)}</div>`}
        <div class="ts-school">
          ${ctx.logo ? `<img src="${ctx.logo}" alt="">` : ''}
          <div><h1>${esc(ctx.instituteName)}</h1>${ctx.address ? `<div>${esc(ctx.address)}</div>` : ''}</div>
        </div>
        <table class="ts-table"><thead>${head}</thead>${blocks}</table>
        <div class="signs">${this.sign(L.classTeacher, ctx.sig.classTeacher(rows[0].sectionId))}${this.sign(L.head, ctx.sig.head)}<div class="sg muted">${esc(L.printed)}: ${esc(ctx.printed)}</div></div>
      </div>`;
    });
    return pages.join('');
  }
}
