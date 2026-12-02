const ExcelJS = require('exceljs');
const { BASE, check, call, suite, waitJob, form, makeUser } = require('./lib');

const dhaka = (offsetDays = 0) => new Date(Date.now() + 6 * 3600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, timeoutMs = 20_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await sleep(500);
  }
}

module.exports = async function routineNoticeSmsSuite() {
  suite('Routine, notices, SMS');
  const o = (await call('GET', '/academic/setup/options')).data;
  const year = o.years.find((y) => y.isCurrent);
  const cls = (n) => o.classes.find((c) => c.numericValue === n && c.name === `Class ${n}`);
  const sec = (n, name) => o.sections.find((s) => s.classId === cls(n).id && s.name === name);

  // ================= routine
  check('period end must be after start', (await call('POST', '/routines/periods', { name: 'Bad', startTime: '09:00', endTime: '08:00' })).status === 400);
  const p1 = (await call('POST', '/routines/periods', { name: 'Period 1', startTime: '08:00', endTime: '08:45', serial: 1 })).data;
  const p2 = (await call('POST', '/routines/periods', { name: 'Period 2', startTime: '08:45', endTime: '09:30', serial: 2 })).data;
  const brk = (await call('POST', '/routines/periods', { name: 'Tiffin', startTime: '10:00', endTime: '10:20', isBreak: true, serial: 3 })).data;
  const grid = (await call('GET', `/routines/class?academicYearId=${year.id}&sectionId=${sec(6, 'A').id}`)).data;
  check('class routine lists periods and the class subjects', grid.periods.length >= 3 && grid.subjects.length > 0);
  const teacher = await makeUser('e2e_routine_t', ['SubjectTeacher']);
  const subj6 = grid.subjects[0].id;
  const saveA = await call('PUT', '/routines/class', {
    academicYearId: year.id, sectionId: sec(6, 'A').id,
    slots: [{ day: 'SAT', periodId: p1.id, subjectId: subj6, teacherId: teacher.id, room: '101' }, { day: 'SAT', periodId: p2.id, subjectId: subj6 }],
  });
  check('save a class routine', saveA.status === 200 && saveA.data.saved === 2);
  const subj6B = (await call('GET', `/routines/class?academicYearId=${year.id}&sectionId=${sec(6, 'B').id}`)).data.subjects[0].id;
  const clashBody = { academicYearId: year.id, sectionId: sec(6, 'B').id, slots: [{ day: 'SAT', periodId: p1.id, subjectId: subj6B, teacherId: teacher.id, room: '101' }] };
  const clashCheck = (await call('POST', '/routines/class/check', clashBody)).data;
  check('clash check finds the teacher and the room', clashCheck.some((c) => c.kind === 'teacher') && clashCheck.some((c) => c.kind === 'room'));
  const clashSave = await call('PUT', '/routines/class', clashBody);
  check('routine with a clash is not saved', clashSave.status === 409);
  check('different day has no clash', (await call('PUT', '/routines/class', { ...clashBody, slots: [{ ...clashBody.slots[0], day: 'SUN' }] })).status === 200);
  const other = (await call('GET', `/routines/class?academicYearId=${year.id}&sectionId=${sec(7, 'A').id}`)).data.subjects[0].id;
  check('subject from another class is refused', (await call('PUT', '/routines/class', { academicYearId: year.id, sectionId: sec(6, 'A').id, slots: [{ day: 'MON', periodId: p1.id, subjectId: other }] })).status === 400);
  check('break period cannot hold a subject', (await call('PUT', '/routines/class', { academicYearId: year.id, sectionId: sec(6, 'A').id, slots: [{ day: 'MON', periodId: brk.id, subjectId: subj6 }] })).status === 400);
  const tr = (await call('GET', `/routines/teacher?academicYearId=${year.id}&teacherId=${teacher.id}`)).data;
  check("teacher routine shows the teacher's classes", tr.slots.length === 2);
  check('own routine is available to the teacher', (await call('GET', `/routines/teacher?academicYearId=${year.id}`, undefined, { token: teacher.token })).data.slots.length === 2);
  check('period in use cannot be deleted', (await call('DELETE', `/routines/periods/${p1.id}`)).status === 409);
  check('teacher cannot edit routines', (await call('PUT', '/routines/class', clashBody, { token: teacher.token })).status === 403);

  // ================= notices
  const pub = await call('POST', '/notices', { title: 'Exam schedule', body: 'Exams start next week.', publishDate: dhaka(), audience: 'ALL' });
  const draft = await call('POST', '/notices', { title: 'Draft notice', publishDate: dhaka(), isPublished: false });
  const future = await call('POST', '/notices', { title: 'Future notice', publishDate: dhaka(5) });
  const staff = await call('POST', '/notices', { title: 'Staff meeting', publishDate: dhaka(), audience: 'STAFF' });
  check('create notices', [pub, draft, future, staff].every((r) => r.status === 201));
  check('class notice needs classes', (await call('POST', '/notices', { title: 'x', publishDate: dhaka(), audience: 'CLASS' })).status === 400);
  const board = await fetch(`${BASE}/public/notices`).then((r) => r.json());
  const titles = board.items.map((n) => n.title);
  check('public board shows published notices for everyone', titles.includes('Exam schedule'));
  check('public board hides drafts, future and staff notices', !titles.includes('Draft notice') && !titles.includes('Future notice') && !titles.includes('Staff meeting'));
  const fakePdf = await call('POST', `/notices/${pub.data.id}/pdf`, form({}, { buffer: Buffer.from('<html>not a pdf</html>'), name: 'evil.pdf' }));
  check('a non-PDF renamed to .pdf is rejected', fakePdf.status === 400);
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  check('upload notice PDF', (await call('POST', `/notices/${pub.data.id}/pdf`, form({}, { buffer: pdf, name: 'n.pdf' }))).status === 201);
  const pubPdf = await fetch(`${BASE}/public/notices/${pub.data.id}/pdf`);
  check('public PDF is served as application/pdf with nosniff', pubPdf.status === 200 && pubPdf.headers.get('content-type') === 'application/pdf' && pubPdf.headers.get('x-content-type-options') === 'nosniff');
  check("a staff notice's PDF is not public", (await fetch(`${BASE}/public/notices/${staff.data.id}/pdf`)).status === 404);
  check('dashboard lists latest notices', (await call('GET', '/dashboard')).data.latestNotices.some((n) => n.title === 'Exam schedule'));
  await call('DELETE', `/notices/${draft.data.id}`);
  check('deleted notice is gone', !(await call('GET', '/notices?pageSize=100')).data.items.some((n) => n.id === draft.data.id));

  // ================= SMS
  const bal0 = (await call('GET', '/sms/balance')).data;
  check('sample data includes test SMS credit', bal0.general === 1000);
  const bn = (await call('POST', '/sms/length', { text: 'আজ স্কুল বন্ধ থাকবে' })).data;
  check('Bangla message counted as Unicode', bn.unicode && bn.segments === 1);

  const studentsBody = { audience: 'STUDENTS', classIds: [cls(3).id], body: 'Dear guardian of {name} (roll {roll}), school is closed tomorrow. - {school}' };
  const pv = (await call('POST', '/sms/preview', studentsBody)).data;
  check('preview counts recipients and cost', pv.recipients > 0 && pv.segments >= pv.recipients && pv.enough && pv.sample[0].text.includes('roll'));
  const sent = await call('POST', '/sms/send', studentsBody);
  check('send to a class is queued', sent.status === 201 && sent.data.queued === pv.recipients);
  const job = await waitJob(sent.data.jobId);
  check('SMS job finishes', job.status === 'SUCCEEDED', job.error);
  const msgs = (await call('GET', `/sms/messages?batchId=${sent.data.batchId}&pageSize=100`)).data;
  check('messages are delivered (mock gateway)', msgs.items.length === pv.recipients && msgs.items.every((m) => m.status === 'DELIVERED'));
  const bal1 = (await call('GET', '/sms/balance')).data;
  check('balance goes down by the SMS parts sent', bal1.general === 1000 - pv.segments, `${bal1.general} vs ${1000 - pv.segments}`);

  const nums = await call('POST', '/sms/send', { audience: 'NUMBERS', numbers: ['01711110000', '01811111111', 'garbage', '01811111111'], body: 'Test' });
  check('invalid and duplicate numbers are skipped', nums.status === 201 && nums.data.queued === 2);
  await waitJob(nums.data.jobId);
  const nmsgs = (await call('GET', `/sms/messages?batchId=${nums.data.batchId}`)).data.items;
  check('a failed message is logged with its error', nmsgs.some((m) => m.status === 'FAILED' && m.error) && nmsgs.some((m) => m.status === 'DELIVERED'));
  check('failed messages are not charged', (await call('GET', '/sms/balance')).data.general === bal1.general - 1);

  check('unknown placeholder is refused', (await call('POST', '/sms/send', { ...studentsBody, body: 'Hi {nickname}' })).status === 400);
  const masked = await call('POST', '/sms/send', { ...studentsBody, masking: true });
  check('not enough masking balance is refused', masked.status === 400 && /balance/i.test(masked.data.message));

  // purchases: request by an admin, approval only by SuperAdmin
  const admin = await makeUser('e2e_sms_admin', ['Admin'], 'ADMIN');
  const req = await call('POST', '/sms/purchases', { type: 'MASKING', quantity: 500, amount: 300 }, { token: admin.token });
  check('admin can request SMS credit', req.status === 201);
  check('admin cannot approve their own request', (await call('POST', `/sms/purchases/${req.data.id}/approve`, undefined, { token: admin.token })).status === 403);
  check('SuperAdmin approves', (await call('POST', `/sms/purchases/${req.data.id}/approve`)).status === 201);
  check('approved credit appears', (await call('GET', '/sms/balance')).data.masking === 500);
  check('a request cannot be approved twice', (await call('POST', `/sms/purchases/${req.data.id}/approve`)).status === 400);

  // gateway credentials are stored encrypted and never returned
  const gw = await call('PUT', '/sms/gateway', { provider: 'BULKSMSBD', credentials: { apiKey: 'SECRET-API-KEY-12345' }, senderId: '8809617600000', isActive: true });
  check('save gateway credentials', gw.status === 200);
  const gwView = JSON.stringify((await call('GET', '/sms/gateway')).data);
  check('gateway credentials are masked when read back', !gwView.includes('SECRET-API-KEY') && gwView.includes('2345'));
  await call('PUT', '/sms/gateway', { provider: 'MOCK', isActive: false });
  check('sending is refused while SMS is turned off', (await call('POST', '/sms/send', { audience: 'NUMBERS', numbers: ['01711111112'], body: 'x' })).status === 400);
  await call('PUT', '/sms/gateway', { provider: 'MOCK', isActive: true });

  // templates
  check('create template', (await call('POST', '/sms/templates', { name: 'Holiday', body: 'School closed on {date}.' })).status === 201);
  check('duplicate template name refused', (await call('POST', '/sms/templates', { name: 'holiday', body: 'x' })).status === 409);

  // dynamic Excel SMS
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('s');
  ws.addRow(['Name', 'Mobile', 'Fee']);
  ws.addRow(['Karim', '1712345671', '500']);
  ws.addRow(['Rahim', 'bad', '700']);
  const xbuf = Buffer.from(await wb.xlsx.writeBuffer());
  const xp = await call('POST', '/sms/excel', form({ body: 'Dear {Name}, fee due: {Fee} Tk' }, { buffer: xbuf, name: 's.xlsx' }));
  check('Excel SMS preview fills columns as placeholders', xp.status === 201 && xp.data.recipients === 1 && xp.data.skipped === 1 && xp.data.sample[0].text === 'Dear Karim, fee due: 500 Tk');
  const xs = await call('POST', '/sms/excel?send=true', form({ body: 'Dear {Name}, fee due: {Fee} Tk' }, { buffer: xbuf, name: 's.xlsx' }));
  check('Excel SMS is queued', xs.status === 201 && xs.data.queued === 1);

  // automatic SMS on events
  await call('PUT', '/sms/events', { attendance_absent: { enabled: true, body: '{name} absent on {date}' }, student_registered: { enabled: true, body: 'Welcome {name}, ID {id}' } });
  const s4 = (await call('GET', `/attendance/sheet?sectionId=${sec(4, 'B').id}&date=${dhaka()}`)).data.students;
  await call('PUT', '/attendance/sheet', { sectionId: sec(4, 'B').id, date: dhaka(), records: s4.map((s, i) => ({ studentId: s.studentId, status: i === 0 ? 'ABSENT' : 'PRESENT' })) });
  const absentSms = await waitFor(async () => (await call('GET', '/sms/messages?pageSize=200')).data.items.find((m) => m.recipientId === s4[0].studentId && m.body.includes('absent')));
  check('absent student triggers an automatic SMS', Boolean(absentSms), JSON.stringify(s4[0]));
  const reg = await call('POST', '/students/register', {
    academicYearId: year.id, sectionId: sec(8, 'B').id, idMode: 'AUTO',
    rows: [{ name: 'Event Kid', roll: 90, religion: 'ISLAM', gender: 'MALE', mobile: '01912345678' }],
  });
  const regSms = await waitFor(async () => (await call('GET', '/sms/messages?search=Event Kid')).data.items.find((m) => m.body.startsWith('Welcome Event Kid')));
  check('registration triggers a welcome SMS with the new ID', reg.status === 201 && Boolean(regSms) && regSms.body.includes(reg.data.students[0].studentCode));

  // permissions
  check('teacher cannot send SMS', (await call('POST', '/sms/send', studentsBody, { token: teacher.token })).status === 403);
  check('teacher cannot see gateway settings', (await call('GET', '/sms/gateway', undefined, { token: teacher.token })).status === 403);
  check('dashboard shows SMS balance', (await call('GET', '/dashboard')).data.smsBalance.masking === 500);
};
