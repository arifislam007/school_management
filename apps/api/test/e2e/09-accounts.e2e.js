const { check, call, suite, makeUser } = require('./lib');

const today = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
const sum = (list, k) => Math.round(list.reduce((s, x) => s + x[k], 0) * 100) / 100;

module.exports = async function accountsSuite() {
  suite('Accounts and fees');
  const date = today();
  const year = date.slice(0, 4);

  // ---------------------------------------------------------------- starting chart of accounts
  const opts = (await call('GET', '/fees/options')).data;
  const head = (kind) => opts.heads.find((h) => h.kind === kind);
  check('default fee heads exist (admission, monthly, exam, other)', ['ADMISSION', 'MONTHLY', 'EXAM', 'OTHER'].every((k) => head(k)), JSON.stringify(opts.heads?.map((h) => h.kind)));
  check('cash, bank and mobile accounts exist', opts.cashLedgers?.length >= 3);
  const ledgers = (await call('GET', '/accounts/ledgers')).data;
  const L = (key) => ledgers.find((l) => l.systemKey === key);
  check('income and expense ledgers are created', L('FEE_MONTHLY')?.type === 'INCOME' && L('EXP_SALARY')?.type === 'EXPENSE' && L('CASH')?.isCashBank);
  check('a built-in ledger cannot be deleted', (await call('DELETE', `/accounts/ledgers/${L('CASH').id}`)).status === 400);

  // ---------------------------------------------------------------- fee table for one class
  const o = (await call('GET', '/academic/setup/options')).data;
  const cy = o.years.find((y) => y.isCurrent);
  const fullFree = o.categories.find((c) => c.name === 'Full Free');
  check('Full Free category is fee-exempt', fullFree?.feeExempt === true);
  const exempt = (await call('GET', `/students?academicYearId=${cy.id}&categoryId=${fullFree.id}&pageSize=5`)).data.items[0];
  check('there is a Full Free student', Boolean(exempt));
  const exemptClassId = exempt.enrollment?.classId ?? exempt.enrollment?.class?.id;
  const classStudents = (await call('GET', `/students?academicYearId=${cy.id}&classId=${exemptClassId}&pageSize=100`)).data.items;
  const student = classStudents.find((s) => s.id !== exempt.id);
  check('the same class has a paying student', Boolean(student) && Boolean(exemptClassId), `class=${exemptClassId}`);

  const rateInfo = (await call('GET', `/fees/rates?academicYearId=${cy.id}&classId=${exemptClassId}`)).data;
  check('the year has 12 months to charge', rateInfo.months?.length === 12, JSON.stringify(rateInfo.months));
  const firstExam = rateInfo.exams[0];
  const saved = await call('PUT', '/fees/rates', {
    academicYearId: cy.id,
    classId: exemptClassId,
    rates: [
      { feeHeadId: head('MONTHLY').id, amount: 500, months: [] },
      { feeHeadId: head('EXAM').id, amount: 300, examIds: [firstExam.id] },
      { feeHeadId: head('ADMISSION').id, amount: 2000, dueDate: `${year}-01-15` },
    ],
  });
  check('fee table saves and creates dues', saved.status === 200 && saved.data.sync?.created > 0 && saved.data.sync?.exempt >= 1, JSON.stringify(saved.data).slice(0, 300));
  const twice = await call('PUT', '/fees/rates', { academicYearId: cy.id, classId: exemptClassId, rates: [{ feeHeadId: head('EXAM').id, amount: 1 }, { feeHeadId: head('EXAM').id, amount: 2 }] });
  check('the same head twice is refused', twice.status === 400);
  const regen = await call('POST', '/fees/dues/generate', { academicYearId: cy.id, classIds: [exemptClassId] });
  check('generating again changes nothing', regen.status === 200 && regen.data.created === 0 && regen.data.updated === 0 && regen.data.removed === 0, JSON.stringify(regen.data));

  let acc = (await call('GET', `/fees/students/${student.id}`)).data;
  check('student owes 12 months + 1 exam + admission', acc.dues?.length === 14 && acc.totals.amount === 500 * 12 + 300 + 2000, JSON.stringify(acc.totals));
  const ex = (await call('GET', `/fees/students/${exempt.id}`)).data;
  check('Full Free student owes nothing', ex.exempt === true && ex.dues.length === 0 && ex.totals.due === 0);

  // ---------------------------------------------------------------- waiver
  const w = await call('POST', '/fees/waivers', { studentId: student.id, academicYearId: cy.id, feeHeadId: head('MONTHLY').id, type: 'PERCENT', value: 50, reason: 'Poor family' });
  check('50% tuition waiver saves', w.status === 201, JSON.stringify(w.data));
  check('a waiver over 100% is refused', (await call('POST', '/fees/waivers', { studentId: student.id, academicYearId: cy.id, type: 'PERCENT', value: 120, reason: 'x' })).status === 400);
  acc = (await call('GET', `/fees/students/${student.id}`)).data;
  const jan = acc.dues.find((d) => d.period === `${year}-01`);
  const feb = acc.dues.find((d) => d.period === `${year}-02`);
  const adm = acc.dues.find((d) => d.period === 'YEAR');
  check('waiver halves each month', jan.waiver === 250 && jan.due === 250 && acc.totals.waiver === 3000, JSON.stringify(jan));

  // ---------------------------------------------------------------- collection
  const over = await call('POST', '/fees/collect', { studentId: student.id, date, method: 'CASH', dues: [{ studentFeeId: feb.id, amount: 999 }] });
  check('paying more than is due is refused', over.status === 400, JSON.stringify(over.data));
  const r = await call('POST', '/fees/collect', {
    studentId: student.id,
    date,
    method: 'CASH',
    dues: [{ studentFeeId: jan.id, amount: 250 }, { studentFeeId: adm.id, amount: 1000 }],
    extras: [{ feeHeadId: head('OTHER').id, label: 'ID card replacement', amount: 100 }],
    note: 'e2e',
  });
  const receipt = r.data;
  check('money receipt is created', r.status === 201 && receipt.total === 1350 && /^MR-\d{2}-\d{6}$/.test(receipt.receiptNo) && receipt.items.length === 3, JSON.stringify(receipt).slice(0, 300));
  check('receipt has a voucher', Boolean(receipt.voucher?.voucherNo?.startsWith('RV-')));
  acc = (await call('GET', `/fees/students/${student.id}`)).data;
  check('January is paid, admission is part-paid', acc.dues.find((d) => d.id === jan.id).status === 'PAID' && acc.dues.find((d) => d.id === adm.id).status === 'PARTIAL' && acc.dues.find((d) => d.id === adm.id).due === 1000);
  check('receipt shows in the student history', acc.receipts.some((x) => x.id === receipt.id));

  // Two cashiers taking the same due at once: only one succeeds.
  const race = await Promise.all([1, 2].map(() => call('POST', '/fees/collect', { studentId: student.id, date, method: 'CASH', dues: [{ studentFeeId: feb.id, amount: 250 }] })));
  const okCount = race.filter((x) => x.status === 201).length;
  check('the same due cannot be collected twice at once', okCount === 1 && race.some((x) => x.status === 409 || x.status === 400), race.map((x) => x.status).join(','));
  const raceReceipt = race.find((x) => x.status === 201).data;

  const isPdf = (x) => x.status === 200 && Buffer.isBuffer(x.data) && x.data.subarray(0, 5).toString() === '%PDF-';
  check('receipt prints (English)', isPdf(await call('GET', `/fees/receipts/${receipt.id}/pdf`)));
  check('receipt prints (Bangla)', isPdf(await call('GET', `/fees/receipts/${receipt.id}/pdf?lang=bn`)));
  check('voucher prints', isPdf(await call('GET', `/accounts/vouchers/${receipt.voucher.id}/pdf`)));

  const v = (await call('GET', `/accounts/vouchers/${receipt.voucher.id}`)).data;
  check('receipt voucher debits cash and credits the fee incomes', sum(v.lines, 'debit') === 1350 && sum(v.lines, 'credit') === 1350 && v.lines.find((l) => l.debit > 0).ledger.id === L('CASH').id, JSON.stringify(v.lines));
  check('a receipt voucher cannot be cancelled on its own', (await call('POST', `/accounts/vouchers/${v.id}/cancel`, { reason: 'test' })).status === 400);

  // ---------------------------------------------------------------- other transactions
  const pay = await call('POST', '/accounts/vouchers', { type: 'PAYMENT', date, cashLedgerId: L('CASH').id, party: 'Teachers', narration: 'Salary', items: [{ ledgerId: L('EXP_SALARY').id, amount: 5000 }] });
  check('payment voucher (expense) saves', pay.status === 201 && pay.data.voucherNo.startsWith('PV-'), JSON.stringify(pay.data).slice(0, 200));
  const inc = await call('POST', '/accounts/vouchers', { type: 'RECEIPT', date, cashLedgerId: L('CASH').id, party: 'Donor', items: [{ ledgerId: L('OTHER_INCOME').id, amount: 2000 }] });
  check('receipt voucher (other income) saves', inc.status === 201);
  const contra = await call('POST', '/accounts/vouchers', { type: 'CONTRA', date, cashLedgerId: L('CASH').id, items: [{ ledgerId: L('BANK').id, amount: 1000 }], narration: 'Deposit to bank' });
  check('contra voucher (cash to bank) saves', contra.status === 201);
  check('contra to an expense is refused', (await call('POST', '/accounts/vouchers', { type: 'CONTRA', date, cashLedgerId: L('CASH').id, items: [{ ledgerId: L('EXP_MISC').id, amount: 10 }] })).status === 400);
  check('unbalanced journal is refused', (await call('POST', '/accounts/vouchers', { type: 'JOURNAL', date, lines: [{ ledgerId: L('EXP_MISC').id, debit: 10 }, { ledgerId: L('FUND').id, credit: 9 }] })).status === 400);
  const jv = await call('POST', '/accounts/vouchers', { type: 'JOURNAL', date, narration: 'Correction', lines: [{ ledgerId: L('EXP_MISC').id, debit: 10 }, { ledgerId: L('EXP_STATIONERY').id, credit: 10 }] });
  check('balanced journal saves', jv.status === 201 && jv.data.voucherNo.startsWith('JV-'));

  const tb = (await call('GET', `/accounts/reports/trial-balance?date=${date}`)).data;
  check('trial balance balances', tb.balanced === true && tb.totalDebit === tb.totalCredit, JSON.stringify({ dr: tb.totalDebit, cr: tb.totalCredit }));
  const cashBook = (await call('GET', `/accounts/reports/ledger?ledgerId=${L('CASH').id}&from=${date}&to=${date}`)).data;
  check('cash book adds up', Math.round((cashBook.opening + cashBook.totalDebit - cashBook.totalCredit) * 100) === Math.round(cashBook.closing * 100) && cashBook.rows.length >= 4, JSON.stringify({ o: cashBook.opening, d: cashBook.totalDebit, c: cashBook.totalCredit, cl: cashBook.closing }));
  const ie = (await call('GET', `/accounts/reports/income-expenditure?from=${date}&to=${date}`)).data;
  check('income and expenditure includes fees, donation and salary', ie.totalIncome >= 1350 + 250 + 2000 && ie.totalExpense >= 5000 && Math.round((ie.totalIncome - ie.totalExpense) * 100) === Math.round(ie.surplus * 100), JSON.stringify({ i: ie.totalIncome, e: ie.totalExpense }));
  const xlsx = await call('GET', `/accounts/reports/trial-balance?date=${date}&format=xlsx`);
  check('trial balance exports to Excel', xlsx.status === 200 && Buffer.isBuffer(xlsx.data) && xlsx.data.subarray(0, 2).toString() === 'PK');

  // ---------------------------------------------------------------- fee reports
  const col = (await call('GET', `/fees/reports/collection?from=${date}&to=${date}`)).data;
  check('collection report counts both receipts', col.total >= 1600 && col.receipts.some((x) => x.id === receipt.id) && col.byHead.length >= 3, JSON.stringify({ t: col.total, n: col.count }));
  const dues = (await call('GET', `/fees/reports/dues?academicYearId=${cy.id}&classId=${exemptClassId}&asOf=${year}-12-31`)).data;
  const mine = dues.rows.find((x) => x.studentId === student.id);
  check('due report lists the student with the right amount', mine && mine.due === 6000 - 3000 + 300 + 2000 - 250 - 250 - 1000, JSON.stringify(mine));
  check('due report leaves out the Full Free student', !dues.rows.some((x) => x.studentId === exempt.id));
  const early = (await call('GET', `/fees/reports/dues?academicYearId=${cy.id}&classId=${exemptClassId}&asOf=${year}-01-31`)).data.rows.find((x) => x.studentId === student.id);
  // By 31 January: the rest of the admission fee, plus the exam fee if the exam has no later date.
  const examDueByJan = !firstExam.startDate || firstExam.startDate <= `${year}-01-31` ? 300 : 0;
  check('due report only counts what is due by the date', early && early.due === 1000 + examDueByJan, JSON.stringify(early));
  check('due report lists each unpaid item and a class summary', mine.lines?.length >= 1 && Math.round(mine.lines.reduce((x, l) => x + l.due, 0) * 100) === Math.round(mine.due * 100) && dues.byClass.length >= 1, JSON.stringify({ lines: mine.lines?.length, byClass: dues.byClass }));
  check('due report prints (English)', isPdf(await call('GET', `/fees/reports/dues?academicYearId=${cy.id}&classId=${exemptClassId}&asOf=${year}-12-31&format=pdf`)));
  check('due report prints (Bangla, detailed)', isPdf(await call('GET', `/fees/reports/dues?academicYearId=${cy.id}&asOf=${year}-12-31&format=pdf&lang=bn&detailed=true`)));
  check('due report exports to Excel', (await call('GET', `/fees/reports/dues?academicYearId=${cy.id}&asOf=${date}&format=xlsx`)).status === 200);

  // ---------------------------------------------------------------- permissions and cancelling
  const accountant = await makeUser('e2e_fee_accountant', ['Accountant'], 'STAFF');
  check('test accountant can log in', Boolean(accountant.token));
  check('accountant can open the collection screen', (await call('GET', `/fees/students/${student.id}`, undefined, { token: accountant.token })).status === 200);
  check('accountant cannot cancel a receipt', (await call('POST', `/fees/receipts/${receipt.id}/cancel`, { reason: 'mistake' }, { token: accountant.token })).status === 403);
  const teacher = await makeUser('e2e_fee_teacher', ['SubjectTeacher']);
  check('a teacher cannot see fees', (await call('GET', '/fees/receipts', undefined, { token: teacher.token })).status === 403);

  const cashBefore = (await call('GET', `/accounts/reports/ledger?ledgerId=${L('CASH').id}&from=${date}&to=${date}`)).data.closing;
  const cancelled = await call('POST', `/fees/receipts/${raceReceipt.id}/cancel`, { reason: 'Entered twice' });
  check('admin cancels a receipt', cancelled.status === 200 && cancelled.data.status === 'CANCELLED');
  acc = (await call('GET', `/fees/students/${student.id}`)).data;
  check('the cancelled month is due again', acc.dues.find((d) => d.id === feb.id).status === 'UNPAID');
  const cv = (await call('GET', `/accounts/vouchers/${raceReceipt.voucher.id}`)).data;
  check("the receipt's voucher is cancelled too", cv.status === 'CANCELLED');
  check('cancelling twice is refused', (await call('POST', `/fees/receipts/${raceReceipt.id}/cancel`, { reason: 'again' })).status === 409);
  const tb2 = (await call('GET', `/accounts/reports/trial-balance?date=${date}`)).data;
  const cashAfter = (await call('GET', `/accounts/reports/ledger?ledgerId=${L('CASH').id}&from=${date}&to=${date}`)).data.closing;
  check('trial balance still balances after cancelling', tb2.balanced === true);
  check('cancelling takes the money out of cash', Math.round((cashBefore - cashAfter) * 100) === 25000, JSON.stringify({ cashBefore, cashAfter }));

  // ---------------------------------------------------------------- Full Free / Sponsored flag
  const sponsored = o.categories.find((c) => c.name === 'Sponsored');
  const general = o.categories.find((c) => !c.feeExempt);
  check('Sponsored category exists and is fee-exempt', sponsored?.feeExempt === true);
  check('an accountant cannot change a category', (await call('POST', '/students/category', { academicYearId: cy.id, studentIds: [student.id], categoryId: sponsored.id }, { token: accountant.token })).status === 403);
  const flag = await call('POST', '/students/category', { academicYearId: cy.id, studentIds: [student.id], categoryId: sponsored.id });
  check('student is flagged Sponsored from the list', flag.status === 200 && flag.data.updated === 1, JSON.stringify(flag.data));
  acc = (await call('GET', `/fees/students/${student.id}`)).data;
  check('a Sponsored student owes nothing', acc.exempt === true && acc.totals.due === 0, JSON.stringify(acc.totals));
  check('money already paid is kept, the rest is waived', acc.totals.paid === 1250 && acc.dues.every((d) => d.paid > 0) && acc.dues.find((d) => d.id === adm.id)?.waiver === 1000, JSON.stringify(acc.dues.map((d) => [d.label, d.paid, d.waiver, d.status])));
  const list = (await call('GET', `/students?academicYearId=${cy.id}&categoryId=${sponsored.id}&pageSize=100`)).data;
  check('student list shows the free category', list.items.some((x) => x.id === student.id && x.enrollment.category?.feeExempt === true));
  await call('POST', '/students/category', { academicYearId: cy.id, studentIds: [student.id], categoryId: general.id });
  acc = (await call('GET', `/fees/students/${student.id}`)).data;
  check('back to a paying category brings the dues back', acc.exempt === false && acc.dues.length === 14 && acc.totals.due > 0, JSON.stringify(acc.totals));

  const sec = o.sections.find((x) => x.classId === exemptClassId);
  const reg = await call('POST', '/students/register', {
    academicYearId: cy.id,
    sectionId: sec.id,
    categoryId: general.id,
    idMode: 'AUTO',
    rows: [
      { name: 'Free Row Student', roll: 9101, religion: 'ISLAM', gender: 'MALE', categoryId: fullFree.id },
      { name: 'Paying Row Student', roll: 9102, religion: 'ISLAM', gender: 'FEMALE' },
    ],
  });
  check('registration accepts a category per student', reg.status === 201, JSON.stringify(reg.data).slice(0, 300));
  if (reg.status === 201) {
    const [freeOne, payingOne] = reg.data.students;
    const f1 = (await call('GET', `/fees/students/${freeOne.id}`)).data;
    const f2 = (await call('GET', `/fees/students/${payingOne.id}`)).data;
    check('student registered as Full Free is free', f1.exempt === true && f1.dues.length === 0);
    check('the other row takes the batch category and pays', f2.exempt === false && f2.enrollment.category?.id === general.id && f2.dues.length > 0);
  }

  // ---------------------------------------------------------------- free students on the dashboard and report
  const dash = (await call('GET', '/dashboard')).data;
  check('dashboard shows Full Free and Sponsored students', dash.freeStudents?.total >= 2 && dash.freeStudents.categories.some((c) => c.name === 'Full Free' && c.count >= 1), JSON.stringify(dash.freeStudents).slice(0, 300));
  const free = (await call('GET', `/students/reports/free?academicYearId=${cy.id}`)).data;
  check('free-student report lists only free students', free.total === dash.freeStudents.total && free.rows.every((r) => ['Full Free', 'Sponsored'].includes(r.category)), JSON.stringify(free).slice(0, 300));
  check('free-student report filters by category', (await call('GET', `/students/reports/free?categoryId=${fullFree.id}`)).data.rows.every((r) => r.category === 'Full Free'));
  check('free-student report prints (English)', isPdf(await call('GET', '/students/reports/free?format=pdf')));
  check('free-student report prints (Bangla)', isPdf(await call('GET', '/students/reports/free?format=pdf&lang=bn')));
  const fx = await call('GET', '/students/reports/free?format=xlsx');
  check('free-student report exports to Excel', fx.status === 200 && fx.data.subarray(0, 2).toString() === 'PK');

  // ---------------------------------------------------------------- online admission fees
  const first = await call('POST', '/accounts/admission-payments/post');
  const second = await call('POST', '/accounts/admission-payments/post');
  check('posting admission payments is safe to repeat', first.status === 200 && second.status === 200 && second.data.posted === 0, JSON.stringify([first.data, second.data]));
};
