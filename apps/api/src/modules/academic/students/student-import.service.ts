import { BadRequestException, Injectable } from '@nestjs/common';
import { ID_MODES, studentRowSchema, type PlacementInput } from '@school/shared';
import ExcelJS from 'exceljs';
import { StudentsService } from './students.service';
import type { RowKeys } from './student-rows';

export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 300;

/** Template columns, in order. `aliases` are extra header spellings accepted on upload. */
export const IMPORT_COLUMNS = [
  { key: 'studentCode', header: 'Student ID', note: 'Only for Custom ID mode', width: 14, aliases: ['id', 'student code'] },
  { key: 'name', header: 'Name *', note: 'Required', width: 28, aliases: ['student name', 'name (english)'] },
  { key: 'nameBn', header: 'Name (Bangla)', note: '', width: 28, aliases: ['bangla name', 'নাম'] },
  { key: 'roll', header: 'Roll *', note: 'Required, unique in the section', width: 8, aliases: ['roll no', 'class roll'] },
  { key: 'registrationNo', header: 'Registration No', note: '', width: 16, aliases: ['reg no', 'registration'] },
  { key: 'mobile', header: 'Mobile', note: '01XXXXXXXXX', width: 15, aliases: ['mobile no', 'phone', 'guardian mobile'] },
  { key: 'fatherName', header: 'Father Name', note: '', width: 24, aliases: ["father's name", 'father'] },
  { key: 'motherName', header: 'Mother Name', note: '', width: 24, aliases: ["mother's name", 'mother'] },
  { key: 'religion', header: 'Religion *', note: 'Islam / Hinduism / Buddhism / Christianity / Other', width: 14, aliases: ['ধর্ম'] },
  { key: 'gender', header: 'Gender *', note: 'Male / Female / Other', width: 10, aliases: ['sex', 'লিঙ্গ'] },
] as const;

const GENDER_WORDS: Record<string, string> = {
  male: 'MALE', m: 'MALE', boy: 'MALE', 'ছেলে': 'MALE', 'ছাত্র': 'MALE', 'পুরুষ': 'MALE',
  female: 'FEMALE', f: 'FEMALE', girl: 'FEMALE', 'মেয়ে': 'FEMALE', 'ছাত্রী': 'FEMALE', 'মহিলা': 'FEMALE',
  other: 'OTHER', 'অন্যান্য': 'OTHER',
};
const RELIGION_WORDS: Record<string, string> = {
  islam: 'ISLAM', muslim: 'ISLAM', 'ইসলাম': 'ISLAM',
  hinduism: 'HINDUISM', hindu: 'HINDUISM', 'হিন্দু': 'HINDUISM',
  buddhism: 'BUDDHISM', buddhist: 'BUDDHISM', 'বৌদ্ধ': 'BUDDHISM',
  christianity: 'CHRISTIANITY', christian: 'CHRISTIANITY', 'খ্রিস্টান': 'CHRISTIANITY', 'খ্রিষ্টান': 'CHRISTIANITY',
  other: 'OTHER', 'অন্যান্য': 'OTHER',
};

const normalizeHeader = (h: string) => h.toLowerCase().replace(/\*/g, '').replace(/\s+/g, ' ').trim();

/** Reads a cell as text, whatever Excel stored (rich text, formula result, number, date). */
export function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((r) => r.text).join('').trim();
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    if ('text' in value) return String(value.text).trim();
    if (value instanceof Date) return value.toISOString().slice(0, 10);
  }
  return String(value).trim();
}

/** Converts one raw spreadsheet row into registration-form input. */
export function normalizeImportRow(raw: Record<string, string>): Record<string, unknown> {
  let mobile = raw.mobile?.replace(/[\s-]/g, '') ?? '';
  // Excel turns 01712345678 into the number 1712345678.
  if (/^1[3-9]\d{8}$/.test(mobile)) mobile = `0${mobile}`;
  const gender = raw.gender ? (GENDER_WORDS[raw.gender.toLowerCase()] ?? raw.gender.toUpperCase()) : '';
  const religion = raw.religion ? (RELIGION_WORDS[raw.religion.toLowerCase()] ?? raw.religion.toUpperCase()) : '';
  return { ...raw, mobile, gender, religion, roll: raw.roll === '' ? undefined : raw.roll };
}

export interface PreviewRow {
  rowNumber: number;
  data: Record<string, unknown>;
  errors: Record<string, string[]>;
}

@Injectable()
export class StudentImportService {
  constructor(private readonly students: StudentsService) {}

