const { check, call, suite, waitJob, makeUser, form } = require('./lib');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async function examSuite() {
  suite('Exams and results');
  const o = (await call('GET', '/academic/setup/options')).data;
  const year = o.years.find((y) => y.isCurrent);
  const cls = (n) => o.classes.find((c) => c.numericValue === n && c.name === `Class ${n}`);
  const sec = (n, name) => o.sections.find((s) => s.classId === cls(n).id && s.name === name);

  // ---------------- settings
  const exams = (await call('GET', `/exams?academicYearId=${year.id}`)).data;
  const hy = exams.find((e) => e.name === 'Half Yearly');
  const yearly = exams.find((e) => e.name === 'Yearly');
  const gf = exams.find((e) => e.name === 'Grand Final');
  check('sample year has the 7 exams incl. Grand Final', exams.length === 7 && gf?.kind === 'GRAND_FINAL');
  const scale = (await call('GET', '/exams/grade-scale')).data;
  check('default Bangladesh grade scale is set', scale.ranges.length === 7 && scale.ranges[0].letter === 'A+');
  const overlap = await call('PUT', '/exams/grade-scale', { name: 'bad', ranges: [{ minPercent: 0, maxPercent: 50, letter: 'F', gp: 0 }, { minPercent: 40, maxPercent: 100, letter: 'A', gp: 5 }] });
  check('overlapping grade ranges are refused', overlap.status === 400);
  const codes = (await call('GET', '/exams/short-codes')).data;
  const CQ = codes.find((c) => c.code === 'CQ').id;
  const MCQ = codes.find((c) => c.code === 'MCQ').id;

  const c2 = cls(2);
  const cfg = (await call('GET', `/exams/${hy.id}/config?classId=${c2.id}`)).data;
  const included = cfg.subjects.filter((s) => s.included);
  check('class 2 Half Yearly has its subjects configured with CQ + MCQ', included.length === 6 && included.every((s) => s.parts.length === 2));
  const badCfg = await call('PUT', `/exams/${hy.id}/config`, { classId: c2.id, subjects: [{ subjectId: included[0].subjectId, parts: [{ shortCodeId: CQ, totalMark: 50, passMark: 60 }] }] });
  check('pass mark above total is refused', badCfg.status === 400);

  // ---------------- mark entry
  const s2A = sec(2, 'A');
  const bangla = included[0];
  const english = included[1];
  const grid = (await call('GET', `/exams/${hy.id}/marks?sectionId=${s2A.id}&subjectId=${bangla.subjectId}`)).data;
  check('mark grid lists the section students and parts', grid.students.length >= 2 && grid.parts.length === 2);
  const [st0, st1, st2] = grid.students;
  const over = await call('PUT', `/exams/${hy.id}/marks`, { sectionId: s2A.id, subjectId: bangla.subjectId, marks: [{ studentId: st0.studentId, shortCodeId: CQ, obtained: 71 }] });
  check('a mark above the part total is refused', over.status === 400);
  const outsider = (await call('GET', `/exams/${hy.id}/marks?sectionId=${sec(2, 'B').id}&subjectId=${bangla.subjectId}`)).data.students[0];
  check('a student from another section is refused', (await call('PUT', `/exams/${hy.id}/marks`, { sectionId: s2A.id, subjectId: bangla.subjectId, marks: [{ studentId: outsider.studentId, shortCodeId: CQ, obtained: 50 }] })).status === 400);

  // st0: 60+25 everywhere → A+; st1: 45+20 → 65% A-; st2 (if any): fails MCQ in English.
  for (const sub of included) {
    const marks = [
      { studentId: st0.studentId, shortCodeId: CQ, obtained: 60 }, { studentId: st0.studentId, shortCodeId: MCQ, obtained: 25 },
      { studentId: st1.studentId, shortCodeId: CQ, obtained: 45 }, { studentId: st1.studentId, shortCodeId: MCQ, obtained: 20 },
    ];
    if (st2) marks.push({ studentId: st2.studentId, shortCodeId: CQ, obtained: 65 }, { studentId: st2.studentId, shortCodeId: MCQ, obtained: sub === english ? 9 : 28 });
    await call('PUT', `/exams/${hy.id}/marks`, { sectionId: s2A.id, subjectId: sub.subjectId, marks });
    await call('PUT', `/exams/${yearly.id}/marks`, { sectionId: s2A.id, subjectId: sub.subjectId, marks }).catch(() => null);
  }
  const absentMark = await call('PUT', `/exams/${hy.id}/marks`, { sectionId: s2A.id, subjectId: bangla.subjectId, marks: [{ studentId: st1.studentId, shortCodeId: CQ, obtained: 45, isAbsent: false }] });
  check('save marks', absentMark.status === 200);

  // ---------------- teacher limits
  const subjT = await makeUser('e2e_exam_subject_t', ['SubjectTeacher']);
  await call('POST', '/academic/setup/teacher-assignments', { academicYearId: year.id, teacherId: subjT.id, sectionId: s2A.id, subjectId: bangla.subjectId });
  check('subject teacher can open their own subject', (await call('GET', `/exams/${hy.id}/marks?sectionId=${s2A.id}&subjectId=${bangla.subjectId}`, undefined, { token: subjT.token })).status === 200);
  check('subject teacher cannot open another subject', (await call('GET', `/exams/${hy.id}/marks?sectionId=${s2A.id}&subjectId=${english.subjectId}`, undefined, { token: subjT.token })).status === 403);
  check('subject teacher cannot save another subject', (await call('PUT', `/exams/${hy.id}/marks`, { sectionId: s2A.id, subjectId: english.subjectId, marks: [{ studentId: st0.studentId, shortCodeId: CQ, obtained: 1 }] }, { token: subjT.token })).status === 403);
  const classT = await makeUser('e2e_exam_class_t', ['ClassTeacher']);
  await call('POST', '/academic/setup/teacher-assignments', { academicYearId: year.id, teacherId: classT.id, sectionId: sec(2, 'B').id, isClassTeacher: true });
  check('class teacher can enter any subject of their section', (await call('GET', `/exams/${hy.id}/marks?sectionId=${sec(2, 'B').id}&subjectId=${english.subjectId}`, undefined, { token: classT.token })).status === 200);
  check('class teacher cannot enter marks for another section', (await call('GET', `/exams/${hy.id}/marks?sectionId=${s2A.id}&subjectId=${english.subjectId}`, undefined, { token: classT.token })).status === 403);
  check('teachers cannot process results', (await call('POST', `/exams/${hy.id}/process`, { classId: c2.id }, { token: classT.token })).status === 403);

  // ---------------- processing
  const proc = await call('POST', `/exams/${hy.id}/process`, { classId: c2.id });
  check('process class results', proc.status === 201 && proc.data.students > 2, JSON.stringify(proc.data));
  check('missing marks (section B) are reported', proc.data.missingSubjectMarks > 0);
  const results = (await call('GET', `/exams/${hy.id}/results?classId=${c2.id}&sectionId=${s2A.id}`)).data;
  const r0 = results.find((r) => r.studentId === st0.studentId);
  const r1 = results.find((r) => r.studentId === st1.studentId);
  check('all A+ gives GPA 5.00 (A+), position 1', r0.gpa === 5 && r0.letter === 'A+' && r0.meritSection === 1 && r0.passed);
  check('65% everywhere gives GPA 3.50 (A-)', r1.gpa === 3.5 && r1.letter === 'A-' && r1.meritSection === 2);
  if (st2) {
    const r2 = results.find((r) => r.studentId === st2.studentId);
    check('failing one MCQ part gives GPA 0.00 (F) despite a high total', r2.gpa === 0 && r2.letter === 'F' && !r2.passed && r2.failedSubjects === 1 && r2.totalObtained > r1.totalObtained);
    check('failed student ranks after passed students', r2.meritSection === 3);
  }
  const bRes = (await call('GET', `/exams/${hy.id}/results?classId=${c2.id}&sectionId=${sec(2, 'B').id}`)).data;
  check('students without marks are processed as failed with missing marks', bRes.every((r) => !r.passed && r.missingMarks > 0));

  await call('PUT', `/exams/${hy.id}/marks`, { sectionId: s2A.id, subjectId: bangla.subjectId, marks: [{ studentId: st1.studentId, shortCodeId: CQ, obtained: 58 }] });
  const proc2 = await call('POST', `/exams/${hy.id}/process`, { classId: c2.id });
  const r1b = (await call('GET', `/exams/${hy.id}/results?classId=${c2.id}&sectionId=${s2A.id}`)).data.find((r) => r.studentId === st1.studentId);
  check('re-processing replaces results (new version, updated GPA)', proc2.data.version === proc.data.version + 1 && proc2.data.students === proc.data.students && r1b.gpa > 3.5);

  const sheet = (await call('GET', `/exams/${hy.id}/results/${st0.studentId}`)).data;
  check('mark sheet has subjects with CQ/MCQ parts', sheet.subjects.length === 6 && sheet.subjects[0].parts.length === 2 && sheet.className === 'Class 2');

  // ---------------- reports
  for (const type of ['results', 'merit', 'failed', 'at-a-glance', 'grading', 'subject-grading', 'pass-fail', 'unassigned', 'tabulation']) {
    const rep = await call('GET', `/exams/${hy.id}/reports/${type}?classId=${c2.id}`);
    check(`report: ${type}`, rep.status === 200 && rep.data.columns.length > 0 && Array.isArray(rep.data.rows), rep.data.message);
  }
  const glance = (await call('GET', `/exams/${hy.id}/reports/at-a-glance?classId=${c2.id}`)).data;
  const total = glance.rows.reduce((t, r) => t + r.total, 0);
  check('result at a glance adds up', total === proc2.data.students && glance.rows.reduce((t, r) => t + r.passed + r.failed, 0) === total);
  const meritSec = (await call('GET', `/exams/${hy.id}/reports/merit?classId=${c2.id}&scope=section`)).data;
  check('merit list by section starts at 1 in each section', meritSec.rows.filter((r) => r.position === 1).length === 2);
  check('unknown report type is refused', (await call('GET', `/exams/${hy.id}/reports/secret`)).status === 400);
  const ex = await call('POST', `/exams/reports/export?examId=${hy.id}`, { report: 'tabulation', params: { classId: c2.id } });
  check('exam report exports to Excel', (await waitJob(ex.data.id)).status === 'SUCCEEDED');

  // ---------------- PDFs: result cards and tabulation sheets
  const isPdf = (r) => r.status === 200 && Buffer.isBuffer(r.data) && r.data.subarray(0, 5).toString() === '%PDF-' && r.data.length > 5000;
  const card = await call('GET', `/exams/${hy.id}/pdf?kind=result-cards&studentId=${st0.studentId}`);
  check('one student result card opens as PDF', isPdf(card) && (card.headers.get('content-type') || '').includes('application/pdf'), `${card.status} ${String(card.data).slice(0, 120)}`);
  check('result card in Bangla renders', isPdf(await call('GET', `/exams/${hy.id}/pdf?kind=result-cards&studentId=${st0.studentId}&lang=bn`)));
  check('one student tabulation row renders', isPdf(await call('GET', `/exams/${hy.id}/pdf?kind=tabulation&studentId=${st0.studentId}`)));
  check('direct PDF without a student is refused (use export)', (await call('GET', `/exams/${hy.id}/pdf?kind=tabulation&classId=${c2.id}`)).status === 400);
  check('direct PDF needs a valid kind', (await call('GET', `/exams/${hy.id}/pdf?kind=passwords&studentId=${st0.studentId}`)).status === 400);
  const unprocessed = await call('GET', `/exams/${yearly.id}/pdf?kind=result-cards&studentId=${st0.studentId}`);
  check('PDF for an unprocessed exam explains why', unprocessed.status === 404 && /Process/.test(unprocessed.data.message));
  for (const [label, body] of [
    ['section result cards', { examId: hy.id, kind: 'result-cards', classId: c2.id, sectionId: s2A.id }],
    ['class tabulation sheet', { examId: hy.id, kind: 'tabulation', classId: c2.id }],
    ['section tabulation sheet in Bangla', { examId: hy.id, kind: 'tabulation', classId: c2.id, sectionId: s2A.id, lang: 'bn' }],
  ]) {
    const job = await call('POST', '/exams/pdf/export', body);
    const done = await waitJob(job.data.id, 120_000);
    const file = done.status === 'SUCCEEDED' ? await call('GET', `/jobs/${job.data.id}/download`) : { status: 0 };
    check(`export ${label} as PDF (My downloads)`, done.status === 'SUCCEEDED' && isPdf(file), JSON.stringify(done).slice(0, 200));
  }
  // admit cards: with a routine for two subjects, for one student and for a section
  const routineSave = await call('PUT', `/exams/${hy.id}/routine`, {
    classId: c2.id,
    items: [
      { subjectId: bangla.subjectId, date: '2026-06-01', startTime: '10:00', endTime: '13:00', room: '101' },
      { subjectId: english.subjectId, date: '2026-06-02', startTime: '10:00', endTime: '13:00' },
    ],
  });
  check('exam routine is saved for admit cards', routineSave.status === 200, JSON.stringify(routineSave.data).slice(0, 200));
  await call('PUT', `/exams/${hy.id}/admit`, { admitInstructions: 'Bring this card and a pen.', admitOpen: true });
  check('one student admit card opens as PDF', isPdf(await call('GET', `/exams/${hy.id}/pdf?kind=admit-cards&studentId=${st0.studentId}`)));
  check('admit card in Bangla renders', isPdf(await call('GET', `/exams/${hy.id}/pdf?kind=admit-cards&studentId=${st0.studentId}&lang=bn`)));
  const admitJob = await call('POST', '/exams/pdf/export', { examId: hy.id, kind: 'admit-cards', classId: c2.id, sectionId: s2A.id });
  const admitDone = await waitJob(admitJob.data.id, 120_000);
  check('section admit cards export as PDF', admitDone.status === 'SUCCEEDED' && admitDone.result?.students > 0 && isPdf(await call('GET', `/jobs/${admitJob.data.id}/download`)), JSON.stringify(admitDone).slice(0, 200));
  const noStudents = await call('POST', '/exams/pdf/export', { examId: hy.id, kind: 'admit-cards', classId: c2.id, sectionId: sec(3, 'A').id });
  const noStudentsDone = await waitJob(noStudents.data.id, 60_000);
  check('admit cards for a section of another class fail clearly', noStudentsDone.status === 'FAILED' && /No students/.test(noStudentsDone.error || ''), JSON.stringify(noStudentsDone).slice(0, 200));
  // ---------------- signatures on printed documents
  const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const imageCount = (buf) => (buf.toString('latin1').match(/\/Subtype\s*\/Image/g) || []).length;
  const sB = sec(2, 'B');
  const bStudent = (await call('GET', `/exams/${hy.id}/results?classId=${c2.id}&sectionId=${sB.id}`)).data[0];
  const cardBefore = await call('GET', `/exams/${hy.id}/pdf?kind=result-cards&studentId=${bStudent.studentId}`);
  check('signature upload refuses a non-image', (await call('POST', '/institute/head-signature', form({}, { buffer: Buffer.from('not an image'), name: 's.png' }))).status === 400);
  check('head teacher signature uploads', (await call('POST', '/institute/head-signature', form({}, { buffer: PNG1, name: 's.png' }))).status === 201);
  const inst = (await call('GET', '/institute')).data;
  check('head teacher name is saved with the profile', (await call('PUT', '/institute', { name: inst.name, headTeacherName: 'Md. Rahman' })).status === 200);
  check('head teacher signature can be viewed', (await call('GET', '/institute/head-signature')).status === 200);
  check('class teacher uploads their own signature', (await call('POST', '/users/me/signature', form({}, { buffer: PNG1, name: 's.png' }), { token: classT.token })).status === 201);
  check('teacher sees their own signature', (await call('GET', '/users/me/signature', undefined, { token: classT.token })).status === 200);
  check("a teacher cannot change another user's signature", (await call('POST', `/users/${classT.id}/signature`, form({}, { buffer: PNG1, name: 's.png' }), { token: subjT.token })).status === 403);
  const sigUsers = (await call('GET', '/users?search=e2e_exam_class_t')).data.items;
  check('user list shows who has a signature', sigUsers[0]?.hasSignature === true);
  const cardAfter = await call('GET', `/exams/${hy.id}/pdf?kind=result-cards&studentId=${bStudent.studentId}`);
  check('result card prints head + class teacher signatures', isPdf(cardAfter) && imageCount(cardAfter.data) >= imageCount(cardBefore.data) + 2, `${imageCount(cardBefore.data)} -> ${imageCount(cardAfter.data)}`);
  const admitSig = await call('GET', `/exams/${hy.id}/pdf?kind=admit-cards&studentId=${bStudent.studentId}`);
  check('admit card prints the signatures too', isPdf(admitSig) && imageCount(admitSig.data) >= 2);
  check('head signature can be removed', (await call('DELETE', '/institute/head-signature')).status === 204 && (await call('GET', '/institute/head-signature')).status === 404);
  check('PDF export needs a class or student',(await call('POST', '/exams/pdf/export', { examId: hy.id, kind: 'tabulation' })).status === 400);
  check('subject teacher cannot export class PDFs', (await call('POST', '/exams/pdf/export', { examId: hy.id, kind: 'tabulation', classId: c2.id }, { token: subjT.token })).status === 403);

  // ---------------- publishing + result SMS
  check('cannot publish an unprocessed class', (await call('PUT', `/exams/${hy.id}/publish`, { classId: cls(3).id, isPublished: true })).status === 400);
  await call('PUT', '/sms/events', { result_published: { enabled: true, body: '{name}: GPA {gpa} in {exam}' } });
  check('publish results', (await call('PUT', `/exams/${hy.id}/publish`, { classId: c2.id, isPublished: true })).status === 200);
  let gpaSms;
  for (let i = 0; i < 30 && !gpaSms; i++) {
    await sleep(500);
    gpaSms = (await call('GET', '/sms/messages?search=GPA 5.00&pageSize=50')).data.items.find((m) => m.recipientId === st0.studentId);
  }
  check('publishing sends the GPA SMS', Boolean(gpaSms) && gpaSms.body.includes('Half Yearly'));

  // ---------------- Grand Final
  check('Grand Final weights must add up to 100', (await call('PUT', `/exams/${gf.id}/weights`, { weights: [{ sourceExamId: hy.id, percent: 50 }] })).status === 400);
  const gfEarly = await call('POST', `/exams/${gf.id}/process`, { classId: c2.id });
  check('Grand Final needs every source exam processed', gfEarly.status === 400 && /Yearly/.test(gfEarly.data.message));
  await call('POST', `/exams/${yearly.id}/process`, { classId: c2.id });
  const gfProc = await call('POST', `/exams/${gf.id}/process`, { classId: c2.id });
  const gfR0 = (await call('GET', `/exams/${gf.id}/results?classId=${c2.id}&sectionId=${s2A.id}`)).data.find((r) => r.studentId === st0.studentId);
  check('Grand Final combines the exams by weight', gfProc.status === 201 && gfR0.gpa === 5 && gfR0.subjects.length === 6);

  // ---------------- 4th subject (class 9)
  const s9A = sec(9, 'A');
  const fourth = (await call('GET', `/exams/fourth-subjects?academicYearId=${year.id}&sectionId=${s9A.id}`)).data;
  const sci = fourth.students.find((s) => s.group === 'Science');
  const hm = fourth.options.find((x) => x.code === '126');
  const compulsory = (await call('GET', `/academic/setup/subjects?classId=${cls(9).id}`)).data.find((s) => !s.canBeFourth);
  check('4th subject: only optional subjects are accepted', (await call('PUT', '/exams/fourth-subjects', { academicYearId: year.id, items: [{ studentId: sci.studentId, subjectId: compulsory.id }] })).status === 400);
  check('choose Higher Math as 4th subject', (await call('PUT', '/exams/fourth-subjects', { academicYearId: year.id, items: [{ studentId: sci.studentId, subjectId: hm.id }] })).status === 200);
  const hmGrid = (await call('GET', `/exams/${hy.id}/marks?sectionId=${s9A.id}&subjectId=${hm.id}`)).data;
  check('optional subject grid only lists students who chose it', hmGrid.students.length === 1 && hmGrid.students[0].studentId === sci.studentId);

  // ---------------- exam routine, deletion safety
  const routine = await call('PUT', `/exams/${hy.id}/routine`, { classId: c2.id, items: [{ subjectId: bangla.subjectId, date: '2026-06-01', startTime: '10:00', endTime: '13:00', room: '101' }] });
  check('save exam routine', routine.status === 200 && routine.data.length === 1);
  check('routine for a subject not in the exam is refused', (await call('PUT', `/exams/${hy.id}/routine`, { classId: c2.id, items: [{ subjectId: hm.id, date: '2026-06-02', startTime: '10:00', endTime: '13:00' }] })).status === 400);
  check('an exam with marks cannot be deleted', (await call('DELETE', `/exams/${hy.id}`)).status === 409);
  const dropPart = await call('PUT', `/exams/${hy.id}/config`, { classId: c2.id, subjects: included.map((s) => ({ subjectId: s.subjectId, parts: [{ shortCodeId: CQ, totalMark: 70, passMark: 23 }] })) });
  check('removing a part that has marks is refused', dropPart.status === 409);

  // ---------------- special exam
  const sp = await call('POST', '/special-exams', { academicYearId: year.id, classId: c2.id, name: 'Scholarship test', fullMark: 50, passMark: 17, subjectIds: [bangla.subjectId, english.subjectId] });
  check('create special exam', sp.status === 201);
  const spOver = await call('PUT', `/special-exams/${sp.data.id}/marks`, { sectionId: s2A.id, marks: [{ studentId: st0.studentId, subjectId: bangla.subjectId, obtained: 51 }] });
  check('special exam mark above full mark is refused', spOver.status === 400);
  await call('PUT', `/special-exams/${sp.data.id}/marks`, {
    sectionId: s2A.id,
    marks: [
      { studentId: st0.studentId, subjectId: bangla.subjectId, obtained: 30 }, { studentId: st0.studentId, subjectId: english.subjectId, obtained: 40 },
      { studentId: st1.studentId, subjectId: bangla.subjectId, obtained: 45 }, { studentId: st1.studentId, subjectId: english.subjectId, isAbsent: true, obtained: null },
    ],
  });
  const spRes = (await call('GET', `/special-exams/${sp.data.id}/results?sectionId=${s2A.id}`)).data;
  const p0 = spRes.rows.find((r) => r.studentId === st0.studentId);
  const p1 = spRes.rows.find((r) => r.studentId === st1.studentId);
  check('special exam results: total, absent fails, passed ranks first', p0.total === 70 && p0.passed && !p1.passed && p0.position < p1.position);

  // ---------------- merit-based promotion (plan only)
  const ids = results.map((r) => r.studentId);
  const meritPlan = await call('POST', '/students/promote/plan', {
    fromYearId: year.id, toYearId: o.years.find((y) => y.name === '2024').id, toSectionId: sec(3, 'A').id, rollMode: 'MERIT', meritExamId: hy.id,
    students: ids.map((studentId) => ({ studentId })),
  });
  check('merit promotion gives roll 1 to the top student', meritPlan.status === 201 && meritPlan.data.rows.find((r) => r.studentId === st0.studentId).toRoll === 1, JSON.stringify(meritPlan.data).slice(0, 200));
  check('merit promotion needs an exam', (await call('POST', '/students/promote/plan', { fromYearId: year.id, toYearId: o.years.find((y) => y.name === '2024').id, toSectionId: sec(3, 'A').id, rollMode: 'MERIT', students: [{ studentId: ids[0] }] })).status === 400);
};
