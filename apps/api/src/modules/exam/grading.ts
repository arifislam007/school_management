/**
 * Result calculation, following the Bangladesh GPA system:
 *  - A subject passes only if every part (CQ / MCQ / practical) reaches its pass mark and the
 *    subject percentage earns a passing grade. A failed subject gets GP 0.00 (F).
 *  - GPA = average GP of the compulsory subjects. Any failed compulsory subject → GPA 0.00.
 *  - The optional 4th subject adds only the GP above 2.00, and cannot fail the student.
 *  - GPA is capped at 5.00.
 * Pure functions: no database access, so they are easy to test and reuse.
 */

export interface GradeBand {
  min: number;
  max: number;
  letter: string;
  gp: number;
  remark?: string | null;
}

export const DEFAULT_GRADE_SCALE: GradeBand[] = [
  { min: 80, max: 100, letter: 'A+', gp: 5, remark: 'Excellent' },
  { min: 70, max: 79.99, letter: 'A', gp: 4, remark: 'Very good' },
  { min: 60, max: 69.99, letter: 'A-', gp: 3.5, remark: 'Good' },
  { min: 50, max: 59.99, letter: 'B', gp: 3, remark: 'Satisfactory' },
  { min: 40, max: 49.99, letter: 'C', gp: 2, remark: 'Average' },
  { min: 33, max: 39.99, letter: 'D', gp: 1, remark: 'Poor' },
  { min: 0, max: 32.99, letter: 'F', gp: 0, remark: 'Fail' },
];