  async template(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'School Management System';
    const ws = wb.addWorksheet('Students', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = IMPORT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    IMPORT_COLUMNS.forEach((c, i) => {
      if (c.note) ws.getCell(1, i + 1).note = c.note;
    });
    // Text format so Excel keeps leading zeros in IDs and mobile numbers.
    for (const key of ['studentCode', 'mobile', 'registrationNo']) ws.getColumn(key).numFmt = '@';

    // Example in row 2. Written before the dropdowns, which would otherwise push it below row 301.
    ws.getRow(2).values = {
      name: 'Example Student (delete this row)',
      roll: 1,
      mobile: '01712345678',
      religion: 'Islam',
      gender: 'Male',
    };

    const religionCol = IMPORT_COLUMNS.findIndex((c) => c.key === 'religion') + 1;
    const genderCol = IMPORT_COLUMNS.findIndex((c) => c.key === 'gender') + 1;
    for (let r = 2; r <= IMPORT_MAX_ROWS + 1; r++) {
      ws.getCell(r, religionCol).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"Islam,Hinduism,Buddhism,Christianity,Other"'],
      };
      ws.getCell(r, genderCol).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Male,Female,Other"'] };
    }

    const help = wb.addWorksheet('Instructions');
    help.getColumn(1).width = 110;
    [
      'How to fill this file',
      '1. One student per row on the "Students" sheet. Do not change the header row.',
      '2. Columns marked * are required: Name, Roll, Religion, Gender.',
      '3. Year, section, group and category are chosen on the upload page, so all rows go to the same section.',
      '4. Student ID: leave empty for automatic IDs. Fill it only when you choose "Custom ID" on the upload page.',
      `5. Up to ${IMPORT_MAX_ROWS} students per file. Delete the example row before uploading.`,
      '6. Upload shows a preview with any errors. Nothing is saved until every row is correct and you confirm.',
    ].forEach((line, i) => {
      const row = help.addRow([line]);
      if (i === 0) row.font = { bold: true, size: 13 };
    });

    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  /** Reads the uploaded file into raw rows. */
  async parse(file: Express.Multer.File | undefined): Promise<{ rowNumber: number; data: Record<string, unknown> }[]> {
    if (!file) throw new BadRequestException('Choose an Excel file (.xlsx)');
    if (file.size > IMPORT_MAX_BYTES) throw new BadRequestException('The file must be 2 MB or smaller');
    if (!/\.xlsx$/i.test(file.originalname)) throw new BadRequestException('Only .xlsx files are supported');

    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(file.buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw new BadRequestException('This file could not be read as an Excel workbook');
    }
    const ws = wb.getWorksheet('Students') ?? wb.worksheets[0];
    if (!ws) throw new BadRequestException('The workbook has no sheets');

    // Map header cells to field keys.
    const lookup = new Map<string, string>();
    for (const c of IMPORT_COLUMNS) {
      lookup.set(normalizeHeader(c.header), c.key);
      lookup.set(normalizeHeader(c.key), c.key);
      for (const a of c.aliases) lookup.set(normalizeHeader(a), c.key);
    }
    const columnKeys = new Map<number, string>();
    ws.getRow(1).eachCell((cell, col) => {
      const key = lookup.get(normalizeHeader(cellText(cell.value)));
      if (key) columnKeys.set(col, key);
    });
    const found = new Set(columnKeys.values());
    const missing = ['name', 'roll', 'religion', 'gender'].filter((k) => !found.has(k));
    if (missing.length) {
      throw new BadRequestException(`Missing column(s): ${missing.join(', ')}. Use the template from this page.`);
    }

    const rows: { rowNumber: number; data: Record<string, unknown> }[] = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const raw: Record<string, string> = {};
      columnKeys.forEach((key, col) => (raw[key] = cellText(row.getCell(col).value)));
      if (Object.values(raw).every((v) => v === '')) return;
      if (/delete this row/i.test(raw.name ?? '')) return;
      rows.push({ rowNumber, data: normalizeImportRow(raw) });
    });
    if (!rows.length) throw new BadRequestException('The file has no student rows');
    if (rows.length > IMPORT_MAX_ROWS) {
      throw new BadRequestException(`Too many rows (${rows.length}). Upload at most ${IMPORT_MAX_ROWS} per file.`);
    }
    return rows;
  }

  /** Validates the file without saving. */
  async preview(file: Express.Multer.File | undefined, placementInput: PlacementInput, idMode: (typeof ID_MODES)[number]) {
    const raw = await this.parse(file);
    const placement = await this.students.resolvePlacement(placementInput);

    const result: PreviewRow[] = raw.map((r) => ({ rowNumber: r.rowNumber, data: r.data, errors: {} }));
    const keys: RowKeys[] = raw.map((r, i) => {
      const parsed = studentRowSchema.safeParse(r.data);
      if (parsed.success) {
        result[i].data = { ...r.data, ...parsed.data };
        return parsed.data;
      }
      for (const issue of parsed.error.issues) (result[i].errors[String(issue.path[0])] ??= []).push(issue.message);
      // Still check roll / reg. no. / ID clashes so every problem shows in one preview.
      const roll = Number(r.data.roll);
      return {
        roll: Number.isInteger(roll) && roll > 0 ? roll : NaN,
        registrationNo: (r.data.registrationNo as string) || undefined,
        studentCode: (r.data.studentCode as string) || undefined,
      };
    });

    const dbErrors = await this.students.checkRows(placement, idMode, keys);
    for (const [index, fields] of Object.entries(dbErrors)) {
      const target = result[Number(index)];
      for (const [field, messages] of Object.entries(fields)) {
        if (field === 'studentCode' && target.errors.studentCode) continue;
        (target.errors[field] ??= []).push(...messages);
      }
    }

    const errorCount = result.filter((r) => Object.keys(r.errors).length).length;
    return { total: result.length, validCount: result.length - errorCount, errorCount, rows: result };
  }

  /** Validates and saves. Saves nothing if any row has an error. */
  async commit(file: Express.Multer.File | undefined, placementInput: PlacementInput, idMode: (typeof ID_MODES)[number]) {
    const preview = await this.preview(file, placementInput, idMode);
    if (preview.errorCount) {
      throw new BadRequestException(`${preview.errorCount === 1 ? "1 row has" : `${preview.errorCount} rows have`} errors. Fix the file and upload again.`);
    }
    return this.students.register({
      ...placementInput,
      idMode,
      rows: preview.rows.map((r) => studentRowSchema.parse(r.data)),
    });
  }
}
