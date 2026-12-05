/**
 * Starting academic setup: years, shifts, groups, categories, classes, sections, subjects and
 * exams with mark settings. With `students: true` it also adds 50 sample students and 1000 test
 * SMS credits, which is for development and tests only. Runs only when the institute has no
 * academic years yet, so it never touches a school that is already set up.
 */
import type { PrismaClient, Religion, SubjectType } from '@prisma/client';

const CLASS_NAMES_BN = ['প্রথম', 'দ্বিতীয়', 'তৃতীয়', 'চতুর্থ', 'পঞ্চম', 'ষষ্ঠ', 'সপ্তম', 'অষ্টম', 'নবম'];

type SubjectDef = [code: string, name: string, type?: SubjectType, canBeFourth?: boolean];

const PRIMARY: SubjectDef[] = [
  ['101', 'Bangla'],
  ['107', 'English'],
  ['109', 'Mathematics'],
  ['150', 'Bangladesh and Global Studies'],
  ['127', 'Science'],
  ['111', 'Religion and Moral Education'],
];
const JUNIOR: SubjectDef[] = [
  ['101', 'Bangla 1st Paper'],
  ['102', 'Bangla 2nd Paper'],
  ['107', 'English 1st Paper'],
  ['108', 'English 2nd Paper'],
  ['109', 'Mathematics'],
  ['127', 'Science'],
  ['150', 'Bangladesh and Global Studies'],
  ['154', 'Information and Communication Technology'],
  ['111', 'Religion and Moral Education'],
  ['134', 'Agriculture Studies', 'ELECTIVE'],
];
const NINE_COMMON: SubjectDef[] = [
  ['101', 'Bangla 1st Paper'],
  ['102', 'Bangla 2nd Paper'],
  ['107', 'English 1st Paper'],
  ['108', 'English 2nd Paper'],
  ['109', 'Mathematics'],
  ['154', 'Information and Communication Technology'],
  ['111', 'Religion and Moral Education'],
];
const NINE_BY_GROUP: Record<string, SubjectDef[]> = {
  Science: [
    ['136', 'Physics'],
    ['137', 'Chemistry'],
    ['138', 'Biology'],
    ['150', 'Bangladesh and Global Studies'],
    ['126', 'Higher Mathematics', 'OPTIONAL', true],
  ],
  'Business Studies': [
    ['146', 'Accounting'],
    ['143', 'Business Entrepreneurship'],
    ['152', 'Finance and Banking'],
    ['127', 'General Science'],
    ['134', 'Agriculture Studies', 'OPTIONAL', true],
  ],
  Humanities: [
    ['153', 'History of Bangladesh and World Civilization'],
    ['110', 'Geography and Environment'],
    ['140', 'Civics and Citizenship'],
    ['127', 'General Science'],
    ['134', 'Agriculture Studies', 'OPTIONAL', true],
  ],
};

const BOYS = ['Rahim Uddin', 'Karim Hasan', 'Tanvir Ahmed', 'Sakib Hossain', 'Arif Rahman', 'Nayeem Islam', 'Rakib Hasan', 'Fahim Chowdhury', 'Imran Hossain', 'Shuvo Das', 'Joy Barua', 'Mehedi Hasan', 'Rifat Karim', 'Sabbir Ahmed', 'Tamim Iqbal', 'Rony Gomes', 'Ashik Mahmud', 'Ripon Sarkar', 'Hasibul Alam', 'Tushar Roy', 'Nabil Haque', 'Arnob Saha', 'Siam Ahmed', 'Rafsan Jani', 'Mahin Uddin'];
const GIRLS = ['Fatema Akter', 'Nusrat Jahan', 'Sadia Islam', 'Tasnim Rahman', 'Mim Akter', 'Sumaiya Khatun', 'Riya Das', 'Jannatul Ferdous', 'Lamia Hossain', 'Priya Saha', 'Anika Tabassum', 'Sharmin Sultana', 'Tania Barua', 'Moumita Roy', 'Afsana Mimi', 'Rumana Ahmed', 'Nadia Chowdhury', 'Sanjida Haque', 'Ishrat Jahan', 'Mithila Gomes', 'Farhana Yasmin', 'Shamima Nasrin', 'Rupa Sarkar', 'Tahmina Begum', 'Ayesha Siddika'];
const FATHERS = ['Abdul Karim', 'Mohammad Ali', 'Abul Kalam', 'Nurul Islam', 'Jamal Uddin', 'Shahidul Haque', 'Anwar Hossain', 'Ratan Das'];
const MOTHERS = ['Rokeya Begum', 'Salma Khatun', 'Nasima Akter', 'Hasina Begum', 'Shirin Akter', 'Rina Das', 'Kohinur Begum', 'Laila Arjuman'];

