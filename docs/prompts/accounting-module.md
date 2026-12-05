# Prompt: accounting module (fees, vouchers, money receipts)

Copy the prompt below into a new Claude Code session to continue the accounting module, extend it,
or rebuild it. The "Status" section lists what already exists, so the next session starts from
there instead of from scratch.

---

## The prompt

> Develop the accounting module for the Puspokoli School Management System (NestJS API, Next.js
> web, PostgreSQL, Prisma, pnpm monorepo). It covers four kinds of money, with vouchers and money
> receipts:
>
> 1. Admission fee
> 2. Monthly fee (tuition)
> 3. Exam fee
> 4. Other financial transactions (session fee, donations, salary, bills, bank deposits...)
>
> **Decisions already made by the school (do not change without asking):**
>
> - **Double-entry, simple screens.** Ledger heads (income, expense, cash, bank). Every receipt
>   and voucher posts debit and credit automatically. Cash basis: dues reach the books only when
>   collected. The accountant only sees simple forms.
> - **Fees set per class and year; dues are tracked.** Admin sets the amount per class per year
>   for each fee head:
>   - monthly heads: per month (all months by default);
>   - exam heads: per exam;
>   - admission and other heads: once a year with a due date.
>
>   A group (Science etc.) can have its own rate. The system knows what each student owes, so
>   due reports work.
> - **Payment at the office counter only** (cash, bank, bKash, Nagad, Rocket, card) with a printed
>   money receipt. Parent online payment comes later, through the school's own SSLCommerz account.
> - **Extras in this version: waivers and scholarships only.** Waivers are a percent or a fixed
>   amount, on one fee head or on all of them. Students in the **Full Free** and **Sponsored**
>   categories pay nothing: this is a "fee exempt" flag on the student category, not hard-coded
>   per student.
> - **Not in this version:** late fines, SMS on payment, due-reminder SMS.
> - **Receipts and vouchers are never edited or deleted.** They are cancelled with a reason.
>   Only Admin can cancel. The Accountant can collect, set fees and waivers, enter vouchers, and
>   view and export reports.
> - **Money receipt:** A4 with two copies (student copy and office copy), English or Bangla,
>   amount in words, collector's name and signature. Number format `MR-26-000123`.
> - **Vouchers:** Receipt (income), Payment (expense), Contra (cash ⇄ bank) and Journal (balanced
>   debit and credit). Printable, with Prepared / Checked / Approved signature lines. Number
>   format `RV-26-00001`, `PV-`, `CV-`, `JV-`.
> - **Online admission fees** post to the books automatically.
>
> **Reports** (each with Excel export):
>
> - daily collection (by fee head, method and collector);
> - dues as of a date (by class, section and fee head);
> - money receipt list;
> - cash and bank book or any ledger statement;
> - trial balance;
> - income and expenditure.
>
> **Ground rules for this project:**
>
> - Don't commit unless asked.
> - Don't touch the live stack or database (project `puspokoli-school`). Test only on the
>   throwaway e2e stack: `pnpm test:e2e`, port 8090.
> - Never print secrets from `.env`.
> - Every table has `instituteId` and is tenant-scoped through `prisma.db`.
> - Match the existing code style; the repo is not Prettier-formatted.
> - Write files with LF line endings.

---

## Status (2026-12-06, branch `release/ac_module`, not committed yet)

All of the above is built and tested: 427 e2e checks and 69 unit tests pass.

| Part | Where |
|---|---|
| Database models + migration | `apps/api/prisma/schema.prisma` (Phase 8), `migrations/20261210000000_accounts` |
| Shared schemas, permissions (`fees:*`, `accounts:*`) | `packages/shared/src/accounts.ts`, `permissions.ts` |
| Ledgers, vouchers, default chart of accounts | `apps/api/src/modules/accounts/accounts.service.ts` |
| Fee heads, fee table, dues sync, waivers, collection, receipts | `fees.service.ts`, rules in `fee-dues.ts` |
| Reports | `reports.service.ts` |
| Receipt and voucher PDFs (EN/BN) | `print.service.ts` |
| Online admission fees to books | `admission-posting.service.ts` |
| Web pages | `apps/web/src/app/[locale]/(app)/fees/*`, `.../accounts/*`, `src/lib/fees.tsx` |
| Tests | `apps/api/test/accounts.spec.ts`, `apps/api/test/e2e/09-accounts.e2e.js` |
| Office guide | `docs/ACCOUNTING.md` |

**After deploying:**

1. Run the migration and the seed. The seed grants the new permissions to the existing roles.
2. Enter opening balances in Chart of Accounts.
3. Fill in the fee table for each class.
4. Press "Post online admission fees" once.

## Follow-up done on 2026-12-06: full waiver by category

The request: *"Add an option to give a full waiver in two categories, Full Free and Sponsored. Flag
this on the student during registration, and at other times from the student list when editing a
student."*

What was built:

- **Categories exist everywhere.** Full Free and Sponsored are created in every school: by the
  migration for existing schools, by the seed for new ones, and by `ensureDefaults` for future
  SaaS schools.
- **Registration.** Each row of the registration form can have its own category; an empty box
  uses the batch category.
- **Student list.**
  - An inline category picker on each row, with a purple *Free* tag.
  - A bulk **Set category** action. It calls `POST /students/category` and needs the
    `students:update` permission.
- **Fees update straight away.** A change emits the `student.placement.changed` event, and fees
  are recalculated:
  - unpaid charges are removed;
  - part-paid charges keep what was paid, and the rest is waived.

  Moving the student back to a paying category restores the charges.

## Follow-up done on 2026-12-06: dashboard status and printable report

The request: *"Add to the dashboard the Full Free and Sponsored student status, and also make a
printable report."*

What was built:

- **Dashboard card** with this year's free students: the total, by category and by class. It has
  Print (PDF) and Excel buttons. The data comes from `DashboardSummary.freeStudents`.
- **Report endpoint** `GET /students/reports/free`:
  - format `json`, `pdf` or `xlsx`; language `en` or `bn`;
  - filters: year, category, class, section;
  - needs the `students:view` permission.
  - The PDF has the school header, a summary by class, a list for each category, and the head
    teacher's signature.
- **A new tab** under Fees → Fee Reports.
- Service: `apps/api/src/modules/academic/students/fee-exempt-report.service.ts`.

## Follow-up done on 2026-12-06: printable due report

The request: *"Add a report in fees to show and print due reports."*

What was built:

- **API:** `GET /fees/reports/dues` now also accepts `format=pdf`, `lang=en|bn` and
  `detailed=true`. The JSON includes `lines`, the unpaid items of each student, and `byClass`.
- **PDF:** the school header; summary cards; totals by fee head and by class; then each class and
  section with its students and a subtotal (with every unpaid item when `detailed` is on); a grand
  total; and Accountant and Head Teacher signature lines.
- **Screen:** the Dues tab has Print, Print (Bangla) and *Show each unpaid item*, a by-class
  summary, and expandable rows listing each unpaid item.

## Possible next steps

- Parent online fee payment through the school's own SSLCommerz (see `docs/SAAS-PLAN.md`).
- Bangla fee names on the Bangla receipt. Use `FeeHead.nameBn` and Bangla month names; the labels
  are stored in English today.
- Late fine after a set day of the month.
- SMS to the guardian on payment, and due-reminder SMS (reuse `SmsService`, as the admission
  event does).
- A fee summary widget on the dashboard (today's collection, month's dues).
- Salary sheet and payroll that posts payment vouchers.
