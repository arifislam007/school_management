const { check, call, suite, waitJob, makeUser } = require('./lib');

module.exports = async function idCardSuite() {
  suite('Student ID cards');
  const o = (await call('GET', '/academic/setup/options')).data;
  const year = o.years.find((y) => y.isCurrent);
  const cls1 = o.classes.find((c) => c.numericValue === 1);
  const sec1A = o.sections.find((s) => s.classId === cls1.id && s.name === 'A');
  const list = (await call('GET', `/students?academicYearId=${year.id}&sectionId=${sec1A.id}&pageSize=100`)).data;
  const [first, second] = list.items;
  check('there are students to make cards for', list.total > 1);

  const isPdf = (r) => r.status === 200 && Buffer.isBuffer(r.data) && r.data.subarray(0, 5).toString() === '%PDF-' && r.data.length > 3000;

  // One student's card, every design, colour and language
  for (const template of ['classic', 'modern', 'minimal', 'elegant']) {
    const r = await call('GET', `/students/${first.id}/id-card?template=${template}&color=blue`);
    check(`${template} card opens as PDF`, isPdf(r) && (r.headers.get('content-type') || '').includes('application/pdf'), `${r.status} ${String(r.data).slice(0, 150)}`);
  }
  check('Bangla card without back side renders', isPdf(await call('GET', `/students/${first.id}/id-card?template=modern&lang=bn&backSide=false&color=maroon`)));
  check('card with a chosen "valid until" date renders', isPdf(await call('GET', `/students/${first.id}/id-card?validUntil=2027-06-30`)));
  const withBack = await call('GET', `/students/${first.id}/id-card?template=classic`);
  const noBack = await call('GET', `/students/${first.id}/id-card?template=classic&backSide=false`);
  const pages = (r) => (r.data.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  check('back side adds a second page for double-sided printing', pages(withBack) === 2 && pages(noBack) === 1, `with=${pages(withBack)} without=${pages(noBack)}`);

  check('unknown design is refused', (await call('GET', `/students/${first.id}/id-card?template=fancy`)).status === 400);
  check('unknown colour is refused', (await call('GET', `/students/${first.id}/id-card?color=gold`)).status === 400);
  check('bad date is refused', (await call('GET', `/students/${first.id}/id-card?validUntil=30-06-2027`)).status === 400);
  check('unknown student gives 404', (await call('GET', '/students/00000000-0000-4000-8000-000000000000/id-card')).status === 404);

  // Batches go to My downloads
  const bySection = await call('POST', '/students/id-cards/export', { template: 'elegant', color: 'green', filters: { academicYearId: year.id, sectionId: sec1A.id } });
  const sectionDone = await waitJob(bySection.data.id, 120_000);
  check('a section of cards exports as PDF', sectionDone.status === 'SUCCEEDED' && sectionDone.result?.cards === list.total && isPdf(await call('GET', `/jobs/${bySection.data.id}/download`)), JSON.stringify(sectionDone).slice(0, 200));

  const picked = await call('POST', '/students/id-cards/export', { template: 'minimal', studentIds: [first.id, second.id], filters: { academicYearId: year.id } });
  const pickedDone = await waitJob(picked.data.id, 120_000);
  check('cards for ticked students only', pickedDone.status === 'SUCCEEDED' && pickedDone.result?.cards === 2, JSON.stringify(pickedDone).slice(0, 200));

  const none = await call('POST', '/students/id-cards/export', { filters: { academicYearId: year.id, search: 'no-such-student-xyz' } });
  check('an empty choice is refused at once (no failed download)', none.status === 400 && /No students/.test(none.data.message), JSON.stringify(none.data));
  const tooMany = await call('POST', '/students/id-cards/export', { studentIds: Array(401).fill(first.id) });
  check('more than 400 cards at a time is refused', tooMany.status === 400);

  // Permissions: a subject teacher can open one card but cannot export batches (class teachers can)
  const teacher = await makeUser('e2e_idcard_teacher', ['SubjectTeacher']);
  check('subject teacher can open one student card', isPdf(await call('GET', `/students/${first.id}/id-card`, undefined, { token: teacher.token })));
  check('subject teacher cannot export a batch', (await call('POST', '/students/id-cards/export', { filters: { sectionId: sec1A.id } }, { token: teacher.token })).status === 403);
};
