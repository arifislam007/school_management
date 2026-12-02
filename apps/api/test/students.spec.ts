import { studentRowSchema } from '@school/shared';
import { normalizeImportRow } from '../src/modules/academic/students/student-import.service';
import { buildAutoCode, checkStudentRows, flattenRowErrors } from '../src/modules/academic/students/student-rows';

const row = (over: Record<string, unknown> = {}) =>
  studentRowSchema.parse({ name: 'Rahim', roll: 1, religion: 'ISLAM', gender: 'MALE', ...over });
const empty = () => ({ takenRolls: new Set<number>(), takenRegistrationNos: new Set<string>(), takenCodes: new Set<string>() });

describe('checkStudentRows', () => {
  it('accepts a clean batch', () => {
    expect(checkStudentRows([row({ roll: 1 }), row({ roll: 2 })], 'AUTO', empty())).toEqual({});
  });

  it('flags rolls repeated in the batch or already taken', () => {
    const existing = { ...empty(), takenRolls: new Set([5]) };
    const errors = checkStudentRows([row({ roll: 1 }), row({ roll: 1 }), row({ roll: 5 })], 'AUTO', existing);
    expect(errors[0]).toBeUndefined();
    expect(errors[1].roll[0]).toMatch(/repeated \(row 1\)/);
    expect(errors[2].roll[0]).toMatch(/already taken/);
  });

  it('flags duplicate registration numbers case-insensitively', () => {
    const existing = { ...empty(), takenRegistrationNos: new Set(['reg-9']) };
    const errors = checkStudentRows(
      [row({ roll: 1, registrationNo: 'R1' }), row({ roll: 2, registrationNo: 'r1' }), row({ roll: 3, registrationNo: 'REG-9' })],
      'AUTO',
      existing,
    );
    expect(errors[1].registrationNo).toBeDefined();
    expect(errors[2].registrationNo[0]).toMatch(/already used/);
  });

  it('requires unique student IDs only in custom mode', () => {
    const rows = [row({ roll: 1 }), row({ roll: 2, studentCode: 'S1' }), row({ roll: 3, studentCode: 's1' })];
    expect(checkStudentRows(rows, 'AUTO', empty())).toEqual({});
    const errors = checkStudentRows(rows, 'CUSTOM', empty());
    expect(errors[0].studentCode[0]).toMatch(/required/);
    expect(errors[2].studentCode[0]).toMatch(/Repeated/);
  });

  it('skips rows whose roll could not be read, but still checks their other keys', () => {
    const errors = checkStudentRows(
      [{ roll: NaN, registrationNo: 'R1' }, { roll: NaN, registrationNo: 'r1' }],
      'AUTO',
      empty(),
    );
    expect(errors[0]).toBeUndefined();
    expect(errors[1].roll).toBeUndefined();
    expect(errors[1].registrationNo).toBeDefined();
  });

  it('flattens errors to the API format', () => {
    expect(flattenRowErrors({ 2: { roll: ['bad'] } })).toEqual({ 'rows.2.roll': ['bad'] });
  });
});

describe('buildAutoCode', () => {
  it('uses 2-digit year, 2-digit class and a running number', () => {
    expect(buildAutoCode('2026', 6, 1)).toBe('2606001');
    expect(buildAutoCode('2025-26', 10, 1234)).toBe('26101234');
  });
});

describe('normalizeImportRow', () => {
  it('restores the leading zero Excel drops from mobile numbers', () => {
    expect(normalizeImportRow({ mobile: '1712345678' }).mobile).toBe('01712345678');
    expect(normalizeImportRow({ mobile: '017-1234 5678' }).mobile).toBe('01712345678');
  });

  it('understands English and Bangla gender/religion words', () => {
    const r = normalizeImportRow({ gender: 'ছাত্রী', religion: 'Hindu' });
    expect(r.gender).toBe('FEMALE');
    expect(r.religion).toBe('HINDUISM');
    expect(normalizeImportRow({ gender: 'm', religion: 'ইসলাম' })).toMatchObject({ gender: 'MALE', religion: 'ISLAM' });
  });

  it('produces input the registration schema accepts', () => {
    const parsed = studentRowSchema.safeParse(
      normalizeImportRow({ name: 'Mim', roll: '7', mobile: '1812345678', gender: 'Female', religion: 'Islam' }),
    );
    expect(parsed.success).toBe(true);
  });
});
