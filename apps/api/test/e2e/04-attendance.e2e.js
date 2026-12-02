const { BASE, check, call, suite, waitJob, makeUser, form } = require('./lib');
const ExcelJS = require('exceljs');

const dhaka = (offsetDays = 0) => new Date(Date.now() + 6 * 3600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

async function punch(key, punches) {
  const res = await fetch(`${BASE}/devices/punch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { 'x-device-key': key } : {}) },
    body: JSON.stringify({ punches }),
  });
  return { status: res.status, data: await res.json() };
}

module.exports = async function attendanceSuite() {
  suite('Attendance');
  const today = dhaka();
  const yesterday = dhaka(-1);
  const o = (await call('GET', '/academic/setup/options')).data;
  const cls = (n) => o.classes.find((c) => c.numericValue === n && c.name === `Class ${n}`);
  const sec = (n, name) => o.sections.find((s) => s.classId === cls(n).id && s.name === name);
  const morning = o.shifts.find((s) => s.name === 'Morning');

  // ---------------- settings
  const badTimes = await call('PUT', '/attendance/settings/times', { shiftId: morning.id, inTime: '09:00', lateAfter: '08:00', outTime: '13:00' });
  check('school times must be in order', badTimes.status === 400);
  check('set school times for Morning shift', (await call('PUT', '/attendance/settings/times', { shiftId: morning.id, inTime: '08:00', lateAfter: '08:15', outTime: '13:00' })).status === 200);
  const hol = await call('POST', '/attendance/settings/holidays', { title: 'Test holiday', fromDate: yesterday, toDate: yesterday });
  check('create holiday', hol.status === 201);
  check('holiday dates must be in order', (await call('POST', '/attendance/settings/holidays', { title: 'x', fromDate: today, toDate: yesterday })).status === 400);
  const period = await call('POST', '/attendance/settings/periods', { name: 'Period 1', serial: 1, startTime: '08:00', endTime: '08:45' });
  check('create period', period.status === 201);

  // ---------------- taking attendance
  const s1 = sec(1, 'A');
  const sheet = (await call('GET', `/attendance/sheet?sectionId=${s1.id}&date=${today}`)).data;
  check('sheet lists the section students, not yet taken', sheet.students.length > 0 && !sheet.taken && sheet.students.every((s) => s.status === null));
  const holSheet = (await call('GET', `/attendance/sheet?sectionId=${s1.id}&date=${yesterday}`)).data;
  check('sheet shows the holiday', holSheet.holiday?.title === 'Test holiday');

  const ids = sheet.students.map((s) => s.studentId);
  const statuses = ['PRESENT', 'ABSENT', 'LATE', 'LEAVE'];
  const records = ids.map((id, i) => ({ studentId: id, status: statuses[i % 4] }));
  const saved = await call('PUT', '/attendance/sheet', { sectionId: s1.id, date: today, records });
  check('save attendance', saved.status === 200 && saved.data.saved === ids.length, JSON.stringify(saved.data));
  const again = (await call('GET', `/attendance/sheet?sectionId=${s1.id}&date=${today}`)).data;
  check('saved statuses come back', again.taken && again.students.every((s, i) => s.status === records[i].status));
  const resaved = await call('PUT', '/attendance/sheet', { sectionId: s1.id, date: today, records: ids.map((id) => ({ studentId: id, status: 'PRESENT' })) });
  check('re-saving updates instead of duplicating', resaved.status === 200 && (await call('GET', `/attendance/reports/daily?date=${today}&sectionId=${s1.id}`)).data.rows.length === ids.length);
  await call('PUT', '/attendance/sheet', { sectionId: s1.id, date: today, records });

  check('future dates are refused', (await call('PUT', '/attendance/sheet', { sectionId: s1.id, date: dhaka(2), records })).status === 400);
  const otherSection = (await call('GET', `/attendance/sheet?sectionId=${sec(2, 'A').id}&date=${today}`)).data.students[0];
  check('students from another section are refused', (await call('PUT', '/attendance/sheet', { sectionId: s1.id, date: today, records: [{ studentId: otherSection.studentId, status: 'PRESENT' }] })).status === 400);
  check('unknown status is refused', (await call('PUT', '/attendance/sheet', { sectionId: s1.id, date: today, records: [{ studentId: ids[0], status: 'GONE' }] })).status === 400);
  const periodSave = await call('PUT', '/attendance/sheet', { sectionId: s1.id, date: today, periodId: period.data.id, records: [{ studentId: ids[0], status: 'ABSENT' }] });
  check('period-wise attendance is kept separately', periodSave.status === 200 && (await call('GET', `/attendance/sheet?sectionId=${s1.id}&date=${today}`)).data.students[0].status === records[0].status);
  check('a period in use cannot be deleted', (await call('DELETE', `/attendance/settings/periods/${period.data.id}`)).status === 409);

  // ---------------- leave
  const s2 = sec(2, 'A');
  const s2sheet = (await call('GET', `/attendance/sheet?sectionId=${s2.id}&date=${today}`)).data;
  const leave = await call('POST', '/attendance/settings/leaves', { studentId: s2sheet.students[0].studentId, fromDate: yesterday, toDate: dhaka(3), reason: 'Fever' });
  check('record leave', leave.status === 201);
  check('overlapping leave is refused', (await call('POST', '/attendance/settings/leaves', { studentId: s2sheet.students[0].studentId, fromDate: today, toDate: today })).status === 409);
  check('sheet flags the student on leave', (await call('GET', `/attendance/sheet?sectionId=${s2.id}&date=${today}`)).data.students[0].onLeave === true);

  // ---------------- teacher limited to assigned sections
  const ct = await makeUser('e2e_class_teacher', ['ClassTeacher']);
  const year = o.years.find((y) => y.isCurrent);
  await call('POST', '/academic/setup/teacher-assignments', { academicYearId: year.id, teacherId: ct.id, sectionId: s2.id, isClassTeacher: true });
  const ctSave = await call('PUT', '/attendance/sheet', { sectionId: s2.id, date: today, records: s2sheet.students.map((s) => ({ studentId: s.studentId, status: 'PRESENT' })) }, { token: ct.token });
  check('class teacher can take attendance for their section', ctSave.status === 200);
  check('class teacher cannot take attendance for another section', (await call('PUT', '/attendance/sheet', { sectionId: s1.id, date: today, records }, { token: ct.token })).status === 403);
  check('class teacher cannot open another section sheet', (await call('GET', `/attendance/sheet?sectionId=${s1.id}&date=${today}`, undefined, { token: ct.token })).status === 403);
  const ctDaily = (await call('GET', `/attendance/reports/daily?date=${today}`, undefined, { token: ct.token })).data;
  check('class teacher reports only show their section', ctDaily.rows.length === s2sheet.students.length);
  check('class teacher cannot change settings', (await call('POST', '/attendance/settings/holidays', { title: 'x', fromDate: today, toDate: today }, { token: ct.token })).status === 403);

  // ---------------- devices
  const dev = await call('POST', '/attendance/settings/devices', { name: 'Gate 1', deviceCode: 'GATE-1' });
  check('create device returns a one-time key', dev.status === 201 && /^dev_/.test(dev.data.apiKey));
  check('device list never shows the key', !JSON.stringify((await call('GET', '/attendance/settings/devices')).data).includes(dev.data.apiKey));
  const s3sheet = (await call('GET', `/attendance/sheet?sectionId=${sec(3, 'A').id}&date=${today}`)).data;
  const [early, late] = s3sheet.students;
  check('map card to student', (await call('POST', '/attendance/settings/mappings', { deviceUserId: 'CARD-1', studentId: early.studentId })).status === 201);
  check('duplicate card mapping refused', (await call('POST', '/attendance/settings/mappings', { deviceUserId: 'CARD-1', studentId: late.studentId })).status === 409);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('m');
  ws.addRow(['Device User ID', 'Student ID']);
  ws.addRow(['CARD-2', late.studentCode]);
  ws.addRow(['CARD-3', 'NO-SUCH-ID']);
  const imp = await call('POST', '/attendance/settings/mappings/import', form({}, { buffer: Buffer.from(await wb.xlsx.writeBuffer()), name: 'm.xlsx' }));
  check('mapping import saves good rows and reports bad ones', imp.status === 201 && imp.data.saved === 1 && imp.data.errors.length === 1);

  check('punch without a key is refused', (await punch(null, [{ userId: 'CARD-1', time: `${today}T08:05:00` }])).status === 401);
  check('punch with a wrong key is refused', (await punch('dev_wrong', [{ userId: 'CARD-1', time: `${today}T08:05:00` }])).status === 401);
  const p = await punch(dev.data.apiKey, [
    { userId: 'CARD-1', time: `${today}T08:05:00` },
    { userId: 'CARD-1', time: `${today}T13:10:00` },
    { userId: 'CARD-2', time: `${today}T08:40:00` },
    { userId: 'UNKNOWN-9', time: `${today}T08:00:00` },
    { userId: 'CARD-1', time: 'not a time' },
  ]);
  check('device punches are accepted', p.status === 200 && p.data.studentsMarked === 2 && p.data.invalidTimes === 1 && p.data.unknownUserIds.includes('UNKNOWN-9'), JSON.stringify(p.data));
  const after = (await call('GET', `/attendance/sheet?sectionId=${sec(3, 'A').id}&date=${today}`)).data;
  const e1 = after.students.find((s) => s.studentId === early.studentId);
  const e2 = after.students.find((s) => s.studentId === late.studentId);
  check('on-time punch marks present with in/out times', e1.status === 'PRESENT' && e1.source === 'DEVICE' && e1.inAt && e1.outAt);
  check('punch after "late after" marks late', e2.status === 'LATE');
  const dup = await punch(dev.data.apiKey, [{ userId: 'CARD-1', time: `${today}T08:05:00` }]);
  check('repeated punches are harmless', dup.status === 200);

  const rotated = await call('POST', `/attendance/settings/devices/${dev.data.device.id}/rotate-key`);
  const oldTry = await punch(dev.data.apiKey, [{ userId: 'CARD-1', time: `${today}T09:00:00` }]);
  check('old key stops working after rotation', oldTry.status === 401, `${rotated.status} ${oldTry.status} ${JSON.stringify(oldTry.data)}`);
  const newTry = await punch(rotated.data.apiKey, [{ userId: 'CARD-1', time: `${today}T09:00:00` }]);
  check('new key works', newTry.status === 200, `${newTry.status} ${JSON.stringify(newTry.data)}`);
  await call('DELETE', `/attendance/settings/devices/${dev.data.device.id}`);
  check('deleted device cannot punch', (await punch(rotated.data.apiKey, [{ userId: 'CARD-1', time: `${today}T09:00:00` }])).status === 401);

  // ---------------- reports
  const absent = (await call('GET', `/attendance/reports/daily?date=${today}&status=ABSENT`)).data;
  check('daily report filters by status', absent.rows.length > 0 && absent.rows.every((r) => r.status === 'ABSENT'));
  const summary = (await call('GET', `/attendance/reports/daily-summary?date=${today}`)).data;
  check('daily summary adds up', summary.totals.total === summary.totals.present + summary.totals.late + summary.totals.absent + summary.totals.leave + summary.totals.notTaken);
  const monthly = (await call('GET', `/attendance/reports/monthly?month=${today.slice(0, 7)}&sectionId=${s1.id}`)).data;
  check('monthly grid shows today and the holiday', monthly.days.some((d) => d.date === today && d.taken) && monthly.students[0].marks[today] === records[0].status &&
    (yesterday.slice(0, 7) !== today.slice(0, 7) || monthly.days.find((d) => d.date === yesterday).holiday));
  const sections = (await call('GET', `/attendance/reports/sections?from=${today}&to=${today}`)).data;
  check('section summary has a percentage', sections.sections.find((s) => s.sectionId === s1.id).percent !== null);
  check('bad dates are refused', (await call('GET', '/attendance/reports/daily?date=2026-13-45')).status === 400);
  const exp = await call('POST', '/attendance/reports/export', { report: 'monthly', params: { month: today.slice(0, 7), sectionId: s1.id } });
  const job = await waitJob(exp.data.id);
  check('attendance report exports to Excel', job.status === 'SUCCEEDED' && job.hasFile, job.error);

  const dash = (await call('GET', '/dashboard')).data;
  check("dashboard shows today's attendance", dash.todayAttendance.total > 0 && dash.todayAttendance.present > 0);

  check('delete a sheet', (await call('DELETE', `/attendance/sheet?sectionId=${s1.id}&date=${today}`)).data.deleted === ids.length);
};
