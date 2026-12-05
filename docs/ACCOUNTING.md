# Fees and accounts: guide for the school office

This module covers four kinds of money:

1. **Admission fee**
2. **Monthly fee** (tuition)
3. **Exam fee**
4. **Other money in and out**: session fee, donations, salary, bills and so on

Every payment taken from a student gets a printed **money receipt**. Every other entry is a
**voucher**. The books are kept in double-entry form. You do not need to know debit and credit to
use the screens: the system posts the entries for you.

---

## 1. Set up once a year

Do these steps under **Fees → Fee Setup**.

| Step | Where | What to do |
|---|---|---|
| 1 | *Fee heads* tab | Check the four starting heads: Admission Fee, Tuition Fee, Exam Fee, Session Fee. Add more if you need them (for example *ID card*, *Lab fee*). Each head has a **kind**: Admission, Monthly, Exam or Other. Each head also has an income ledger, which is created for you. |
| 2 | *Fee table* tab | Choose the **year** and **class**. Add one line per fee: the head, the amount, and for monthly fees the months (leave it empty for all 12). For exam fees, choose the exams (leave it empty for all exams). For admission and other fees, give a due date. In classes with groups, a line can be for one group only, for example a higher fee for Science. Press **Save fee table**. Saving creates every student's dues for that class. |
| 3 | *Copy from class* | Use this when classes pay the same fees. It fills the table from another class; press *Save* afterwards. |
| 4 | Academic Setup → Student Categories | **Full Free** and **Sponsored** are created for every school and marked *Pays no fees*. Students in these categories owe nothing. Turn the switch on for any other category that should not pay. |

You can change the fee table at any time. The system then:

- updates unpaid dues to the new amount;
- removes unpaid dues that no longer apply;
- never changes or removes money that has already been paid.

New students get their dues the first time someone opens them on the collection screen. You can
also press **Update dues** to create them for every class at once.

## 2. Full Free and Sponsored students (full waiver)

A student in the **Full Free** or **Sponsored** category pays no fees at all. Free categories are
marked with a purple **Free** tag wherever a category is chosen. You can set the category:

- **At registration.** Choose the category for the whole batch at the top. To put just one
  student in a different category, use that student's own *Category / fee* box in their row.
  Leave a row's box empty to use the batch category.
- **From the student list.**
  - Change one student with the *Category* box in their row.
  - Change many at once: tick the students, then press **Set category**.
- **On the student's page,** in the *Academic* section.

When a student becomes free:

- every unpaid charge for that year is removed;
- money already paid stays on record, and the rest of that charge is waived.

Moving the student back to a paying category brings their charges back.

**Seeing who is free.**

- The **Dashboard** has a *Full Free and Sponsored students* card for the current year: the total,
  the count for each category, and the count for each class.
- The card's **Print** button makes a PDF of the whole list, with the head teacher's signature.
  The Excel button downloads the same list.
- **Fees → Fee Reports → Full Free / Sponsored** shows the same list for any year. You can filter
  it by category, class and section, and print it in English or Bangla.

## 3. Waivers and scholarships (part waiver)

**Fees → Waivers → Add waiver.** Choose:

- the student and the year;
- one fee head, or *All fee heads*;
- the discount, either as a percent (for example 50%) or as a fixed amount of taka off each charge;
- a reason.

The student's dues change straight away. Deleting a waiver brings the full fee back for charges
that are still unpaid.

## 4. Collecting fees (daily work)

On **Fees → Fee Collection**:

1. Search for the student by ID, name or mobile number. The screen shows:
   - the student's class, section and roll;
   - every charge for the year, with what is paid and what is due;
   - any unpaid charges from earlier years.
2. Tick the fees being paid. To take a part payment, change the **Pay now** amount.
   *Select all due till today* ticks everything that has fallen due.
3. Add any **other charges** that are not dues, such as a lost ID card.
4. Choose how the money is paid: Cash, Bank, bKash, Nagad, Rocket or Card. The account the money
   goes into is chosen for you, and you can change it. For anything other than cash, enter the
   slip or transaction number.
5. Press **Collect and print receipt**. The receipt opens ready to print, with two copies on one
   A4 page: one for the student and one for the office. Print it in Bangla with the **বাং**
   button.

Each receipt gets a number like `MR-26-000123`. The receipt shows:

- the amount in words;
- the name of the person who took the money;
- that person's signature, if one is saved on their user profile.

**Mistakes.** A receipt is never edited or deleted. Only an Admin can **cancel** it, and must give
a reason. When a receipt is cancelled:

- the fees it paid become due again;
- its entry in the books is reversed;
- the cancelled receipt stays in the list, marked *CANCELLED*.

## 5. Other money in and out (vouchers)

To record money that is not a student fee, go to **Accounts → Vouchers → New voucher**:

