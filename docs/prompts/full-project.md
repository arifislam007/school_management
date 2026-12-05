# Prompt history: Puspokoli School Management System (from the beginning to 2026-12-06)

This file records everything asked for in building this system, in order, with the decisions made
along the way.

How to use it:

- To start a new Claude Code session with full context, paste **Part A**. It is the master prompt
  and describes the system as it is now.
- For the record of each request and what came of it, read **Part B**.
- For the accounting module alone, see [accounting-module.md](accounting-module.md).

---

## Part A: master prompt (paste into a new session)

> You are continuing work on the **Puspokoli School Management System**. I am the client. Ask me
> before major changes; otherwise build, test and report in plain language.
>
> ### What it is
>
> A production school management system for one school (~300 students). It is multi-tenant ready
> and planned to become a multi-school SaaS. It is deployed with Docker Compose on Rocky Linux 9
> through `git pull`, and is public on port **8005** behind nginx, answering on any host name.
>
> ### Architecture (as built; it replaced the original microservice brief)
>
> - **Monorepo:** pnpm workspaces.
>   - `apps/api`: one NestJS 11 API, split into feature modules.
>   - `apps/web`: Next.js 15 App Router, Ant Design 5, TanStack Query, React Hook Form + Zod,
>     next-intl for **Bangla and English**.
>   - `packages/shared`: Zod schemas, enums, the permission catalog.
> - **Database:** one PostgreSQL database with one Prisma schema.
>   - Every table has `id uuid`, `legacy_id`, `institute_id`, `created_at`, `updated_at` and
>     `deleted_at` (soft delete).
>   - Tenant scoping is automatic through `prisma.db`, a Prisma extension that reads the institute
>     from the request context.
> - **No microservices.** No RabbitMQ, Redis, MinIO or API gateway.
>   - Side effects run on in-process events (`@nestjs/event-emitter`): absence SMS, result SMS,
>     admission paid, student registered.
>   - Background jobs run on a Postgres `jobs` table (`SELECT … FOR UPDATE SKIP LOCKED`). The
>     finished files show under *My downloads*.
>   - Files are kept on a local disk volume behind `StorageService`.
> - **PDFs** are made by Puppeteer/Chromium from HTML, which handles Bangla text correctly.
>   **Excel** is made with ExcelJS.
> - **Auth:**
>   - A 15-minute JWT access token, kept only in browser memory.
>   - A rotating refresh token in an httpOnly cookie, stored hashed in the database.
>   - RBAC is a menu × action permission grid. Logins, failed logins and logouts are audited.
> - **Containers:** postgres, api, web and nginx. Only nginx publishes a port (8005); nothing
>   else maps a port to the host.
> - **Seed:**
>   - Production gets the institute, roles, a SuperAdmin and the academic setup: years 2022–2026,
>     9 classes, sections, groups, subjects, 7 exams and a GPA scale. It gets **no demo
>     students**.
>   - Development and the e2e stack also get 50 sample students.
>
> ### Modules (all built)
>
> 1. **Identity:**
>    - login, refresh, logout, password change and reset;
>    - users, and roles edited in a permission matrix;
>    - institute profile with logo, head teacher name and signature;
>    - user signatures, which are printed on reports automatically;
>    - audit log.
> 2. **Academic setup:**
>    - years, with one marked current;
>    - classes, shifts, sections and groups;
>    - student categories, with a *Pays no fees* flag;
>    - subjects, including the 4th subject;
>    - teacher assignments.
> 3. **Students:**
>    - multi-row registration and Excel registration, with Auto or Custom ID;
>    - profile with photo and addresses, enable/disable, search;
>    - promotion by roll or by merit, and by Excel;
>    - **ID cards**: 4 designs, colours, English or Bangla, optional back side with "if found
>      please return to" the school address, no EIIN; single card or batch PDF.
> 4. **Attendance:**
>    - periods, time settings, holidays;
>    - device push API for RFID/biometric machines;
>    - section-wise entry, leave;
>    - daily and monthly reports.
> 5. **Routine and notices:** class routine with conflict checks; notices with PDF, audience
>    (all, class, staff) and a public board.
> 6. **SMS:**
>    - pluggable gateways: SSL Wireless, BulkSMSBD, and a mock gateway;
>    - templates with placeholders, Bangla/English part counting;
>    - balance, purchase requests approved by SuperAdmin, logs;
>    - automatic SMS for events, each one switchable.
> 7. **Exams:**
>    - exam setup: exams, short codes (CQ/MCQ/Practical), grade scale;
>    - marks: mark config, Grand Final weights, 4th subject, entry limited to each teacher's
>      subjects;
>    - results: processing by Bangladesh GPA rules, merit, publishing;
>    - documents: **result card PDF**, **tabulation sheet** (by student, class, section and
>      exam, in the client's format), **admit cards**;
>    - reports and special exams.
> 8. **Online admission:**
>    - public form with photo, status check;
>    - SSLCommerz with a mock provider, plus cash recorded at the office;
>    - approve, which makes the applicant a student; reports.
> 9. **Data migration:** a wizard that imports from the old *Sheba Shikkha* system, entity by
>    entity, upserting on `legacy_id`.
> 10. **Fees and accounts:** see `docs/ACCOUNTING.md`.
>     - Double-entry on a cash basis.
>     - Fees per class and year: admission, monthly, exam, other. Dues are tracked.
>     - Waivers. Full Free and Sponsored students are exempt.
>     - Counter collection with a two-copy money receipt in English or Bangla.
>     - Receipt, payment, contra and journal vouchers.
>     - Online admission fees are posted automatically.
>     - Reports: collection, dues, cash and bank book, trial balance, income and expenditure.
> 11. **Dashboard** and **My downloads**.
>
> Roles: SuperAdmin, Admin, ClassTeacher, SubjectTeacher, Accountant. The Accountant can collect
> fees, enter vouchers and see reports, but not cancel; only Admin cancels.
>
> ### Rules for working on this project
>
> - **Do not commit or push unless I ask.**
> - **Never touch the live stack or database** (compose project `puspokoli-school`).
>   - Test on the throwaway stack: `pnpm test:e2e`, project `puspokoli-e2e`, port 8090.
>     `KEEP=1` keeps it running.
>   - Do not create ad-hoc accounts in my real system.
> - **Never print secrets from `.env`.**
> - Feature code uses `prisma.db` (tenant-scoped), never the raw client, except for
>   auth/system work.
> - Every new feature gets e2e checks in `apps/api/test/e2e/` and unit tests where there are pure
>   rules.
> - Match the existing code style (the repo is not Prettier-formatted). Use LF line endings.
> - Every screen in both Bangla and English.
> - Write user-facing docs plainly, for school office staff.
>
> ### Decided plans (not built yet)
>
> - **Android app** (plan only):
>   - teachers first; guardian login later;
>   - Android only, no iPhone;
>   - offline attendance and mark entry;
>   - branding from the institute profile;
>   - shared only within the school, not on Google Play.
> - **Multi-school SaaS** (plan in `docs/SAAS-PLAN.md` on branch `release/account`):
>   - brand **One School App, powered by Sombhabona Innovation Hub**, domain **sombhabona.org**;
>   - each school at `school.sombhabona.org`, with its own domain optional later;
>   - the platform team creates schools; there is no self-signup;
>   - pricing per active student per year;
>   - each school uses its own SSLCommerz account;
>   - opening a second school is **on hold**.
> - **Accounting, later:** online fee payment by parents, late fines, payment and due-reminder
>   SMS, Bangla fee names on receipts.

---

## Part B: request history (in order)

### 2 Dec 2026: the brief and the architecture

1. **Original brief.** A production-ready School Management System as a **microservice
   monorepo**. The brief asked for:
   - 6 domain services (identity, academic, attendance, exam, communication, admission), a
     worker, an API gateway and a Next.js web app;
   - RabbitMQ, Redis/BullMQ, MinIO and one database per service;
   - work in 9 phases, stopping after each one.

   The full feature list from the brief (setup, students, routines, attendance with devices,
   exams with BD GPA, SMS, notices, admission with payments, legacy migration, PDFs and Excel,
   dashboard, Bangla/English) is what all the modules above implement.
2. *"Does RabbitMQ need for this web app?"* Explained that it is not required; Redis Streams
   could replace it.
3. *"This is for only 300 students, need to reduce complex structure."* Proposed **one NestJS
   API with modules and one PostgreSQL database**, with in-process events, a Postgres job queue
   and local disk storage: 3–4 containers instead of 13.
4. *"Yes this one perfect, now build as per; if need ask me questions, I am your client."*
   - Decision: keep `institute_id` on every table so more schools can be added later.
   - Decision: store files on local disk.
5. Fixed a Docker build error. Answered *"web login user and password"*: the SuperAdmin comes
   from the seed and must change its password on first login.
6. *"Now go with academic module."* Then: *"Now build one by one all modules. Security test and
   sanity do."* Built Phases 2–9, then ran a security review and regression tests.
7. *"Share me regression report."*
8. **Bug report from manual testing.** Fixed all of these:
   - raw translation key and placeholder error on the SMS "From Excel" help;
   - no return to the requested page after login;
   - the duplicate-roll reason only appeared on hover, and blank Name had no message;
   - "1 students" grammar;
   - section names cut off in the dropdown;
   - English left in the Bangla version;
   - login attempts added to the audit log.
9. *"For GitHub README file write full about this web app and share steps diagram of the app
   workflow."* Wrote the README with Mermaid workflow diagrams.
10. *"Now plan an Android app for this web app, not build now, just share plan and
    requirements."* The client's answers:
    - teachers first and only;
    - no iPhone;
    - offline needed;
    - branding from the institute profile;
    - shared with the school only;
    - guardian login later.

### 3 Dec 2026: deployment

11. *"Getting error with API"* and *"issue with docker compose start"*. Fixed.
12. *"Stop exposing and mapping ports to host that are not necessary, and update this app from
    localhost to all hosts."* Now only nginx publishes a port, and nginx uses `server_name _`.
13. *"I am testing exam settings but cannot do; share a full document of how to set a full
    institute step by step."* Wrote `docs/SETUP-GUIDE.md`.

### 4 Dec 2026: exam documents and signatures

14. *"Export result card option as PDF; export tabulation sheet by student, class, section,
    exam."* Then *"tabulation sheet format should be this one"*: matched the client's sample.
15. *"Now admit card part, enable print admit card."*
16. *"Update public port 8005."*
17. *"Add feature to upload head master and teacher signature that will automatically be set
    on reports where needed."*
18. Production build error on Rocky Linux 9: `storage.service` was not found. The cause was
    `.gitignore` excluding `storage`; fixed so the file is in git.
19. *"Before deploying, no need demo data on production when docker build."* Then *"only remove
    demo students information, keep other settings / academic setup."*

### 5 Dec 2026: ID cards, SaaS, accounting

20. *"Add a feature to generate Student ID Card in the student module, add some templates to
    choose."* Built 4 designs, colours, Bangla/English, a back side, single or batch PDF.
21. *"Add instruction: if found please return this to school address (fetch the address from
    institute)."*
