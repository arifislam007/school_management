import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';

export interface SheetColumn<T> {
  header: string;
  width?: number;
  value: (row: T) => string | number | boolean | Date | null | undefined;
}

/** Builds a single-sheet .xlsx with a styled, frozen header row. */
export async function buildWorkbook<T>(
  sheetName: string,
  columns: SheetColumn<T>[],
  rows: T[],
  options: { title?: string } = {},
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'School Management System';
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  let headerRow = 1;
  if (options.title) {
    ws.addRow([options.title]).font = { bold: true, size: 13 };
    ws.mergeCells(1, 1, 1, Math.max(columns.length, 1));
    headerRow = 2;
  }
  ws.addRow(columns.map((c) => c.header));
  const header = ws.getRow(headerRow);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  columns.forEach((c, i) => (ws.getColumn(i + 1).width = c.width ?? 16));
  for (const row of rows) ws.addRow(columns.map((c) => c.value(row) ?? ''));
  ws.views = [{ state: 'frozen', ySplit: headerRow }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Reads a cell as text, whatever Excel stored (rich text, formula result, number, date). */
export function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((r) => r.text).join('').trim();
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    if ('text' in value) return String(value.text).trim();
    if ('hyperlink' in value) return String((value as { hyperlink: string }).hyperlink).trim();
  }
  return String(value).trim();
}

export interface ParsedSheet {
  headers: string[];
  /** Each row keyed by header text, with its 1-based sheet row number. */
  rows: { rowNumber: number; values: Record<string, string> }[];
}

/** Reads the first sheet of an .xlsx or a .csv upload into header-keyed rows. */
export async function parseSpreadsheet(buffer: Buffer, fileName: string, maxRows = 20000): Promise<ParsedSheet> {
  const wb = new ExcelJS.Workbook();
  let ws: ExcelJS.Worksheet | undefined;
  try {
    if (/\.csv$/i.test(fileName)) {
      // Strip a UTF-8 BOM (Excel adds one when saving CSV as UTF-8).
      const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
      ws = await wb.csv.read(Readable.from([text]));
    } else if (/\.xlsx$/i.test(fileName)) {
      await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
      ws = wb.worksheets.find((s) => s.rowCount > 0) ?? wb.worksheets[0];
    } else {
      throw new BadRequestException('Upload an .xlsx or .csv file');
    }
  } catch (err) {
    if (err instanceof BadRequestException) throw err;
    throw new BadRequestException('This file could not be read. Save it as .xlsx or UTF-8 .csv and try again.');
  }
  if (!ws) throw new BadRequestException('The file has no sheets');

  const headers: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => (headers[col - 1] = cellText(cell.value)));
  const clean = headers.map((h) => h ?? '');
  if (!clean.some(Boolean)) throw new BadRequestException('The first row must contain column headers');

  const rows: ParsedSheet['rows'] = [];
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const values: Record<string, string> = {};
    clean.forEach((h, i) => {
      if (h) values[h] = cellText(row.getCell(i + 1).value);
    });
    if (Object.values(values).some((v) => v !== '')) rows.push({ rowNumber, values });
  });
  if (rows.length > maxRows) throw new BadRequestException(`Too many rows (${rows.length}). The limit is ${maxRows}.`);
  return { headers: clean.filter(Boolean), rows };
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
