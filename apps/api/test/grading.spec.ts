import {
  bandForGpa,
  bandForPercent,
  grandFinalSubject,
  meritPositions,
  studentOutcome,
  subjectOutcome,
  type SubjectInput,
} from '../src/modules/exam/grading';

const cq = { shortCodeId: 'cq', code: 'CQ', total: 70, pass: 23, acceptance: 100 };
const mcq = { shortCodeId: 'mcq', code: 'MCQ', total: 30, pass: 10, acceptance: 100 };

function subject(id: string, cqMark: number | null, mcqMark: number | null, opts: Partial<SubjectInput> = {}): SubjectInput {
  return {
    subjectId: id,
    code: id,
    name: id,
    serial: 0,
    isFourth: false,
    parts: [
      { config: cq, mark: cqMark === null ? undefined : { obtained: cqMark, absent: false } },
      { config: mcq, mark: mcqMark === null ? undefined : { obtained: mcqMark, absent: false } },
    ],
    ...opts,
  };
}

describe('grade bands', () => {
  it('maps percentages to the Bangladesh scale', () => {
    expect(bandForPercent(80).letter).toBe('A+');
    expect(bandForPercent(79.99).letter).toBe('A');
    expect(bandForPercent(33).letter).toBe('D');
    expect(bandForPercent(32.99).letter).toBe('F');
  });
  it('maps a GPA to a letter', () => {
    expect(bandForGpa(5).letter).toBe('A+');
    expect(bandForGpa(4.99).letter).toBe('A');
    expect(bandForGpa(3.5).letter).toBe('A-');
    expect(bandForGpa(1.2).letter).toBe('D');
  });
});

describe('subjectOutcome', () => {
  it('adds the parts and grades the percentage', () => {
    const s = subjectOutcome(subject('ban', 60, 25));
    expect(s).toMatchObject({ obtained: 85, full: 100, percentage: 85, letter: 'A+', gp: 5, passed: true });
  });
  it('fails a subject when one part is below its pass mark, even with a high total', () => {
    const s = subjectOutcome(subject('ban', 70, 9));
    expect(s.percentage).toBe(79);
    expect(s).toMatchObject({ passed: false, gp: 0, letter: 'F' });
  });
  it('treats absence as failing that part', () => {
    const s = subjectOutcome({ ...subject('ban', 60, 25), parts: [{ config: cq, mark: { obtained: null, absent: true } }, { config: mcq, mark: { obtained: 25, absent: false } }] });
    expect(s).toMatchObject({ passed: false, obtained: 25, missing: false });
    expect(s.parts[0].absent).toBe(true);
  });
  it('flags missing marks', () => {
    expect(subjectOutcome(subject('ban', 60, null))).toMatchObject({ missing: true, passed: false });
  });
  it('applies acceptance percentage', () => {
    const s = subjectOutcome({
      ...subject('x', 0, 0),
      parts: [{ config: { shortCodeId: 'w', code: 'W', total: 100, pass: 33, acceptance: 70 }, mark: { obtained: 80, absent: false } }],
    });
    expect(s).toMatchObject({ obtained: 56, full: 70, percentage: 80, letter: 'A+' });
  });
});

describe('studentOutcome (GPA rules)', () => {
  const ban = subjectOutcome(subject('ban', 60, 25)); // A+ 5
  const eng = subjectOutcome(subject('eng', 45, 20)); // 65 → A- 3.5
  const math = subjectOutcome(subject('math', 50, 22)); // 72 → A 4
  it('averages compulsory GP', () => {
    const r = studentOutcome([ban, eng, math]);
    expect(r.gpa).toBe(4.17);
    expect(r).toMatchObject({ letter: 'A', passed: true, failedSubjects: 0, totalObtained: 222 });
  });
  it('any failed compulsory subject makes the GPA 0.00', () => {
    const failed = subjectOutcome(subject('sci', 20, 9));
    const r = studentOutcome([ban, eng, math, failed]);
    expect(r).toMatchObject({ gpa: 0, gpaWithoutFourth: 0, letter: 'F', passed: false, failedSubjects: 1 });
  });
  it('4th subject adds only the GP above 2.00', () => {
    const fourth = subjectOutcome(subject('hmath', 60, 25, { isFourth: true })); // GP 5 → +3
    const r = studentOutcome([ban, eng, math, fourth]);
    expect(r.gpa).toBe(5); // (12.5 + 3) / 3 = 5.17 → capped at 5
    expect(r.gpaWithoutFourth).toBe(4.17);
  });
  it('a 4th subject at or below 2.00 adds nothing', () => {
    const fourth = subjectOutcome(subject('agri', 30, 12, { isFourth: true })); // 42 → C 2.00
    expect(studentOutcome([ban, eng, math, fourth]).gpa).toBe(4.17);
  });
  it('a failed 4th subject does not fail the student', () => {
    const fourth = subjectOutcome(subject('agri', 10, 2, { isFourth: true }));
    const r = studentOutcome([ban, eng, math, fourth]);
    expect(r).toMatchObject({ passed: true, gpa: 4.17, failedSubjects: 0 });
  });
  it('a 4th subject bonus can lift but never exceed 5.00', () => {
    const b = subjectOutcome(subject('b', 48, 20)); // 68 → 3.5
    const fourth = subjectOutcome(subject('f', 60, 25, { isFourth: true })); // +3
    expect(studentOutcome([b, fourth]).gpa).toBe(5);
  });
});

describe('Grand Final and merit', () => {
  it('weights exam percentages and re-scales missing weights', () => {
    const base = { subjectId: 'ban', code: 'ban', name: 'Bangla', serial: 0, isFourth: false };
    const gf = grandFinalSubject(base, [
      { percent: 80, weight: 25, passed: true, missing: false, obtained: 80, full: 100 },
      { percent: 60, weight: 75, passed: true, missing: false, obtained: 60, full: 100 },
    ]);
    expect(gf).toMatchObject({ percentage: 65, letter: 'A-', passed: true });
    const partial = grandFinalSubject(base, [{ percent: 70, weight: 25, passed: true, missing: false, obtained: 70, full: 100 }]);
    expect(partial.percentage).toBe(70);
    const failedSource = grandFinalSubject(base, [
      { percent: 90, weight: 50, passed: true, missing: false, obtained: 90, full: 100 },
      { percent: 30, weight: 50, passed: false, missing: false, obtained: 30, full: 100 },
    ]);
    expect(failedSource.passed).toBe(false);
  });
  it('ranks passed students first, then GPA, total and roll', () => {
    const pos = meritPositions([
      { key: 'a', passed: false, gpa: 0, total: 900, roll: 1 },
      { key: 'b', passed: true, gpa: 4.5, total: 700, roll: 2 },
      { key: 'c', passed: true, gpa: 5, total: 650, roll: 3 },
      { key: 'd', passed: true, gpa: 4.5, total: 720, roll: 4 },
      { key: 'e', passed: true, gpa: 4.5, total: 720, roll: 0 },
    ]);
    expect(['c', 'e', 'd', 'b', 'a'].map((k) => pos.get(k))).toEqual([1, 2, 3, 4, 5]);
  });
});
