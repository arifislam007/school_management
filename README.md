# Puspokoli School Management System

A school management system: one NestJS API, one Next.js web app and one PostgreSQL
database, run together with Docker Compose.

```
apps/web        Next.js 15 admin panel + public pages (Ant Design, TanStack Query, next-intl: English / বাংলা)
apps/api        NestJS 11 API, split into feature modules; Prisma + PostgreSQL 16; Swagger at /api/docs
packages/shared Types, Zod schemas and the permission catalog used by both apps
infra/          docker-compose.yml, nginx config
```

## Deploy with Docker Compose

Requirements: Docker Desktop (or Docker Engine + Compose v2).

```bash
cp .env.example .env        # then change the passwords and JWT secrets
docker compose -f infra/docker-compose.yml --env-file .env up -d --build
#   or: make up   /   pnpm dc:up
```

Open **http://localhost:8080** (change with `APP_PORT`).

First login: `superadmin` / the `SEED_ADMIN_PASSWORD` from `.env` (default `Admin@12345`).
You will be asked to set a new password right away.

What happens on start:

| Container | Role |
|---|---|
| `postgres` | PostgreSQL 16, data in the `pgdata` volume. Published on `127.0.0.1:5432` only. |
| `api` | Applies migrations, runs the seed (safe to repeat), starts the API. Uploads are stored in the `uploads` volume. |
| `web` | Next.js server. |
| `nginx` | The only public port. `/api/*` → API, everything else → web. |

Useful commands (`make <x>` or `pnpm dc:<x>`):

```bash
make logs s=api     # follow logs for one container
make ps             # container status and health
make down           # stop (data is kept)
make seed           # re-run the seed
```

**Sample data.** With `SEED_SAMPLE_DATA=true` (the default in `.env.example`), a school with no academic
years gets sample years 2022–2026, 9 classes, 18 sections, 3 groups, subjects and 50 students. Set it to
`false` before entering or importing real data on a fresh install.

Backups: dump the database (`docker compose ... exec postgres pg_dump -U school school_db > backup.sql`)
and copy the `uploads` volume.

For HTTPS, put a TLS-terminating proxy in front of nginx (or add certificates to
`infra/nginx/nginx.conf`) and set `COOKIE_SECURE=true` and `WEB_URL=https://...` in `.env`.

## Local development (hot reload)

```bash
pnpm install
make db             # or: pnpm dc:db   — starts only PostgreSQL in Docker
pnpm db:migrate     # create/apply migrations
pnpm db:seed
pnpm dev            # API on :4000, web on :3000 (open http://localhost:3000)
```

The web dev server forwards `/api` to `API_PROXY_TARGET`, so the login cookie works the same
way as behind nginx.

```bash
pnpm test           # unit tests
pnpm typecheck
pnpm lint
```

## How it works

- **Multi-school ready.** Every table has `institute_id`. A Prisma extension
  (`apps/api/src/common/prisma/tenant-scope.ts`) adds the logged-in user's institute to every
  query and hides soft-deleted rows, so feature code cannot read another school's data by mistake.
  Use `prisma.db` in feature code; the raw client is for auth and seeding only.
- **Auth.** 15-minute access token (kept in memory by the browser) + 7-day refresh token in an
  httpOnly cookie. Refresh tokens rotate on each use; reusing an old one signs out that session.
  Changing or resetting a password signs the user out everywhere.
- **Permissions.** Keys like `students:create`, defined once in `packages/shared/src/permissions.ts`.
  The API checks them with `@RequirePermissions(...)`, the sidebar hides menus the user cannot open,
  and roles are edited in a menu × action matrix. SuperAdmin always has every permission.
- **Audit log.** Create, update and delete actions are recorded with before/after snapshots
  (passwords and tokens are stripped).
- **Forgot password.** Until SMS arrives (Phase 5), the reset link is written to the API log
  (`make logs s=api`) for an administrator to pass on. Admins can also reset a password from the Users page.

## Online admission and payments

- Applicants use the public form at `/bn/admission` (linked from the login page). They get an
  application number and a private key; the key is needed to upload the photo and pay.
- Status check: `/bn/admission/status` with the application number and mobile.
- Payments: **Test payment** (a fake payment page, no money) is on by default so the flow can be tried.
  **Turn it off on the live server** with `PAYMENTS_MOCK_ENABLED=false`.
  **SSLCommerz** works once `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` are set (sandbox until
  `SSLCOMMERZ_SANDBOX=false`); it was written from the public API docs and must be tested in the
  sandbox first. **bKash / Nagad** need a merchant account and show "not connected yet".
- Every provider callback is verified (signature or the provider's validation API) and the amount is
  checked before an application is marked paid; repeated callbacks change nothing.
- The office can record cash payments, reject (with a reason the applicant sees), and approve:
  approval registers the applicant as a student in the chosen section, photo included.

## Build phases

1. ✅ Monorepo, Docker Compose, auth, users, roles & permissions, institute profile, audit log, web shell
2. ✅ Academic setup, students, multi-row and Excel registration
3. ✅ Background jobs + legacy data migration wizard
4. ✅ Attendance
5. ✅ Routines, notices, SMS
6. ✅ Exams and results
7. ✅ Online admission + payments
8. PDFs (ID card, admit card, mark sheet, tabulation) + full dashboard
9. Tests, production hardening, documentation