| Type | Use it for | You choose |
|---|---|---|
| **Receipt (income)** | Donation, government grant, rent received | Account the money goes into, plus income head(s) and amount |
| **Payment (expense)** | Salary, electricity bill, stationery, repairs | Account the money is paid from, plus expense head(s) and amount |
| **Contra** | Moving money between cash, bank and mobile, e.g. depositing cash in the bank | Account the money comes from, and account(s) it goes to |
| **Journal** | Corrections and anything else | Debit and credit lines; the two totals must match |

Every voucher can be printed. The printout has signature lines for *Prepared by*, *Checked by*
and *Approved by*, and the head teacher's name comes from the Institute Profile.

As with receipts, a wrong voucher is cancelled with a reason, not deleted, and only an Admin can
cancel it.

**Online admission fees** paid through the admission form go into the books on their own, under
*Admission Form Fee (online)*. Fees paid online before this module was installed can be added once
with **Accounts → Account Reports → Post online admission fees**. Pressing it again does no harm.

## 6. Reports

| Report | Where | Shows |
|---|---|---|
| Collection | Fees → Fee Reports | Money collected between two dates, totals by fee head, by payment method and by person, and every receipt |
| Dues | Fees → Fee Reports | Who owes how much on a date, by class, section or fee head, with guardian mobile numbers. Click a row to see each unpaid item. **Print** gives a PDF in English or Bangla: totals by fee head and by class, then each section's students with subtotals, a grand total and signature lines. Tick *Show each unpaid item* to list every month and fee with its amount. |
| Money receipts | Fees → Money Receipts | All receipts, searchable, with reprint and cancel |
| Cash / bank book | Accounts → Account Reports | Every entry in a cash, bank or any other account, with a running balance |
| Trial balance | Accounts → Account Reports | Every account's balance on a date. *Balanced* means the books add up |
| Income and expenditure | Accounts → Account Reports | Income and expenses for a period, and the surplus or deficit |

Every report can be downloaded as Excel by anyone with the *export* permission.

## 7. Chart of accounts

**Accounts → Chart of Accounts** lists every account:

| Codes | What they are |
|---|---|
| 1xxx | Cash and bank (assets) |
| 3xxx | Fund |
| 4xxx | Income |
| 5xxx | Expenses |

You can add new expense heads (for example *Sports*) or bank accounts (for example *Sonali Bank*).

When you start using the system, enter each account's **opening balance**: cash in hand, bank
balance and so on. Use a positive number for money the school has, and a negative number for money
it owes.

Built-in accounts can be renamed, but they cannot be deleted. An account that has been used can be
switched off, but not deleted.

## 8. Who can do what

These are the starting permissions. Change them in **Users & Roles → Roles & Permissions**.

| Permission | Accountant | Admin |
|---|---|---|
| Collect fees, print receipts | ✓ | ✓ |
| Set fees, waivers | ✓ | ✓ |
| Enter vouchers, see reports, export | ✓ | ✓ |
| **Cancel** a receipt or voucher | ✗ | ✓ |
| Mark a student Full Free / Sponsored (student *update* permission) | ✗ | ✓ |

The menus are **Fees** and **Accounts**. Teachers do not see either.

## Not in this version

The following are not built yet:

- **Online fee payment by parents.** Collection is at the office counter for now. Online payment
  will use the school's own SSLCommerz account.
- **Late fines.**
- **SMS** to guardians after a payment, or as a due reminder.
- **Fee names in Bangla on receipts.** The Bangla receipt prints its labels in Bangla, but fee
  names appear as they were saved.

---

## Technical notes (for the developer)

**Code**
- API: `apps/api/src/modules/accounts/`. Shared schemas and permissions:
  `packages/shared/src/accounts.ts`. Migration: `20261210000000_accounts`.
- The due rules are pure functions in `fee-dues.ts`, unit-tested in `test/accounts.spec.ts`.
  Money is added up in paisa (integers).

**Books**
- Cash basis: a voucher is posted when money moves. Dues (`StudentFee`) do not touch the ledgers
  until they are collected.
- Every money receipt posts one `RECEIPT` voucher in the same transaction:
  - debit the cash or bank account;
  - credit each fee head's income ledger.
- Cancelling a receipt sets the voucher's status to `CANCELLED`. Reports only read `POSTED`
  vouchers.

**Safety and numbering**
- Collection guards each due with its old `paid` value. Two cashiers taking the same due at once
  cannot both succeed; the e2e suite tests this.
- Receipt and voucher numbers come from `IdSequence`, per institute and year. Prefixes: `MR`,
  `RV`, `PV`, `CV`, `JV`.

**Setup and posting**
- The starting ledgers and fee heads are created the first time a school uses the module
  (`AccountsService.ensureDefaults`), so new schools in the SaaS setup get them too.
- Admission payments are posted by `AdmissionPostingService` on the `admission.paid` event. It is
  idempotent, using the unique key `(institute, source, sourceId)` on vouchers.

**Tests**
- End-to-end: `apps/api/test/e2e/09-accounts.e2e.js`.