function religionFor(name: string): Religion {
  if (/\b(Das|Saha|Roy|Sarkar)\b/.test(name)) return 'HINDUISM';
  if (/\bBarua\b/.test(name)) return 'BUDDHISM';
  if (/\bGomes\b/.test(name)) return 'CHRISTIANITY';
  return 'ISLAM';
}

export async function seedSampleAcademic(prisma: PrismaClient, instituteId: string, opts: { students: boolean }): Promise<void> {
  if (await prisma.academicYear.count({ where: { instituteId } })) {
    console.warn('  academic setup skipped: academic years already exist');
    return;
  }
  const t = { instituteId };

  const years = [];
  for (let y = 2022; y <= 2026; y++) {
    years.push(
      await prisma.academicYear.create({
        data: { ...t, name: String(y), serial: y, isActive: true, isCurrent: y === 2026, startDate: new Date(`${y}-01-01`), endDate: new Date(`${y}-12-31`) },
      }),
    );
  }
  const year = years[years.length - 1];

  const morning = await prisma.shift.create({ data: { ...t, name: 'Morning', nameBn: 'প্রভাতী', serial: 1 } });
  await prisma.shift.create({ data: { ...t, name: 'Day', nameBn: 'দিবা', serial: 2 } });

  const groups: Record<string, string> = {};
  for (const [i, [name, nameBn]] of [
    ['Science', 'বিজ্ঞান'],
    ['Business Studies', 'ব্যবসায় শিক্ষা'],
    ['Humanities', 'মানবিক'],
  ].entries()) {
    groups[name] = (await prisma.studyGroup.create({ data: { ...t, name, nameBn, serial: i + 1 } })).id;
  }

  const categories = [];
  for (const [i, [name, nameBn]] of [
    ['General', 'সাধারণ'],
    ['Freedom Fighter Quota', 'মুক্তিযোদ্ধা কোটা'],
    ['Staff Child', 'কর্মচারী সন্তান'],
    ['Full Free', 'সম্পূর্ণ বিনা বেতন'],
    ['Sponsored', 'স্পন্সরকৃত'],
  ].entries()) {
    const feeExempt = name === 'Full Free' || name === 'Sponsored';
    categories.push(await prisma.studentCategory.create({ data: { ...t, name, nameBn, serial: i + 1, feeExempt } }));
  }

  const sections: { id: string; classId: string; classNo: number; hasGroups: boolean }[] = [];
  for (let n = 1; n <= 9; n++) {
    const hasGroups = n === 9;
    const cls = await prisma.classLevel.create({
      data: { ...t, name: `Class ${n}`, nameBn: `${CLASS_NAMES_BN[n - 1]} শ্রেণি`, numericValue: n, serial: n, hasGroups },
    });
    for (const [i, name] of ['A', 'B'].entries()) {
      const s = await prisma.section.create({ data: { ...t, classId: cls.id, shiftId: morning.id, name, capacity: 50, serial: i + 1 } });
      sections.push({ id: s.id, classId: cls.id, classNo: n, hasGroups });
    }

    const defs: [SubjectDef[], string | null][] =
      n <= 5 ? [[PRIMARY, null]] : n <= 8 ? [[JUNIOR, null]] : [[NINE_COMMON, null], ...Object.entries(NINE_BY_GROUP).map(([g, list]) => [list, groups[g]] as [SubjectDef[], string])];
    for (const [list, groupId] of defs) {
      for (const [i, [code, name, type = 'COMPULSORY', canBeFourth = false]] of list.entries()) {
        await prisma.subject.create({ data: { ...t, classId: cls.id, groupId, code, name, type, canBeFourth, serial: i + 1 } });
      }
    }
  }

  if (opts.students) await seedSampleStudents(prisma, instituteId, year, morning.id, sections, groups, categories);
  await seedExams(prisma, instituteId, year.id);

  if (opts.students) {
    await prisma.smsLedger.create({ data: { ...t, type: 'GENERAL', delta: 1000, reason: 'Sample credit for testing' } });
    console.warn('  created sample data: 5 years, 9 classes, 18 sections, 3 groups, subjects, 7 exams, 50 students, 1000 test SMS credits');
  } else {
    console.warn('  created academic setup: 5 years, 9 classes, 18 sections, 3 groups, subjects, 7 exams (no students)');
  }
}

