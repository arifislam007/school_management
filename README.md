# Puspokoli School Management System

A web application for running a Bangladeshi school, built for about 300 students and ready for
more schools later. It covers the whole school year: setup, students, attendance, routines,
notices, SMS, exams with Bangladesh GPA rules, and online admission with payments. It runs in
**English and বাংলা**.

It is one NestJS API, one Next.js web app and one PostgreSQL database, started together with
Docker Compose.

- [Features](#features)
- [Workflow diagrams](#workflow-diagrams)
- [Architecture](#architecture)
- [Quick start (Docker)](#quick-start-docker)
- [Configuration](#configuration)
- [Local development](#local-development)
- [Testing](#testing)
- [Security](#security)
- [Project structure](#project-structure)
- [Roadmap](#roadmap)

---

## Features

| Module | What it does |
|---|---|
| **Dashboard** | Students by class, male / female totals, today's attendance, latest notices, SMS balance. |
| **Academic setup** | Academic years, classes, shifts, sections, groups (Science / Business / Humanities), student categories, subjects, teacher assignments. |
| **Students** | Multi-row registration, Excel import with a preview of every row before saving, profiles with photo, class history, automatic or custom student IDs, search and Excel export. Student ID cards as PDF in 4 designs and 6 colours, English or Bangla, with an optional back side for double-sided printing. |
| **Promotion** | Move a year's students to the next class. Rolls can be kept, numbered in order, set from Excel, or set by merit from an exam result. |
| **Attendance** | Daily attendance by section, late and leave, holidays, time settings, attendance-device punches, daily and monthly reports, Excel export, and an automatic SMS to guardians of absent students. |
| **Routine** | Periods and a class routine grid that detects teacher clashes, plus each teacher's own routine. |
| **Notices** | Notices for everyone, for chosen classes or for staff, with a PDF attachment. Published notices appear on a public notice board. |
| **SMS** | Send to students, classes, staff, typed numbers or an Excel list, using templates with placeholders such as `{name}`. Counts SMS parts for Bangla and English text, shows the balance and delivery logs, and sends automatic SMS for absence, registration, results and admission payments. Credit purchases need SuperAdmin approval. |
| **Exams and results** | Exams and a grand final with weights, a grade scale, marks split into parts (CQ / MCQ / Practical) with their own pass marks, 4th-subject choice, and mark entry limited to each teacher's subjects. Results follow Bangladesh GPA rules, with merit positions, mark sheets, tabulation and Excel reports. Special (class) exams are supported too. |
| **Online admission** | A public application form with photo upload, the applicant's own status check, and online payment. The office records cash payments, rejects with a reason, and approves; approval makes the applicant a student. |
| **Fees and accounts** | Fees set per class and year (admission, monthly tuition, exam and other fees), so the system knows what every student owes. Waivers by percent or amount; Full Free and Sponsored students pay nothing. Money is collected at the counter (cash, bank, bKash, Nagad, Rocket, card) with a printed two-copy money receipt in English or Bangla. Behind the screens it is double-entry: each receipt, expense, contra and journal voucher posts debits and credits, and online admission fees reach the books on their own. Reports: daily collection, dues, cash and bank book, ledger, trial balance, income and expenditure. See [docs/ACCOUNTING.md](docs/ACCOUNTING.md). |
| **Data migration** | A wizard that imports data from the previous system (Sheba Shikkha) one entity at a time, in a fixed order. It checks each file before saving and can be run again safely. |
| **Users and roles** | Users, roles edited in a menu × action permission grid, and the institute profile with logo. |
| **Audit log** | Every create, update and delete is recorded with before and after values, plus every login, failed login and logout. |
| **My downloads** | Large exports run in the background. The finished file waits under *My downloads*. |

Default roles: **SuperAdmin** (everything), **Admin**, **ClassTeacher**, **SubjectTeacher** and
**Accountant**. Roles can be changed or added in the app.

---

## Workflow diagrams

These diagrams use Mermaid, which GitHub draws automatically.

### 1. A school year, step by step

```mermaid
flowchart TD
    A([Install and first login<br/>superadmin]) --> B[Set new password]
    B --> C[Institute profile and logo]
    C --> D[Users and roles<br/>teachers, office staff]
    D --> E[Academic setup<br/>year, classes, sections, groups, subjects]
    E --> F{Old data?}
    F -- yes --> G[Data migration wizard<br/>import from the old system]
    F -- no --> H[Register students<br/>form or Excel]
    G --> I
    H --> I[Routine and teacher assignments]
    I --> J[Daily attendance<br/>absent SMS to guardians]
    J --> K[Notices and SMS]
    K --> L[Exams: settings, configuration,<br/>4th subject, mark entry]
    L --> M[Process results<br/>Bangladesh GPA, merit]
    M --> N[Publish results<br/>result SMS]
    N --> O[Promotion to next year<br/>by roll or by merit]
    O --> J
    P([Online admission]) --> Q[Approved applicants<br/>become students]
    Q --> J
```

### 2. Who uses what

```mermaid
flowchart LR
    subgraph Public["Public (no login)"]
        AP[Applicant / guardian]
    end
    subgraph Staff["Staff (login)"]
        SA[SuperAdmin / Admin]
        CT[Class teacher]
        ST[Subject teacher]
        AC[Accountant]
    end
    AP --> PA[Admission form<br/>status check<br/>online payment]
    AP --> PN[Public notice board]
    SA --> ALL[All modules<br/>users, roles, setup, SMS, migration]
    CT --> CTW[Own sections:<br/>attendance, marks for all subjects]
    ST --> STW[Own subjects:<br/>mark entry]
    AC --> ACW[Fee collection and receipts,<br/>vouchers, account reports,<br/>admission list, SMS logs]
```

### 3. Online admission and payment

```mermaid
sequenceDiagram
    autonumber
    actor A as Applicant
    participant W as Web (public pages)
    participant API as API
    participant P as Payment provider
    actor O as School office

    O->>API: Create circular (classes, fee, dates)
    A->>W: Open /bn/admission
    W->>API: Open circulars
    A->>W: Fill the form (3 steps)
    W->>API: Submit application
    API-->>A: Application no. + private key (shown once)
    A->>API: Upload photo (with key)
    A->>API: Start payment (with key)
    API->>P: Create payment session
    P-->>A: Payment page
    A->>P: Pay
    P->>API: Callback
    API->>P: Verify (signature / validation API)
    API->>API: Check the amount, mark PAID once
    API-->>A: Back to the status page, SMS "payment received"
    O->>API: Approve: choose section and roll
    API->>API: Register as student (photo copied)
    A->>W: Status page shows "Admitted" + student ID
```

Application states:

```mermaid
stateDiagram-v2
    [*] --> SUBMITTED: form submitted
    SUBMITTED --> PAID: paid online or in cash
    SUBMITTED --> REJECTED: office rejects (reason shown)
    PAID --> REJECTED
    PAID --> APPROVED: office approves
    SUBMITTED --> APPROVED: when the fee is 0
    APPROVED --> CONVERTED: student created
    APPROVED --> PAID: registration failed, rolled back
    CONVERTED --> [*]
    REJECTED --> [*]
```

### 4. Exams and results

```mermaid
flowchart LR
    A[Grade scale and<br/>mark part codes<br/>CQ / MCQ / PR] --> B[Create exams<br/>and grand final weights]
    B --> C[Configure each class:<br/>subjects, parts,<br/>totals, pass marks]
    C --> D[4th subject choices]
    D --> E[Mark entry<br/>teachers see only<br/>their subjects]
    E --> F[Process results]
    F --> G{Every compulsory<br/>subject passed?}
    G -- no --> H[GPA 0.00, F]
    G -- yes --> I[GPA = average GP<br/>+ 4th subject bonus above 2<br/>capped at 5.00]
    H --> J[Merit: passed first,<br/>then GPA, total, roll]
    I --> J
    J --> K[Mark sheets, tabulation,<br/>Excel reports]
    J --> L[Publish, result SMS]
```

### 5. Daily attendance

```mermaid
flowchart TD
    A[Teacher opens Take Attendance] --> B{Holiday?}
    B -- yes --> X[Blocked with holiday name]
    B -- no --> C[Section list, all Present by default]
    D[Attendance device punches<br/>POST /api/devices/punch] --> C
    C --> E[Mark Absent / Late / Leave, save]
    E --> F[Saved: who saved it and when is audited]
    F --> G[Automatic SMS to guardians<br/>of absent / late students<br/>if switched on]
    F --> H[Daily, monthly and section reports<br/>Excel export in the background]
```

### 6. How a request is handled

```mermaid
flowchart LR
    B[Browser] -->|:8005| N[nginx]
    N -->|/api/*| API[NestJS API]
    N -->|everything else| WEB[Next.js]
    API --> R[Rate limit] --> J[JWT check] --> PM[Permission check<br/>menu:action]
    PM --> S[Feature service]
    S --> T[Tenant-scoped Prisma<br/>adds institute_id,<br/>hides deleted rows]
    T --> DB[(PostgreSQL)]
    S --> AU[Audit log]
    S --> EV[Events: SMS, results]
    S --> JQ[Job queue in Postgres<br/>exports, imports, SMS]
    JQ --> FS[(Uploads volume<br/>photos, PDFs, Excel)]
```

---

## Architecture

The app is deliberately simple for a school of this size. It is one **modular monolith**:
no message broker, no Redis, no cloud storage.

| Part | Technology |
|---|---|
| Web | Next.js 15 (App Router), React, Ant Design 5, TanStack Query, React Hook Form + Zod, next-intl (English / বাংলা), Recharts |
| API | NestJS 11, Prisma 6, Zod validation, Swagger at `/api/docs`, Pino logs, Helmet, rate limiting |
| Database | PostgreSQL 16 (also holds the background job queue) |
| Files | Local disk volume (`uploads`), behind one storage service so S3 / MinIO can be added later |
| Background jobs | A `jobs` table claimed with `FOR UPDATE SKIP LOCKED`: Excel exports, imports, migration, SMS sending |
| Events | In-process events (`@nestjs/event-emitter`) for automatic SMS |
| Deployment | Docker Compose: `postgres`, `api`, `web`, `nginx` |

Design choices:

- **Ready for more schools.** Every table has `institute_id`. A Prisma extension adds the logged-in
  user's institute to every query and hides soft-deleted rows, so a feature cannot read another
  school's data by mistake. Feature code uses `prisma.db`; the raw client is only for auth, seeding
  and public pages.
- **One source of truth for rules.** Zod schemas and the permission catalog live in
  `packages/shared` and are used by both the API and the web app.
- **Dhaka time.** Dates follow Asia/Dhaka; date-only values are stored as dates, not times.

---

## Quick start (Docker)

Requirements: Docker Desktop, or Docker Engine with Compose v2.

```bash
git clone <this repository>
cd Puspokoli_School
cp .env.example .env          # change the passwords and secrets (see Configuration)
docker compose up -d --build --wait
```

Always run `docker compose` **from the project folder** (where `.env` is). The `compose.yaml` there
loads `.env` and the stack in `infra/`. Running it from inside `infra/` stops with a
"POSTGRES_USER is missing" message on purpose.

Open **http://localhost:8005** on the server, or **http://<server-IP>:8005** (e.g. `http://192.168.0.10:8005`) from any
phone or computer on the school network. The app works on any address: no setting has to name it.
If other devices can't connect, allow port 8005 in the server's firewall.

First login: `superadmin` with the `SEED_ADMIN_PASSWORD` from `.env` (default `Admin@12345`).
You must set a new password right away.

| Container | Role |
|---|---|
| `postgres` | PostgreSQL 16, data in the `pgdata` volume. **Not published to the host**; only the API reaches it. |
| `api` | Applies database migrations, runs the seed (safe to repeat), then starts the API. Uploads go to the `uploads` volume. |
| `web` | Next.js server. |
| `nginx` | **The only port published to the host** (`APP_PORT`, all network interfaces). `/api/*` goes to the API, everything else to the web app. |

**Setting up the school:** follow [docs/SETUP-GUIDE.md](docs/SETUP-GUIDE.md), the step-by-step guide from first login to
published exam results.

Public pages (no login): `/bn/admission`, `/bn/admission/status` and `/bn/notices`. They are linked
from the login page.

Everyday commands (from the project folder; `make` and `pnpm dc:*` shortcuts also exist):

```bash
docker compose ps                  # container status and health
docker compose logs -f api         # follow one container's logs
docker compose stop                # stop (data is kept)
docker compose start               # start again
docker compose up -d --build       # rebuild after updating the code
```

**Starting data.** A new Docker install comes with an academic setup ready to edit: years
2022–2026, 9 classes, 18 sections, 3 groups, subjects and 7 exams with mark settings. It has **no
students** and no test SMS credits. For local development (`pnpm dev`), `SEED_SAMPLE_DATA=true`
adds the same setup plus 50 sample students. Both only run for a school with no academic years.

**Backups.** Dump the database and copy the `uploads` volume:

```bash
docker compose exec postgres pg_dump -U school school_db > backup.sql
```

**HTTPS.** Put a TLS-terminating proxy in front of nginx, or add certificates to
`infra/nginx/nginx.conf`. Then set `COOKIE_SECURE=true` and `WEB_URL=https://your-domain`.

---

## Configuration

All settings are in `.env` (copy from `.env.example`).

| Variable | Purpose |
|---|---|
| `APP_PORT` | Public port (default `8005`). |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Database login. **Change the password.** |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Token secrets, at least 32 characters each. Generate them with `openssl rand -hex 48`. |
| `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL_DAYS` | Session lengths (default 15 minutes / 7 days). |
| `WEB_URL` | Optional public address, e.g. `https://school.example.com`. Leave it empty to serve on any address. Set it for SSLCommerz (the provider calls it back) and to get full password-reset links instead of a path. |
| `COOKIE_SECURE` | `true` when served over HTTPS. |
| `RATE_LIMIT_PER_MINUTE` | Requests per minute per IP address (default 300). Login and public forms have stricter limits of their own. |
| `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD` | The first SuperAdmin account. |
| `SEED_INSTITUTE_NAME`, `SEED_INSTITUTE_EIIN` | The school created on first start. |
| `SEED_SAMPLE_DATA` | Local development only: add 50 sample students along with the academic setup. Ignored by the Docker build. |
| `DATA_ENCRYPTION_KEY` | Optional key for encrypting SMS gateway credentials. If it is not set, a key is derived from the JWT secret. |
| `PAYMENTS_MOCK_ENABLED` | The test payment page. **Set to `false` on a live server.** |
| `PAYMENT_WEBHOOK_SECRET` | Signs test payment callbacks. If it is not set, the JWT secret is used. |
| `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_SANDBOX` | SSLCommerz merchant account. It uses the sandbox until `SSLCOMMERZ_SANDBOX=false`. |

**SMS gateway.** Set it in the app under *SMS → Settings*:
- **SSL Wireless** or **BulkSMSBD**. Credentials are stored encrypted. Both adapters still need a test with a real account (see Roadmap).
- **Test gateway** for trying things out. It sends nothing; numbers ending in `0000` fail on purpose so you can see failures.

**Payments:**
- **SSLCommerz** is ready once credentials are set. Test it in the sandbox first.
- **bKash** and **Nagad** show "not connected yet" until a merchant account is added.
- **Test payment** uses a fake payment page so the admission flow can be tried without money.

---

## Local development

```bash
pnpm install
pnpm dc:db          # only PostgreSQL in Docker, published on 127.0.0.1 via infra/docker-compose.dev.yml
pnpm db:migrate
pnpm db:seed
pnpm dev            # API on :4000, web on :3000 → open http://localhost:3000
```

The web dev server forwards `/api` to `API_PROXY_TARGET`, so the login cookie works the same way
as behind nginx.

Adding a feature usually means changing these parts:

1. **Prisma model** in `apps/api/prisma/schema.prisma`, with `instituteId` and `deletedAt`.
2. **Migration** in `apps/api/prisma/migrations/`.
3. **Zod schema and permission keys** in `packages/shared`.
4. **API module** in `apps/api/src/modules/<feature>`. Use `@RequirePermissions(...)` and `prisma.db`, and record changes with `AuditService`.
5. **Web page** in `apps/web/src/app/[locale]/(app)/<feature>`, plus its menu entry in `lib/nav.tsx`.
6. **Translations** in `apps/web/messages/en.json` and `bn.json`.

---

## Testing

```bash
pnpm test           # unit tests (grading, tenant isolation, security, dates, SMS, students, accounts)
pnpm typecheck
pnpm lint
pnpm test:e2e       # end-to-end suites against a throwaway Docker stack
```

`pnpm test:e2e` starts a **separate** copy of the whole stack on port 8090 with an empty database
and sample data. It runs every suite in `apps/api/test/e2e/` against it, then deletes it. Your
running system is never touched.
- `pnpm test:e2e exam` runs only the suites whose name contains "exam".
- `KEEP=1 pnpm test:e2e` leaves the test stack running afterwards.

Last full run: **446 end-to-end checks and 69 unit tests, all passing.**

| Suite | Checks |
|---|---|
| Auth, users, roles, login audit | 27 |
| Academic setup and students | 55 |
| Background jobs, export, promotion, data migration | 37 |
| Attendance | 45 |
| Routine, notices, SMS | 51 |
| Exams and results | 55 |
| Online admission and payments | 59 |
| Student ID cards | 18 |
| Fees and accounts | 72 |

---

## Security

- **Logins.** The 15-minute access token is kept only in browser memory. The 7-day refresh token is
  in an httpOnly cookie and stored hashed in the database. Refresh tokens rotate on every use, and
  reusing an old one signs out that whole session. A password change signs the user out everywhere.
- **Password guessing.** Logins are rate-limited per IP address and per username. Unknown usernames
  and wrong passwords take the same time to answer, and every failed attempt is in the audit log.
- **Permissions** are checked on the server for every endpoint. Teachers only reach their own
  sections and subjects.
- **Tenant isolation.** Every query is scoped to the user's school automatically (see Architecture).
- **Uploads.** Photos and PDFs are checked by their content, not their file name. Files are stored
  outside the web root, under random names, and served with `nosniff`.
- **Public forms.** Rate limits, a hidden field that catches bots, and a private key per application.
  The status check never shows addresses or parents' names.
- **Payments.** Every provider callback is verified (signature or the provider's validation API) and
  the amount is checked. An application is marked paid only once, however many callbacks arrive.
- **Secrets.** SMS gateway credentials are encrypted (AES-256-GCM). Passwords and tokens are removed
  from audit snapshots.
- **Headers.** Helmet security headers on the API, `nosniff` / frame / referrer headers from nginx, and the
  database is not reachable from outside.

Before going live: change every secret in `.env`, set
`PAYMENTS_MOCK_ENABLED=false` and `COOKIE_SECURE=true` (with HTTPS), and plan regular backups.

---

## Project structure

```
apps/
  api/                     NestJS API
    prisma/                schema.prisma, migrations/, seed.ts, seed-sample.ts
    src/common/            auth guards, tenant-scoped Prisma, audit, storage, Excel, dates, crypto
    src/modules/           auth, users, roles, institute, academic, jobs, migration, attendance,
                           routine, notice, sms, exam, admission, dashboard, audit-logs
    test/                  unit tests, e2e/ suites
  web/                     Next.js app
    messages/              en.json, bn.json
    src/app/[locale]/      public pages (login, notices, admission) and (app)/ staff pages
    src/lib/               API client, auth, menu, shared hooks
packages/
  shared/                  Zod schemas, types, permission catalog, GPA and SMS helpers
infra/
  docker-compose.yml       postgres, api, web, nginx
  nginx/nginx.conf
scripts/e2e.mjs            throwaway test stack runner
Makefile                   short commands
```

---

## Roadmap

1. ✅ Monorepo, Docker Compose, auth, users, roles and permissions, institute profile, audit log
2. ✅ Academic setup, students, multi-row and Excel registration
3. ✅ Background jobs and the legacy data migration wizard
4. ✅ Attendance
5. ✅ Routines, notices, SMS
6. ✅ Exams and results
7. ✅ Online admission and payments
8. ⏳ Printable PDFs: student ID cards, admit cards, result cards and tabulation sheets are done; routines, seat plans, blank attendance sheets and the full dashboard are still to do
9. ⏳ Full security test suite, production hardening, documentation

Known gaps:
- **Password reset links are not sent by SMS yet.** They are written to the API log
  (`docker compose logs api`) for an administrator to pass on. Admins can also reset passwords from the
  Users page.
- **Real-account testing still needed.** The SSLCommerz payment adapter and the SSL Wireless and
  BulkSMSBD SMS adapters were written from the providers' public documentation and need a test with
  real accounts.
