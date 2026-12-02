import type { studentRowSchema } from '@school/shared';
import type { z } from 'zod';

export type StudentRow = z.output<typeof studentRowSchema>;
/** The fields the clash checks need. `roll` may be NaN for a row whose roll could not be read. */
export type RowKeys = Pick<StudentRow, 'roll' | 'registrationNo' | 'studentCode'>;
/** Errors keyed by row index, then field name. */
export type RowErrors = Record<number, Record<string, string[]>>;

export interface ExistingState {
  /** Rolls already used in the section for the year. */
  takenRolls: Set<number>;
  /** Registration numbers already used in the institute (lower-cased). */
  takenRegistrationNos: Set<string>;
  /** Student IDs already used in the institute (lower-cased). */
  takenCodes: Set<string>;
}

function add(errors: RowErrors, row: number, field: string, message: string) {
  ((errors[row] ??= {})[field] ??= []).push(message);
}

/**
 * Checks a batch of registration rows against each other and against existing data.
 * Pure function so it can be unit tested and shared by the form and Excel import.
 */
export function checkStudentRows(rows: RowKeys[], idMode: 'AUTO' | 'CUSTOM', existing: ExistingState): RowErrors {
  const errors: RowErrors = {};
  const seenRolls = new Map<number, number>();
  const seenRegs = new Map<string, number>();
  const seenCodes = new Map<string, number>();

  rows.forEach((row, i) => {
    if (Number.isInteger(row.roll)) {
      if (existing.takenRolls.has(row.roll)) add(errors, i, 'roll', `Roll ${row.roll} is already taken in this section`);
      const rollAt = seenRolls.get(row.roll);
      if (rollAt !== undefined) add(errors, i, 'roll', `Roll ${row.roll} is repeated (row ${rollAt + 1})`);
      else seenRolls.set(row.roll, i);
    }

    if (row.registrationNo) {
      const key = row.registrationNo.toLowerCase();
      if (existing.takenRegistrationNos.has(key)) add(errors, i, 'registrationNo', 'Registration no. is already used');
      const regAt = seenRegs.get(key);
      if (regAt !== undefined) add(errors, i, 'registrationNo', `Repeated (row ${regAt + 1})`);
      else seenRegs.set(key, i);
    }

    if (idMode === 'CUSTOM') {
      if (!row.studentCode) {
        add(errors, i, 'studentCode', 'Student ID is required in custom ID mode');
      } else {
        const key = row.studentCode.toLowerCase();
        if (existing.takenCodes.has(key)) add(errors, i, 'studentCode', 'Student ID is already used');
        const codeAt = seenCodes.get(key);
        if (codeAt !== undefined) add(errors, i, 'studentCode', `Repeated (row ${codeAt + 1})`);
        else seenCodes.set(key, i);
      }
    }
  });
  return errors;
}

/** Turns row errors into the API's `{ "rows.3.roll": [...] }` error format. */
export function flattenRowErrors(errors: RowErrors): Record<string, string[]> {
  const flat: Record<string, string[]> = {};
  for (const [row, fields] of Object.entries(errors)) {
    for (const [field, messages] of Object.entries(fields)) flat[`rows.${row}.${field}`] = messages;
  }
  return flat;
}

/** Auto student ID: 2-digit year + 2-digit class + running number, e.g. 2606001. */
export function buildAutoCode(yearName: string, classNumber: number, seq: number): string {
  const digits = yearName.replace(/\D/g, '');
  const yy = (digits.slice(-2) || '00').padStart(2, '0');
  return `${yy}${String(classNumber).padStart(2, '0')}${String(seq).padStart(3, '0')}`;
}