/** 50 students spread over the sections of the current year, alternating boys and girls. */
async function seedSampleStudents(
  prisma: PrismaClient,
  instituteId: string,
  year: { id: string; name: string },
  shiftId: string,
  sections: { id: string; classId: string; classNo: number; hasGroups: boolean }[],
  groups: Record<string, string>,
  categories: { id: string }[],
): Promise<void> {
  const t = { instituteId };
  const yy = year.name.slice(-2);
  const counters = new Map<number, number>();
  for (let i = 0; i < 50; i++) {
    const section = sections[i % sections.length];
    const isGirl = i % 2 === 1;
    const name = (isGirl ? GIRLS : BOYS)[Math.floor(i / 2) % 25];
    const roll = Math.floor(i / sections.length) + 1;
    const seq = (counters.get(section.classNo) ?? 0) + 1;
    counters.set(section.classNo, seq);
    const groupId = section.hasGroups ? Object.values(groups)[i % 3] : null;
    const mobile = `017${String(10000000 + i * 7919).slice(-8)}`;

    await prisma.student.create({
      data: {
        ...t,
        studentCode: `${yy}${String(section.classNo).padStart(2, '0')}${String(seq).padStart(3, '0')}`,
        name,
        gender: isGirl ? 'FEMALE' : 'MALE',
        religion: religionFor(name),
        mobile,
        guardianMobile: mobile,
        fatherName: FATHERS[i % FATHERS.length],
        motherName: MOTHERS[i % MOTHERS.length],
        presentAddress: { village: 'Puspokoli', upazila: 'Sadar', district: 'Dhaka' },
        enrollments: {
          create: {
            ...t,
            academicYearId: year.id,
            classId: section.classId,
            shiftId,
            sectionId: section.id,
            groupId,
            // A few Full Free (#3) and Sponsored (#4) students, who pay no fees.
            categoryId: categories[i === 7 ? 3 : i === 13 ? 4 : i % 10 === 0 ? 1 : 0].id,
            roll,
          },
        },
      },
    });
  }
  for (const [classNo, last] of counters) {
    await prisma.idSequence.create({ data: { ...t, prefix: `${yy}${String(classNo).padStart(2, '0')}`, lastValue: last } });
  }
}

/** The 7 exams of the current year. Every subject: CQ 70 (pass 23) + MCQ 30 (pass 10). */
async function seedExams(prisma: PrismaClient, instituteId: string, academicYearId: string): Promise<void> {
  const t = { instituteId };
  const codes = await prisma.shortCode.findMany({ where: { instituteId } });
  const cq = codes.find((c) => c.code === 'CQ');
  const mcq = codes.find((c) => c.code === 'MCQ');
  const examDefs: [string, 'TUTORIAL' | 'HALF_YEARLY' | 'YEARLY' | 'GRAND_FINAL'][] = [
    ['1st Tutorial', 'TUTORIAL'],
    ['2nd Tutorial', 'TUTORIAL'],
    ['Half Yearly', 'HALF_YEARLY'],
    ['3rd Tutorial', 'TUTORIAL'],
    ['4th Tutorial', 'TUTORIAL'],
    ['Yearly', 'YEARLY'],
    ['Grand Final', 'GRAND_FINAL'],
  ];
  const exams: Record<string, string> = {};
  for (const [i, [name, kind]] of examDefs.entries()) {
    exams[name] = (await prisma.exam.create({ data: { ...t, academicYearId, name, kind, serial: i + 1 } })).id;
  }
  if (cq && mcq) {
    const subjects = await prisma.subject.findMany({ where: { instituteId } });
    for (const name of ['Half Yearly', 'Yearly']) {
      for (const s of subjects) {
        const es = await prisma.examSubject.create({ data: { ...t, examId: exams[name], classId: s.classId, subjectId: s.id, serial: s.serial } });
        await prisma.markConfig.createMany({
          data: [
            { instituteId, examSubjectId: es.id, shortCodeId: cq.id, totalMark: 70, passMark: 23 },
            { instituteId, examSubjectId: es.id, shortCodeId: mcq.id, totalMark: 30, passMark: 10 },
          ],
        });
      }
    }
    await prisma.grandFinalWeight.createMany({
      data: [
        { instituteId, grandExamId: exams['Grand Final'], sourceExamId: exams['Half Yearly'], percent: 40 },
        { instituteId, grandExamId: exams['Grand Final'], sourceExamId: exams['Yearly'], percent: 60 },
      ],
    });
  }
}
