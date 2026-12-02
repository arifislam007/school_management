const { check, call, suite, waitJob, makeUser, form } = require('./lib');

// A real 1x1 PNG, and a text file pretending to be one.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const FAKE_PNG = Buffer.from('<?php echo "hello"; ?>');

const dhaka = (days = 0) => new Date(Date.now() + 6 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);
const pub = (method, path, body, opts = {}) => call(method, path, body, { ...opts, token: null });

module.exports = async function admissionSuite() {
  suite('Online admission and payments');
  const o = (await call('GET', '/academic/setup/options')).data;
  const year = o.years.find((y) => y.isCurrent);
  const cls = (n) => o.classes.find((c) => c.numericValue === n && c.name === `Class ${n}`);
  const sec = (n, name) => o.sections.find((s) => s.classId === cls(n).id && s.name === name);
  const c6 = cls(6);
  const c7 = cls(7);
  const c8 = cls(8);

  // ---------------- circulars
  const empty = await pub('GET', '/public/admission');
  check('public admission page works without login', empty.status === 200 && Array.isArray(empty.data.circulars));
  const badDates = await call('POST', '/admission/circulars', { academicYearId: year.id, title: 'x', classIds: [c6.id], fee: 500, opensAt: dhaka(5), closesAt: dhaka(1) });
  check('a circular closing before it opens is refused', badDates.status === 400);
  const accountant = await makeUser('e2e_adm_accountant', ['Accountant'], 'STAFF');
  const denied = await call('POST', '/admission/circulars', { academicYearId: year.id, title: 'x', classIds: [c6.id], fee: 500, opensAt: dhaka(-1), closesAt: dhaka(10) }, { token: accountant.token });
  check('Accountant (view only) cannot create a circular', denied.status === 403);
  const circ = await call('POST', '/admission/circulars', {
    academicYearId: year.id, title: 'Admission 2026 (Class 6-7)', classIds: [c6.id, c7.id], fee: 500, opensAt: dhaka(-1), closesAt: dhaka(30), isOpen: true, instructions: 'Bring the birth certificate.',
  });
  check('circular is created', circ.status === 201 && circ.data.fee === 500, JSON.stringify(circ.data));
  const closed = await call('POST', '/admission/circulars', { academicYearId: year.id, title: 'Future', classIds: [c8.id], fee: 100, opensAt: dhaka(5), closesAt: dhaka(20) });

  const open = (await pub('GET', '/public/admission')).data;
  const listed = open.circulars.find((c) => c.id === circ.data.id);
  check('open circular is listed publicly with its classes', listed && listed.classes.length === 2);
  check('a circular that opens later is not listed', !open.circulars.some((c) => c.id === closed.data.id));

  // ---------------- apply
  const base = {
    circularId: circ.data.id, classId: c6.id, name: 'Rahim Uddin', gender: 'MALE', religion: 'ISLAM', dateOfBirth: '2014-03-15',
    mobile: '01712345678', fatherName: 'Karim Uddin', motherName: 'Salma Begum', presentAddress: { village: 'Puspokoli', district: 'Dhaka' },
  };
  check('honeypot field filled -> refused', (await pub('POST', '/public/admission/apply', { ...base, website: 'http://spam' })).status === 400);
  check('class outside the circular -> refused', (await pub('POST', '/public/admission/apply', { ...base, classId: c8.id })).status === 400);
  const a = await pub('POST', '/public/admission/apply', base);
  check('application is submitted without login', a.status === 201 && /^\d{7}$/.test(a.data.applicationNo) && a.data.accessKey?.length >= 20, JSON.stringify(a.data));
  check('the same applicant cannot apply twice', (await pub('POST', '/public/admission/apply', base)).status === 409);
  const A = a.data;

  // ---------------- photo
  const wrongKey = await pub('POST', '/public/admission/photo', form({ applicationNo: A.applicationNo, accessKey: 'wrong-key-wrong-key' }, { buffer: PNG, name: 'p.png' }));
  check('photo upload with a wrong key -> 404', wrongKey.status === 404);
  const fake = await pub('POST', '/public/admission/photo', form({ applicationNo: A.applicationNo, accessKey: A.accessKey }, { buffer: FAKE_PNG, name: 'p.png' }));
  check('a script renamed to .png is refused', fake.status === 400);
  const photo = await pub('POST', '/public/admission/photo', form({ applicationNo: A.applicationNo, accessKey: A.accessKey }, { buffer: PNG, name: 'p.png' }));
  check('real photo is accepted', photo.status === 201 && photo.data.hasPhoto, JSON.stringify(photo.data));

  // ---------------- status
  check('status with the wrong mobile -> 404', (await pub('POST', '/public/admission/status', { applicationNo: A.applicationNo, mobile: '01800000000' })).status === 404);
  const st = await pub('POST', '/public/admission/status', { applicationNo: A.applicationNo, mobile: base.mobile });
  check('status shows SUBMITTED and fee', st.status === 200 && st.data.status === 'SUBMITTED' && st.data.fee === 500 && st.data.hasPhoto);
  check('status does not leak parents or address', !('fatherName' in st.data) && !('presentAddress' in st.data) && !('accessKeyHash' in st.data));

  // ---------------- payment
  const bkash = await pub('POST', '/public/admission/pay', { applicationNo: A.applicationNo, accessKey: A.accessKey, provider: 'BKASH' });
  check('bKash says it is not connected yet', bkash.status === 400 && /not connected/i.test(bkash.data.message));
  const ssl = await pub('POST', '/public/admission/pay', { applicationNo: A.applicationNo, accessKey: A.accessKey, provider: 'SSLCOMMERZ' });
  check('SSLCommerz without credentials says it is not configured', ssl.status === 400 && /not configured/i.test(ssl.data.message));
  check('pay with a wrong key -> 404', (await pub('POST', '/public/admission/pay', { applicationNo: A.applicationNo, accessKey: 'wrong-key-wrong-key', provider: 'MOCK' })).status === 404);
  const pay = await pub('POST', '/public/admission/pay', { applicationNo: A.applicationNo, accessKey: A.accessKey, provider: 'MOCK' });
  check('test payment starts and gives a payment page', pay.status === 200 && pay.data.redirectUrl.includes('/admission/mock-pay?tran='), JSON.stringify(pay.data));
  const tranId = pay.data.tranId;

  const forged = await pub('POST', '/public/admission/payments/mock/callback', { tranId, amount: 500, status: 'PAID' }, { headers: { 'x-signature': 'deadbeef' } });
  check('a forged callback is not accepted', forged.status === 200 && forged.data.ok === false);
  const noSig = await pub('POST', '/public/admission/payments/mock/callback', { tranId, amount: 500, status: 'PAID' });
  check('a callback without a signature is not accepted', noSig.data.ok === false);
  const stillUnpaid = await pub('POST', '/public/admission/status', { applicationNo: A.applicationNo, mobile: base.mobile });
  check('after forged callbacks the application is still unpaid', stillUnpaid.data.status === 'SUBMITTED');
  check('unknown provider in the callback URL -> 400', (await pub('POST', '/public/admission/payments/paypal/callback', {})).status === 400);

  const info = await pub('GET', `/public/admission/payments/mock/${tranId}`);
  check('test payment page shows the amount', info.status === 200 && info.data.amount === 500);
  // A new payment try replaces nothing: start a second one, complete the first.
  const done = await pub('POST', '/public/admission/payments/mock/complete', { tranId, status: 'PAID' });
  check('completing the test payment marks it paid', done.data.ok === true);
  const again = await pub('POST', '/public/admission/payments/mock/complete', { tranId, status: 'PAID' });
  check('a repeated callback is harmless', again.data.ok === true);
  const paid = await pub('POST', '/public/admission/status', { applicationNo: A.applicationNo, mobile: base.mobile });
  check('applicant now sees PAID', paid.data.status === 'PAID' && paid.data.paidAt);
  check('paying again is refused', (await pub('POST', '/public/admission/pay', { applicationNo: A.applicationNo, accessKey: A.accessKey, provider: 'MOCK' })).status === 400);

  const redirect = await call('POST', '/public/admission/payments/mock/callback?r=1', { tranId: 'none', amount: 1, status: 'PAID' }, { token: null, raw: true });
  check('browser return from the provider is redirected to the status page', redirect.status === 303 && (redirect.headers.get('location') || '').includes('/admission/status'));

  // ---------------- office: list / detail
  const list = await call('GET', `/admission/applications?status=PAID&search=${A.applicationNo}`);
  check('office list finds the paid application', list.status === 200 && list.data.items.length === 1 && list.data.items[0].hasPhoto);
  const appId = list.data.items[0].id;
  const detail = (await call('GET', `/admission/applications/${appId}`)).data;
  check('detail shows the verified payment', detail.payments.some((p) => p.status === 'PAID' && p.provider === 'MOCK' && p.amount === 500));
  check('detail never includes the access key hash', !('accessKeyHash' in detail));
  check('office sees the applicant photo', (await call('GET', `/admission/applications/${appId}/photo`)).status === 200);
  const teacher = await makeUser('e2e_adm_teacher', ['SubjectTeacher']);
  check('a teacher cannot see applications', (await call('GET', '/admission/applications', undefined, { token: teacher.token })).status === 403);
  check('Accountant can see applications', (await call('GET', '/admission/applications', undefined, { token: accountant.token })).status === 200);
  check('Accountant cannot approve', (await call('POST', `/admission/applications/${appId}/approve`, { sectionId: sec(6, 'A').id, roll: 91 }, { token: accountant.token })).status === 403);

  const edited = await call('PATCH', `/admission/applications/${appId}`, { nameBn: 'রহিম উদ্দিন', previousSchool: 'Puspokoli Primary' });
  check('office can correct the application', edited.status === 200 && edited.data.nameBn === 'রহিম উদ্দিন');

  // ---------------- approve -> student
  check('approving into a section of another class is refused', (await call('POST', `/admission/applications/${appId}/approve`, { sectionId: sec(7, 'A').id, roll: 91 })).status === 400);
  const approved = await call('POST', `/admission/applications/${appId}/approve`, { sectionId: sec(6, 'A').id, roll: 91 });
  check('approval registers the applicant as a student', approved.status === 200 && approved.data.studentId && approved.data.studentCode, JSON.stringify(approved.data));
  const student = (await call('GET', `/students/${approved.data.studentId}`)).data;
  check('student carries the applicant data', student.name === 'Rahim Uddin' && student.fatherName === 'Karim Uddin' && String(student.dateOfBirth).startsWith('2014-03-15'), JSON.stringify(student).slice(0, 300));
  check('student got the applicant photo', (await call('GET', `/students/${approved.data.studentId}/photo`)).status === 200);
  check('approving twice is refused', (await call('POST', `/admission/applications/${appId}/approve`, { sectionId: sec(6, 'A').id, roll: 92 })).status === 400);
  const conv = await pub('POST', '/public/admission/status', { applicationNo: A.applicationNo, mobile: base.mobile });
  check('applicant sees CONVERTED with the student ID', conv.data.status === 'CONVERTED' && conv.data.studentCode === approved.data.studentCode);
  check('a converted application cannot be edited', (await call('PATCH', `/admission/applications/${appId}`, { name: 'Changed' })).status === 400);

  // ---------------- cash payment, reject, unpaid approve
  const b = (await pub('POST', '/public/admission/apply', { ...base, classId: c7.id, name: 'Karima Akter', gender: 'FEMALE', mobile: '01712345679' })).data;
  const c = (await pub('POST', '/public/admission/apply', { ...base, name: 'Jamal Hossain', mobile: '01712345670', dateOfBirth: '2014-01-01' })).data;
  const bId = (await call('GET', `/admission/applications?search=${b.applicationNo}`)).data.items[0].id;
  const cId = (await call('GET', `/admission/applications?search=${c.applicationNo}`)).data.items[0].id;
  check('unpaid application cannot be approved', (await call('POST', `/admission/applications/${cId}/approve`, { sectionId: sec(6, 'A').id, roll: 93 })).status === 400);
  const cash = await call('POST', `/admission/applications/${bId}/cash-payment`, { note: 'Paid at office' });
  check('cash payment marks the application paid', cash.status === 200 && cash.data.status === 'PAID' && cash.data.payments[0].provider === 'CASH');
  check('a second cash payment is refused', (await call('POST', `/admission/applications/${bId}/cash-payment`, {})).status === 400);
  check('reject needs a reason', (await call('POST', `/admission/applications/${bId}/reject`, { note: '' })).status === 400);
  const rejected = await call('POST', `/admission/applications/${bId}/reject`, { note: 'Seats are full' });
  check('application can be rejected', rejected.status === 200 && rejected.data.status === 'REJECTED');
  const bStatus = (await pub('POST', '/public/admission/status', { applicationNo: b.applicationNo, mobile: '01712345679' })).data;
  check('applicant sees the rejection reason', bStatus.status === 'REJECTED' && bStatus.note === 'Seats are full');
  check('a rejected application cannot be approved', (await call('POST', `/admission/applications/${bId}/approve`, { sectionId: sec(7, 'A').id, roll: 93 })).status === 400);

  // ---------------- report and export
  const report = (await call('GET', `/admission/report?circularId=${circ.data.id}`)).data;
  check('report counts every status', report.total === 3 && report.statuses.CONVERTED === 1 && report.statuses.REJECTED === 1 && report.statuses.SUBMITTED === 1, JSON.stringify(report.statuses));
  check('report shows money collected by method', report.collectedTotal === 1000 && report.collected.length === 2, JSON.stringify(report.collected));
  check('circular with applications cannot be deleted', (await call('DELETE', `/admission/circulars/${circ.data.id}`)).status === 409);
  check('an unused circular can be deleted', (await call('DELETE', `/admission/circulars/${closed.data.id}`)).status === 204);
  const job = await call('POST', '/admission/applications/export', { circularId: circ.data.id });
  const finished = await waitJob(job.data.id);
  check('applicant list exports to Excel', finished.status === 'SUCCEEDED' && finished.result?.rows === 3, JSON.stringify(finished).slice(0, 200));

  const audit = (await call('GET', '/audit-logs?module=admission&pageSize=50')).data;
  check('admission actions are in the audit log', audit.items.length >= 5);

  // ---------------- rate limit (last: it blocks status checks from this IP for a minute)
  let limited = false;
  for (let i = 0; i < 25 && !limited; i++) {
    const r = await pub('POST', '/public/admission/status', { applicationNo: '0000000', mobile: '01712345678' });
    if (r.status === 429) limited = true;
  }
  check('status lookups are rate-limited (no guessing application numbers)', limited);
};