export interface PartConfig {
  shortCodeId: string;
  code: string;
  total: number;
  pass: number;
  /** Percentage of this part counted in the subject total (e.g. 100). */
  acceptance: number;
}
export interface PartMark {
  obtained: number | null;
  absent: boolean;
}
export interface SubjectInput {
  subjectId: string;
  code: string;
  name: string;
  serial: number;
  isFourth: boolean;
  parts: { config: PartConfig; mark?: PartMark }[];
}
export interface PartOutcome {
  code: string;
  obtained: number | null;
  total: number;
  pass: number;
  absent: boolean;
  missing: boolean;
  passed: boolean;
}
export interface SubjectOutcome {
  subjectId: string;
  code: string;
  name: string;
  serial: number;
  isFourth: boolean;
  obtained: number;
  full: number;
  percentage: number;
  gp: number;
  letter: string;
  passed: boolean;
  missing: boolean;
  parts: PartOutcome[];
}
export interface StudentOutcome {
  totalObtained: number;
  totalFull: number;
  percentage: number;
  gpa: number;
  gpaWithoutFourth: number;
  letter: string;
  passed: boolean;
  failedSubjects: number;
  missingMarks: number;
  remark: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const sortedBands = (bands: GradeBand[]) => [...bands].sort((a, b) => b.min - a.min);

/** The band a percentage falls in (the highest band whose minimum it reaches). */
export function bandForPercent(percent: number, bands: GradeBand[] = DEFAULT_GRADE_SCALE): GradeBand {
  const sorted = sortedBands(bands);
  return sorted.find((b) => percent >= b.min) ?? sorted[sorted.length - 1];
}

/** The failing band (GP 0), used for failed subjects and failed results. */
export function failBand(bands: GradeBand[] = DEFAULT_GRADE_SCALE): GradeBand {
  return [...bands].sort((a, b) => a.gp - b.gp)[0];
}

/** Letter grade for a GPA: the band with the highest GP not above the GPA. */
export function bandForGpa(gpa: number, bands: GradeBand[] = DEFAULT_GRADE_SCALE): GradeBand {
  const byGp = [...bands].sort((a, b) => b.gp - a.gp);
  return byGp.find((b) => gpa >= b.gp) ?? failBand(bands);
}

export function subjectOutcome(input: SubjectInput, bands: GradeBand[] = DEFAULT_GRADE_SCALE): SubjectOutcome {
  let obtained = 0;
  let full = 0;
  let allPassed = true;
  let missing = false;
  const parts: PartOutcome[] = input.parts.map(({ config, mark }) => {
    const weight = config.acceptance / 100;
    full += config.total * weight;
    const isMissing = !mark || (!mark.absent && mark.obtained === null);
    const raw = mark && !mark.absent ? (mark.obtained ?? 0) : 0;
    obtained += raw * weight;
    const passed = !isMissing && !mark!.absent && raw >= config.pass;
    if (!passed) allPassed = false;
    if (isMissing) missing = true;
    return {
      code: config.code,
      obtained: mark && !mark.absent ? mark.obtained : null,
      total: config.total,
      pass: config.pass,
      absent: Boolean(mark?.absent),
      missing: isMissing,
      passed,
    };
  });
  obtained = round2(obtained);
  full = round2(full);
  const percentage = full > 0 ? round2((obtained / full) * 100) : 0;
  const band = bandForPercent(percentage, bands);
  const passed = parts.length > 0 && allPassed && band.gp > 0;
  const grade = passed ? band : failBand(bands);
  return {
    subjectId: input.subjectId,
    code: input.code,
    name: input.name,
    serial: input.serial,
    isFourth: input.isFourth,
    obtained,
    full,
    percentage,
    gp: grade.gp,
    letter: grade.letter,
    passed,
    missing,
    parts,
  };
}

export function studentOutcome(subjects: SubjectOutcome[], bands: GradeBand[] = DEFAULT_GRADE_SCALE): StudentOutcome {
  const compulsory = subjects.filter((s) => !s.isFourth);
  const fourth = subjects.find((s) => s.isFourth);
  const failed = compulsory.filter((s) => !s.passed).length;
  const sumGp = compulsory.reduce((n, s) => n + s.gp, 0);
  const n = compulsory.length;
  const bonus = fourth && fourth.passed ? Math.max(0, fourth.gp - 2) : 0;
  const passed = n > 0 && failed === 0;
  const gpa = passed ? Math.min(5, round2((sumGp + bonus) / n)) : 0;
  const gpaWithoutFourth = passed ? round2(sumGp / n) : 0;
  const totalObtained = round2(subjects.reduce((t, s) => t + s.obtained, 0));
  const totalFull = round2(subjects.reduce((t, s) => t + s.full, 0));
  const band = passed ? bandForGpa(gpa, bands) : failBand(bands);
  return {
    totalObtained,
    totalFull,
    percentage: totalFull > 0 ? round2((totalObtained / totalFull) * 100) : 0,
    gpa,
    gpaWithoutFourth,
    letter: band.letter,
    passed,
    failedSubjects: failed,
    missingMarks: subjects.filter((s) => s.missing).length,
    remark: band.remark ?? band.letter,
  };
}

/**
 * Grand Final subject from weighted exam percentages. Weights are re-scaled when a subject
 * was not in every exam. Passing needs a passing weighted percentage and no failed source.
 */
export function grandFinalSubject(
  base: Omit<SubjectOutcome, 'obtained' | 'full' | 'percentage' | 'gp' | 'letter' | 'passed' | 'missing' | 'parts'>,
  sources: { percent: number; weight: number; passed: boolean; missing: boolean; obtained: number; full: number }[],
  bands: GradeBand[] = DEFAULT_GRADE_SCALE,
): SubjectOutcome {
  const totalWeight = sources.reduce((t, s) => t + s.weight, 0);
  const percentage = totalWeight > 0 ? round2(sources.reduce((t, s) => t + s.percent * s.weight, 0) / totalWeight) : 0;
  const band = bandForPercent(percentage, bands);
  const passed = sources.length > 0 && sources.every((s) => s.passed) && band.gp > 0;
  const grade = passed ? band : failBand(bands);
  return {
    ...base,
    obtained: round2(sources.reduce((t, s) => t + (s.obtained * s.weight) / 100, 0)),
    full: round2(sources.reduce((t, s) => t + (s.full * s.weight) / 100, 0)),
    percentage,
    gp: grade.gp,
    letter: grade.letter,
    passed,
    missing: sources.some((s) => s.missing) || sources.length === 0,
    parts: [],
  };
}

export interface RankItem {
  key: string;
  passed: boolean;
  gpa: number;
  total: number;
  roll: number;
}

/** Merit positions 1..n: passed first, then GPA, then total marks, then roll. */
export function meritPositions(items: RankItem[]): Map<string, number> {
  const sorted = [...items].sort(
    (a, b) => Number(b.passed) - Number(a.passed) || b.gpa - a.gpa || b.total - a.total || a.roll - b.roll,
  );
  return new Map(sorted.map((it, i) => [it.key, i + 1]));
}
