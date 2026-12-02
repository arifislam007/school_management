const ExcelJS = require('exceljs');
const { check, call, suite, waitJob, form, makeUser } = require('./lib');

async function xlsx(headers, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  ws.addRow(headers);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

module.exports = async function jobsMigrationSuite() {
  suite('Background jobs, export, promotion, data migration');
  const o = (await call('GET', '/academic/setup/options')).data;
  const y2026 = o.years.find((y) => y.name === '2026');
  const y2025 = o.years.find((y) => y.name === '2025');
  const cls = (n) => o.classes.find((c) => c.numericValue === n);
  const sec = (n, name) => o.sections.find((s) => s.classId === cls(n).id && s.name === name);

  // ---------------- export job
  const exp = await call('POST', `/students/export?classId=${cls(3).id}`);
  check('export is queued as a job', exp.status === 201 && exp.data.status === 'QUEUED');
  const done = await waitJob(exp.data.id);
  check('export job finishes with a file', done.status === 'SUCCEEDED' && done.hasFile, done.error);
  const file = await call('GET', `/jobs/${exp.data.id}/download`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(file.data);
  const sheet = wb.worksheets[0];
  check('exported Excel has the filtered students', file.status === 200 && sheet.rowCount - 2 === done.result.count && done.result.count > 0, `rows=${sheet.rowCount}`);
  check('job appears in My downloads', (await call('GET', '/jobs')).data.some((j) => j.id === exp.data.id));

  const other = await makeUser('e2e_jobs_other', ['Admin'], 'ADMIN');
  check("another user cannot see someone else's job", (await call('GET', `/jobs/${exp.data.id}`, undefined, { token: other.token })).status === 404);
  check("another user cannot download someone else's file", (await call('GET', `/jobs/${exp.data.id}/download`, undefined, { token: other.token })).status === 404);
  const teacher = await makeUser('e2e_jobs_teacher', ['SubjectTeacher']);
  check('export needs the students:export permission', (await call('POST', '/students/export', undefined, { token: teacher.token })).status === 403);

  // ---------------- promotion
  const from = (await call('GET', `/students?academicYearId=${y2026.id}&sectionId=${sec(4, 'A').id}&pageSize=50`)).data.items;
  const body = { fromYearId: y2026.id, toYearId: y2025.id, toSectionId: sec(5, 'B').id, rollMode: 'KEEP', students: from.map((s) => ({ studentId: s.id })) };
  // (2025 is used as the "next" year only because sample data stops at 2026.)
  const plan = await call('POST', '/students/promote/plan', body);
  check('promotion plan lists every student', plan.status === 201 && plan.data.rows.length === from.length && plan.data.errorCount === 0, JSON.stringify(plan.data.rows?.find((r) => r.errors.length)));
  const lower = await call('POST', '/students/promote/plan', { ...body, toSectionId: sec(2, 'A').id });
  check('promotion into a lower class is flagged', lower.data.errorCount === from.length);
  const sameYear = await call('POST', '/students/promote', { ...body, toYearId: y2026.id });
  check('promotion into the same year is rejected', sameYear.status === 400);
  const promoted = await call('POST', '/students/promote', body);
  check('promote students', promoted.status === 201 && promoted.data.count === from.length);
  const again = await call('POST', '/students/promote', body);
  check('promoting the same students twice is refused', again.status === 400);
  const st = (await call('GET', `/students/${from[0].id}`)).data;
  check('history keeps both years; old one marked promoted', st.enrollments.length === 2 && st.enrollments.some((e) => e.status === 'PROMOTED'));

  // Excel promotion with a roll clash
  const from5 = (await call('GET', `/students?academicYearId=${y2026.id}&sectionId=${sec(5, 'B').id}&pageSize=50`)).data.items;
  const exBase = { fromYearId: y2026.id, toYearId: y2025.id, toSectionId: sec(6, 'B').id };
  const clash = await xlsx(['Student ID', 'New Roll'], from5.map((s) => [s.studentCode, 7]));
  const exPlan = await call('POST', '/students/promote/excel', form(exBase, { buffer: clash, name: 'p.xlsx' }));
  check('Excel promotion flags repeated new rolls', exPlan.status === 201 && exPlan.data.errorCount === from5.length - 1);
  const good = await xlsx(['Student ID', 'New Roll'], from5.map((s, i) => [s.studentCode, i + 1]));
  const exDone = await call('POST', '/students/promote/excel?commit=true', form(exBase, { buffer: good, name: 'p.xlsx' }));
  check('Excel promotion commits', exDone.status === 201 && exDone.data.count === from5.length);
  const unknown = await xlsx(['Student ID', 'New Roll'], [['NOPE-1', 1]]);
  check('Excel promotion rejects unknown IDs', (await call('POST', '/students/promote/excel', form(exBase, { buffer: unknown, name: 'p.xlsx' }))).status === 400);

  // ---------------- data migration
  let ov = (await call('GET', '/migration/entities')).data;
  check('migration lists 8 entities in order', ov.length === 8 && ov.map((e) => e.order).join() === '1,2,3,4,5,6,7,8');
  check('students are locked until years and sections are imported', !ov.find((e) => e.key === 'students').ready);
  const tpl = await call('GET', '/migration/entities/students/template');
  check('migration template downloads', tpl.status === 200 && tpl.data.length > 1000);

  const blocked = await call('POST', '/migration/entities/sections/runs', form({}, { buffer: await xlsx(['legacy_id'], [['x']]), name: 's.xlsx' }));
  const blockedVal = blocked.status === 201 ? await call('PUT', `/migration/runs/${blocked.data.run.id}/mapping`, { mapping: { legacy_id: 'legacy_id', class_legacy_id: 'legacy_id', shift_legacy_id: 'legacy_id', name: 'legacy_id' } }) : blocked;
  check('import order is enforced', blockedVal.status === 400 && /first/i.test(blockedVal.data.message), blockedVal.data.message);

  async function importEntity(entity, headers, rows, mapping) {
    const up = await call('POST', `/migration/entities/${entity}/runs`, form({}, { buffer: await xlsx(headers, rows), name: `${entity}.xlsx` }));
    if (up.status !== 201) return { up };
    const val = await call('PUT', `/migration/runs/${up.data.run.id}/mapping`, { mapping: mapping ?? up.data.run.mapping });
    if (val.status !== 200) return { up, val };
    const com = await call('POST', `/migration/runs/${up.data.run.id}/commit`);
    const job = com.status === 201 ? await waitJob(com.data.job.id) : null;
    const run = (await call('GET', `/migration/runs/${up.data.run.id}`)).data;
    return { up, val, com, job, run };
  }

  // A CSV with Bangla headers mapped by hand, plus a year that matches an existing manual one.
  const years = await importEntity('academic_years', ['ID', 'Session', 'Active'], [['Y20', '2020', 'yes'], ['Y21', '2021', 'no'], ['Y26', '2026', 'yes']], {
    legacy_id: 'ID', name: 'Session', is_active: 'Active', serial: null, start_date: null, end_date: null,
  });
  check('years import (custom column mapping)', years.run?.status === 'COMMITTED' && years.run.createdCount === 2 && years.run.updatedCount === 1, JSON.stringify(years.val?.data ?? years.up?.data));
  const again2 = await importEntity('academic_years', ['ID', 'Session', 'Active'], [['Y20', '2020', 'yes'], ['Y21', '2021', 'yes']], {
    legacy_id: 'ID', name: 'Session', is_active: 'Active',
  });
  check('re-import updates instead of duplicating', again2.run?.updatedCount === 2 && again2.run.createdCount === 0);

  const classes = await importEntity('classes', ['legacy_id', 'name', 'numeric_value', 'has_groups'], [['C10', 'Class 10', '10', 'yes'], ['C6', 'Class 6', '6', 'no']]);
  check('classes import (adopts existing Class 6)', classes.run?.status === 'COMMITTED' && classes.run.createdCount === 1 && classes.run.updatedCount === 1);
  const shifts = await importEntity('shifts', ['legacy_id', 'name'], [['SH1', 'Morning']]);
  check('shifts import', shifts.run?.status === 'COMMITTED');
  const groups = await importEntity('groups', ['legacy_id', 'name'], [['G1', 'Science']]);
  check('groups import', groups.run?.status === 'COMMITTED');
  const cats = await importEntity('categories', ['legacy_id', 'name'], [['K1', 'General']]);
  check('categories import', cats.run?.status === 'COMMITTED');

  const sections = await importEntity(
    'sections',
    ['legacy_id', 'class_legacy_id', 'shift_legacy_id', 'name'],
    [['S10A', 'C10', 'SH1', 'A'], ['S10B', 'C10', 'SH1', 'B'], ['SBAD', 'C99', 'SH1', 'A'], ['S10A', 'C10', 'SH1', 'C']],
  );
  check('sections import skips bad references and duplicate legacy ids', sections.run?.status === 'COMMITTED' && sections.run.createdCount === 2 && sections.run.errorRows === 2,
    JSON.stringify(sections.val?.data?.issues));
  check('validation explains a bad reference', sections.val?.data.issues.some((i) => /C99/.test(i.message)));

  const subjects = await importEntity('subjects', ['legacy_id', 'class_legacy_id', 'group_legacy_id', 'code', 'name', 'type'], [
    ['SUB1', 'C10', '', '101', 'Bangla', ''],
    ['SUB2', 'C10', 'G1', '126', 'Higher Math', 'optional'],
  ]);
  check('subjects import (optional → 4th subject)', subjects.run?.status === 'COMMITTED' && subjects.run.createdCount === 2);

  const stuHeaders = ['legacy_id', 'student_id', 'name', 'gender', 'religion', 'date_of_birth', 'mobile', 'academic_year_legacy_id', 'section_legacy_id', 'group_legacy_id', 'roll', 'village'];
  const students = await importEntity('students', stuHeaders, [
    ['ST1', 'OLD-001', 'Legacy One', 'Male', 'Islam', '15/03/2010', '1711000001', 'Y26', 'S10A', 'G1', '1', 'Puspokoli'],
    ['ST2', 'OLD-002', 'Legacy Two', 'ছাত্রী', 'হিন্দু', '2010-07-01', '', 'Y26', 'S10A', '', '2', ''],
    ['ST3', 'OLD-003', 'Bad Date', 'Male', 'Islam', '31/02/2010', '', 'Y26', 'S10A', '', '3', ''],
    ['ST4', 'OLD-004', 'Same Roll', 'Male', 'Islam', '', '', 'Y26', 'S10A', '', '1', ''],
    ['ST5', 'OLD-001', 'Same ID', 'Female', 'Islam', '', '', 'Y26', 'S10B', '', '1', ''],
  ]);
  check('students import: 2 imported, bad date / roll / ID skipped', students.run?.status === 'COMMITTED' && students.run.createdCount === 2 && students.run.errorRows === 3,
    JSON.stringify(students.val?.data?.issues));
  const imported = (await call('GET', '/students/search?q=OLD-00')).data;
  const one = imported.find((s) => s.studentCode === 'OLD-001');
  check('imported student is searchable with class and mobile fixed', one && one.enrollment.class.name === 'Class 10' && one.mobile === '01711000001');
  const report = await call('GET', `/migration/runs/${students.up.data.run.id}/report`);
  check('migration report downloads', report.status === 200 && report.data.length > 1000);

  const re = await importEntity('students', stuHeaders, [['ST1', 'OLD-001', 'Legacy One Renamed', 'Male', 'Islam', '', '', 'Y26', 'S10A', 'G1', '1', '']]);
  check('re-importing a student updates them', re.run?.updatedCount === 1 && (await call('GET', '/students/search?q=Renamed')).data.length === 1);
  check('a committed run cannot be committed again', (await call('POST', `/migration/runs/${re.up.data.run.id}/commit`)).status === 400);

  const notSheet = await call('POST', '/migration/entities/classes/runs', form({}, { buffer: Buffer.from('MZ fake exe'), name: 'evil.exe' }));
  check('non-spreadsheet uploads are rejected', notSheet.status === 400);
  check('teachers cannot run migrations', (await call('GET', '/migration/entities', undefined, { token: teacher.token })).status === 403);
  ov = (await call('GET', '/migration/entities')).data;
  check('all entities show as imported', ov.every((e) => e.committed));
};