22. *"Don't need EIIN number on ID card."*
23. *"Now plan to launch multi school as SaaS model."* The client's answers:
    - subdomain per school, plus own domain later;
    - we create the schools;
    - pricing per student per year;
    - each school uses its own SSLCommerz.
24. *"Brand name is sombhabona and subdomain like school.sombhabona.org; how to open second
    school now?"* Then *"okay keep second school now"*, read as **on hold**.
25. *"How about our Android application plan?"* Adapted the plan to the SaaS setup.
26. *"Brand name will be One School App, powered by Sombhabona Innovation Hub, domain
    sombhabona.org. Update plan for multi-school and share this in a doc."* Wrote
    `docs/SAAS-PLAN.md` and a shared Claude Doc:
    https://claude.ai/artifact/Kg4SY3x9rho7Ddpr1xc1oZ
27. *"Now I need to develop accounting module and voucher and money receipt: 1. admission fee,
    2. monthly fee, 3. exam fee, 4. other financial transactions."* The client's answers:
    - double-entry with simple screens;
    - fees set per class with dues tracked;
    - counter payment first, online later;
    - waivers, with **Full Free** and **Sponsored** students free.

    Built on branch `release/ac_module`. Results: 427 e2e checks and 69 unit tests pass. Not
    committed yet.
28. *"Write this prompt file for next reference."* Wrote `docs/prompts/accounting-module.md`.
    Then *"do this for full prompt from beginning to now"*: this file.

---

## Key documents

| File | What |
|---|---|
| `README.md` | Features, workflow diagrams, setup, testing, security |
| `docs/SETUP-GUIDE.md` | Setting up a school step by step |
| `docs/ACCOUNTING.md` | Fees and accounts guide for the office |
| `docs/SAAS-PLAN.md` (branch `release/account`) | Multi-school SaaS plan |
| `docs/prompts/accounting-module.md` | Prompt for the accounting module |
