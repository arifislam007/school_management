const ExcelJS = require('exceljs');
const { check, call, login, suite } = require('./lib');

module.exports = async function academicSuite() {
  suite('Academic setup and students');
  // ---------------- options & sample data
  const o = (await call('GET', '/academic/setup/options')).data;
  check('sample data: 5 years, 9 classes, 18 sections, 3 groups', o.years.length === 5 && o.classes.length === 9 && o.sections.length === 18 && o.groups.length === 3);
  const y2026 = o.years.find((y) => y.name === '2026');
  const y2025 = o.years.find((y) => y.name === '2025');
  check('2026 is the current year', y2026.isCurrent && !y2025.isCurrent);
  const cls6 = o.classes.find((c) => c.numericValue === 6);
  const cls9 = o.classes.find((c) => c.numericValue === 9);
  const sec6A = o.sections.find((s) => s.classId === cls6.id && s.name === 'A');
  const sec9A = o.sections.find((s) => s.classId === cls9.id && s.name === 'A');
  const science = o.groups.find((g) => g.name === 'Science');

  const subjects9 = (await call('GET', `/academic/setup/subjects?classId=${cls9.id}`)).data;
  check('class 9 has common + group subjects incl. optional 4th', subjects9.length === 22 && subjects9.some((s) => s.canBeFourth));

  // ---------------- setup rules
  const dupClass = await call('POST', '/academic/setup/classes', { name: 'Class 6', numericValue: 6 });
  check('duplicate class name rejected', dupClass.status === 409, dupClass.data.message);
  const delUsed = await call('DELETE', `/academic/setup/classes/${cls6.id}`);
  check('deleting a class in use is blocked', delUsed.status === 409, delUsed.data.message);
  const shift = await call('POST', '/academic/setup/shifts', { name: 'Evening', nameBn: 'সান্ধ্য', serial: 3 });
  check('create shift', shift.status === 201);
  check('delete unused shift', (await call('DELETE', `/academic/setup/shifts/${shift.data.id}`)).status === 204);
  check('deleted name can be reused', (await call('POST', '/academic/setup/shifts', { name: 'Evening' })).status === 201);
  const badSection = await call('POST', '/academic/setup/sections', { classId: cls6.id, shiftId: '00000000-0000-4000-8000-000000000000', name: 'Z' });
  check('section with unknown shift rejected', badSection.status === 400, badSection.data.message);

  await call('PATCH', `/academic/setup/academic-years/${y2025.id}`, { isCurrent: true });
  let years = (await call('GET', '/academic/setup/academic-years')).data;
  check('making 2025 current un-sets 2026', years.find((y) => y.name === '2025').isCurrent && !years.find((y) => y.name === '2026').isCurrent);
  const unset = await call('PATCH', `/academic/setup/academic-years/${y2025.id}`, { isCurrent: false });
  check('cannot leave no current year', unset.status === 400, unset.data.message);
  await call('PATCH', `/academic/setup/academic-years/${y2026.id}`, { isCurrent: true });

  // ---------------- teacher assignments
  const roles = (await call('GET', '/roles')).data;
  const subjRole = roles.find((r) => r.name === 'SubjectTeacher');
  const t1 = (await call('POST', '/users', { username: 'e2e_t1', fullName: 'Teacher One', userType: 'TEACHER', password: 'Teach1234', roleIds: [subjRole.id] })).data;
  const t2 = (await call('POST', '/users', { username: 'e2e_t2', fullName: 'Teacher Two', userType: 'TEACHER', password: 'Teach1234', roleIds: [subjRole.id] })).data;
  const ct = await call('POST', '/academic/setup/teacher-assignments', { academicYearId: y2026.id, teacherId: t1.id, sectionId: sec6A.id, isClassTeacher: true });
  check('assign class teacher', ct.status === 201);
  const ct2 = await call('POST', '/academic/setup/teacher-assignments', { academicYearId: y2026.id, teacherId: t2.id, sectionId: sec6A.id, isClassTeacher: true });
  check('second class teacher for same section rejected', ct2.status === 409, ct2.data.message);
  const wrongSubject = await call('POST', '/academic/setup/teacher-assignments', { academicYearId: y2026.id, teacherId: t2.id, sectionId: sec6A.id, subjectId: subjects9[0].id });
  check('subject from another class rejected', wrongSubject.status === 400, wrongSubject.data.message);
  const noSubject = await call('POST', '/academic/setup/teacher-assignments', { academicYearId: y2026.id, teacherId: t2.id, sectionId: sec6A.id });
  check('subject teacher needs a subject', noSubject.status === 400);

  // ---------------- list & search
  const all = (await call('GET', '/students?pageSize=100')).data;
  check('current year lists 50 sample students', all.total === 50, `total=${all.total}`);
  const c6 = (await call('GET', `/students?classId=${cls6.id}&pageSize=100`)).data;
  check('filter by class', c6.total > 0 && c6.items.every((s) => s.enrollment.class.id === cls6.id), `class 6: ${c6.total}`);
  const someone = all.items[0];
  const byCode = (await call('GET', `/students?search=${someone.studentCode}`)).data;
  check('search by student ID', byCode.items.some((s) => s.id === someone.id));
  const quick = (await call('GET', `/students/search?q=${encodeURIComponent(someone.name.split(' ')[0])}`)).data;
  check('quick search by name', quick.some((s) => s.id === someone.id));

  // ---------------- registration
  const takenRoll = c6.items.find((s) => s.enrollment.section.id === sec6A.id).enrollment.roll;
  const bad = await call('POST', '/students/register', {
    academicYearId: y2026.id, sectionId: sec6A.id, idMode: 'AUTO',
    rows: [
      { name: 'New One', roll: 40, religion: 'ISLAM', gender: 'MALE' },
      { name: 'New Two', roll: 40, religion: 'ISLAM', gender: 'FEMALE' },
      { name: 'New Three', roll: takenRoll, religion: 'ISLAM', gender: 'MALE', mobile: '12345' },
    ],
  });
  check('register: format errors (bad mobile) reported first', bad.status === 400 && bad.data.errors['rows.2.mobile'], JSON.stringify(bad.data.errors));
  const dupRolls = await call('POST', '/students/register', { academicYearId: y2026.id, sectionId: sec6A.id, idMode: 'AUTO', rows: [
    { name: 'New One', roll: 40, religion: 'ISLAM', gender: 'MALE' }, { name: 'New Two', roll: 40, religion: 'ISLAM', gender: 'FEMALE' } ] });
  check('register: roll repeated within the batch rejected', dupRolls.status === 400 && /repeated/.test(dupRolls.data.errors['rows.1.roll']?.[0]));
  const takenErr = await call('POST', '/students/register', {
    academicYearId: y2026.id, sectionId: sec6A.id, idMode: 'AUTO',
    rows: [{ name: 'X', roll: takenRoll, religion: 'ISLAM', gender: 'MALE' }],
  });
  check('register: roll already in section rejected', takenErr.status === 400 && /already taken/.test(takenErr.data.errors['rows.0.roll']?.[0]));

  const ok = await call('POST', '/students/register', {
    academicYearId: y2026.id, sectionId: sec6A.id, idMode: 'AUTO',
    rows: [
      { name: 'Auto One', roll: 41, religion: 'ISLAM', gender: 'MALE', mobile: '01711111111', registrationNo: 'REG-41' },
      { name: 'Auto Two', roll: 42, religion: 'HINDUISM', gender: 'FEMALE' },
    ],
  });
  check('register 2 students with auto IDs', ok.status === 201 && ok.data.count === 2, ok.data.students?.map((s) => s.studentCode).join(','));
  check('auto ID = year + class + sequence', ok.data.students?.every((s) => /^2606\d{3}$/.test(s.studentCode)));
  const autoIds = ok.data.students.map((s) => s.studentCode);
  check('auto IDs continue after sample data, no clash', new Set(autoIds).size === 2 && !all.items.some((s) => autoIds.includes(s.studentCode)));

  const custom = await call('POST', '/students/register', {
    academicYearId: y2026.id, sectionId: sec6A.id, idMode: 'CUSTOM',
    rows: [
      { studentCode: 'C-1', name: 'Custom A', roll: 43, religion: 'ISLAM', gender: 'MALE' },
      { studentCode: 'c-1', name: 'Custom B', roll: 44, religion: 'ISLAM', gender: 'MALE' },
      { name: 'Custom C', roll: 45, religion: 'ISLAM', gender: 'MALE', registrationNo: 'reg-41' },
    ],
  });
  check('custom IDs: duplicate, missing ID and used reg no. rejected', custom.status === 400 && custom.data.errors['rows.1.studentCode'] && custom.data.errors['rows.2.studentCode'] && custom.data.errors['rows.2.registrationNo'], JSON.stringify(custom.data.errors));
  check('nothing saved from a failed batch', (await call('GET', '/students?search=Custom')).data.total === 0);

  const noGroup = await call('POST', '/students/register', {
    academicYearId: y2026.id, sectionId: sec9A.id, idMode: 'AUTO',
    rows: [{ name: 'Nine', roll: 50, religion: 'ISLAM', gender: 'MALE' }],
  });
  check('class 9 requires a group', noGroup.status === 400 && noGroup.data.errors?.groupId, JSON.stringify(noGroup.data.errors));
  const withGroup = await call('POST', '/students/register', {
    academicYearId: y2026.id, sectionId: sec9A.id, groupId: science.id, idMode: 'AUTO',
    rows: [{ name: 'Nine Science', roll: 50, religion: 'ISLAM', gender: 'MALE' }],
  });
  check('class 9 with group registers', withGroup.status === 201);

  // ---------------- update profile & placement
  const sid = ok.data.students[0].id;
  const upd = await call('PATCH', `/students/${sid}`, {
    nameBn: 'অটো ওয়ান', bloodGroup: 'B+', mobile: '', dateOfBirth: '2014-05-01',
    presentAddress: { village: 'Puspokoli', district: 'Dhaka' }, permanentAddress: { village: 'Home', district: 'Cumilla' },
  });
  check('update profile, clear mobile, set address', upd.status === 200 && upd.data.mobile === null && upd.data.bloodGroup === 'B+' && upd.data.permanentAddress.district === 'Cumilla');
  const codeClash = await call('PATCH', `/students/${sid}`, { studentCode: autoIds[1] });
  check('changing to a used student ID rejected', codeClash.status === 409);
  const rollClash = await call('PATCH', `/students/${sid}/enrollment`, { academicYearId: y2026.id, sectionId: sec6A.id, roll: 42 });
  check('changing to a taken roll rejected', rollClash.status === 409);
  const moved = await call('PATCH', `/students/${sid}/enrollment`, { academicYearId: y2026.id, sectionId: sec6A.id, roll: 60, registrationNo: 'REG-41' });
  check('change roll (keeping own reg no.)', moved.status === 200 && moved.data.enrollments[0].roll === 60);
  const enrol2025 = await call('PATCH', `/students/${sid}/enrollment`, { academicYearId: y2025.id, sectionId: o.sections.find((s) => s.classId === o.classes.find((c) => c.numericValue === 5).id).id, roll: 3 });
  check('add a placement for another year (history)', enrol2025.status === 200 && enrol2025.data.enrollments.length === 2);

  // ---------------- photo
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
  const fd = new FormData();
  fd.append('file', new Blob([png], { type: 'image/png' }), 'p.png');
  check('upload photo', (await call('POST', `/students/${sid}/photo`, fd)).status === 201);
  const photo = await call('GET', `/students/${sid}/photo`);
  check('download photo', photo.status === 200 && photo.data.length === png.length);
  const txt = new FormData();
  txt.append('file', new Blob(['hello'], { type: 'text/plain' }), 'x.txt');
  check('non-image photo rejected', (await call('POST', `/students/${sid}/photo`, txt)).status === 400);

  // ---------------- status & delete
  await call('PATCH', `/students/${sid}/status`, { isActive: false });
  const active = (await call('GET', '/students?isActive=true&pageSize=200')).data;
  check('disabled student hidden from active list', !active.items.some((s) => s.id === sid));
  const del = await call('DELETE', `/students/${autoIds.length && ok.data.students[1].id}`);
  check('delete student', del.status === 204);
  const reuse = await call('POST', '/students/register', {
    academicYearId: y2026.id, sectionId: sec6A.id, idMode: 'CUSTOM',
    rows: [{ studentCode: autoIds[1], name: 'Reuses deleted ID and roll', roll: 42, religion: 'ISLAM', gender: 'FEMALE' }],
  });
  check("deleted student's ID and roll can be reused", reuse.status === 201);

  // ---------------- Excel import
  const tpl = await call('GET', '/students/import/template');
  check('download template', tpl.status === 200 && tpl.data.length > 1000);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(tpl.data);
  const ws = wb.getWorksheet('Students');
  check('template example is on row 2', /Example/.test(ws.getRow(2).getCell(2).value));
  // Overwrite the example (row 2) and fill rows 3-4, as a user would.
  ws.getRow(2).values = ['', 'Excel Boy', 'এক্সেল', 70, 'X-70', 1712345670, 'Father', 'Mother', 'Islam', 'Male'];
  ws.getRow(3).values = ['', 'Excel Girl', '', 71, '', '01812345671', '', '', 'হিন্দু', 'ছাত্রী'];
  ws.getRow(4).values = ['', '', '', 71, '', '', '', '', 'Islam', 'Alien'];
  const badFile = Buffer.from(await wb.xlsx.writeBuffer());
  const upload = (buf) => {
    const f = new FormData();
    f.append('file', new Blob([buf]), 'students.xlsx');
    f.append('academicYearId', y2026.id);
    f.append('sectionId', sec6A.id);
    f.append('idMode', 'AUTO');
    return f;
  };
  const pv = await call('POST', '/students/import/preview', upload(badFile));
  const r4 = pv.data.rows?.find((r) => r.rowNumber === 4);
  check('preview: 2 valid, 1 with errors', pv.status === 201 && pv.data.validCount === 2 && pv.data.errorCount === 1, JSON.stringify(r4?.errors));
  check('preview reports name, roll repeat and gender on the bad row', r4 && r4.errors.name && r4.errors.roll && r4.errors.gender);
  check('preview restores leading 0 and reads Bangla values', pv.data.rows[0].data.mobile === '01712345670' && pv.data.rows[1].data.gender === 'FEMALE' && pv.data.rows[1].data.religion === 'HINDUISM');
  check('commit refused while errors remain', (await call('POST', '/students/import', upload(badFile))).status === 400);
  ws.getRow(4).values = [];
  const goodFile = Buffer.from(await wb.xlsx.writeBuffer());
  const committed = await call('POST', '/students/import', upload(goodFile));
  check('commit valid file registers 2 students', committed.status === 201 && committed.data.count === 2);
  const again = await call('POST', '/students/import/preview', upload(goodFile));
  check('re-uploading same file flags taken rolls', again.data.errorCount === 2);
  const notXlsx = new FormData();
  notXlsx.append('file', new Blob(['a,b']), 'x.csv');
  notXlsx.append('academicYearId', y2026.id);
  notXlsx.append('sectionId', sec6A.id);
  check('non-xlsx file rejected', (await call('POST', '/students/import/preview', notXlsx)).status === 400);

  // ---------------- dashboard & permissions
  const dash = (await call('GET', '/dashboard')).data;
  check('dashboard counts current-year active students', dash.totalStudents === 50 + 1 + 1 + 1 + 2 - 1 + 0 && dash.academicYear === '2026' && dash.classWiseStudents.length === 9,
    `total=${dash.totalStudents} male=${dash.maleStudents} female=${dash.femaleStudents}`);
  const tt = await login('e2e_t1', 'Teach1234');
  check('teacher can read lookup options', (await call('GET', '/academic/setup/options', undefined, { token: tt })).status === 200);
  check('teacher cannot change setup', (await call('POST', '/academic/setup/shifts', { name: 'Night' }, { token: tt })).status === 403);
  check('teacher cannot register students', (await call('POST', '/students/register', { academicYearId: y2026.id, sectionId: sec6A.id, rows: [] }, { token: tt })).status === 403);
  check('teacher can view students', (await call('GET', '/students', undefined, { token: tt })).status === 200);

  const audit = (await call('GET', '/audit-logs?module=students&pageSize=100')).data;
  check('student changes are audited', audit.total >= 8, `entries=${audit.total}`);
};
