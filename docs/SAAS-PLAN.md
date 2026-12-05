# Plan: One School App, many schools on one system (SaaS)

Status: draft for review · 2026-12-05

Shared copy: https://claude.ai/artifact/Kg4SY3x9rho7Ddpr1xc1oZ

## 1. Decisions made

| Question | Decision |
|---|---|
| Brand | **One School App**, powered by **Sombhabona Innovation Hub**. Domain `sombhabona.org`. |
| Web address | Every school gets `schoolname.sombhabona.org` straight away. A school can point its own domain at us later. |
| New schools | The platform team creates each school from an owner panel. There is no public signup. |
| Pricing | Per active student per year, billed yearly or monthly. |
| Admission fee money | Each school uses its own SSLCommerz merchant account, so money goes straight to the school. The platform never holds school money. |

## 2. Where we stand

The data side already supports many schools:

- **School ID everywhere:** every table carries `instituteId`, except `PaymentWebhookLog`.
- **Automatic filtering:** a Prisma extension ([tenant-scope.ts](../apps/api/src/common/prisma/tenant-scope.ts)) filters every read and write to the logged-in user's school. Services never pass the school by hand.
- **Login checks the school:** the login token carries the school, and [jwt-auth.guard.ts](../apps/api/src/common/auth/jwt-auth.guard.ts) refuses a token whose school does not match the user.
- **Global usernames:** usernames are unique across all schools, so a user can log in without choosing a school. The Android app benefits too.
- **Per-school settings:** SMS gateway, SMS credit, roles, exams and numbering are all stored per school.

What is missing is everything around the data: knowing which school a **public** visitor wants, a **platform owner** above the schools, billing, per-school payment keys, and the infrastructure for many domains.

## 3. Places that still assume one school

These must be fixed before a second school goes live, because otherwise school B's visitors would see school A.

| Where | Today | Fix |
|---|---|---|
| [admission.service.ts:63](../apps/api/src/modules/admission/admission.service.ts#L63) | The public admission form uses the *oldest* school. | Find the school from the web address. |
| [notice.service.ts:99](../apps/api/src/modules/notice/notice.service.ts#L99) | Public notices come from the oldest school. | Same. |
| [institute.service.ts:35-46](../apps/api/src/modules/institute/institute.service.ts#L35) | Public school info and logo come from the first school. | Same. |
| [auth.service.ts:84](../apps/api/src/modules/auth/auth.service.ts#L84) | A failed login with an unknown username is filed under the first school. | File it under the school the address points to. |
| [payment-gateways.ts:74](../apps/api/src/modules/admission/payment-gateways.ts#L74) | SSLCommerz keys come from one `.env` for everyone. | Each school stores its own keys, encrypted. |
| `PaymentWebhookLog` | This table has no school. | Find the school from the transaction. |
| [seed.ts](../apps/api/prisma/seed.ts) | Creates one school when the server starts. | Becomes a "provision school" service called from the owner panel. |
| [sms-settings.service.ts:202](../apps/api/src/modules/sms/sms-settings.service.ts#L202) | The school's own SuperAdmin approves SMS credit. | The platform sells and approves SMS credit. |
| [nginx](../infra/nginx) | `server_name _`, one certificate. | Wildcard subdomain plus each school's own domain, each with HTTPS. |
| Several PDF and print services | Read `institute.findFirst()` through the filtered database. | Safe while the filter is on. Add a test that proves it. |

## 4. Phases

Each phase can be released on its own. Puspokoli keeps running throughout and becomes school #1. Its data does not move.

### Phase 1: Know the school from the address (must happen first)

- **New school fields:** `slug` (the subdomain), `customDomain`, `status` (ACTIVE, SUSPENDED or CLOSED), `paidUntil` and `plan`.
- **Find the school from the address:** a request middleware looks up the school from the `Host` header, with a short cache. It sets the school for public endpoints.
  - An unknown host gets a plain "school not found" page.
  - A suspended school gets a "service paused" page.
- **Web app:** every page reads the school's name and logo from the address. Login on `schoolA.sombhabona.org` refuses a user who belongs to school B.
- **Payment callbacks:** each one finds its school from the application the transaction belongs to. This half works already.
- **Isolation tests:** a new e2e suite creates two schools and calls every endpoint as school A with school B's IDs. Every call must give 404 or 403. This test is the main safety net; it runs in CI from then on.
- **Second wall (recommended):** PostgreSQL row-level security on the main tables. Then even a missed filter in code cannot leak data.

### Phase 2: Platform owner panel

- **Platform staff accounts** at `admin.sombhabona.org`. They are separate from all school users and have their own login and two-factor authentication.
- **Create a school:** name, subdomain and first admin. This runs provisioning, which adds the roles, exam defaults and the academic setup template the production seed builds now: classes, sections, subjects and exams. The admin must change the password at first login.
- **Run schools:** list schools with student count, SMS use, storage, last login and paid-until date. Suspend or reactivate a school.
- **SMS credit:** the platform sells SMS credit and approves school top-ups.
- **Support access (optional):** a platform staff member opens a school read-only. The school sees each visit in its audit log.

### Phase 3: Billing (per student per year)

- **Count:** a student counts if active and enrolled in the current academic year. The count is taken on a fixed day each month, so the bill is predictable.
- **Invoices:** invoice = count × rate, with a PDF. The school pays through the **platform's own** SSLCommerz account. That account is separate from the schools' admission accounts.
- **Rate:** set per school, so early schools can get a discount.
- **Unpaid schools:** 15 days' grace with a banner. After that the school becomes **read-only**: it can view and print but not change anything. Data is never deleted for non-payment.
- **Closing:** a school that leaves can download all its data as Excel files plus its uploaded files.

### Phase 4: Per-school settings that are global today

- **SSLCommerz:** each school enters its store ID and password, stored encrypted. Mock payments are switched off in production.
- **Email:** a sender name per school. Mail is sent from one platform address with "reply-to" the school.
- **Bangla and English:** each school can choose its default language.

### Phase 5: Infrastructure

- **DNS and HTTPS:**
  - A wildcard `*.sombhabona.org` record with a wildcard certificate covers every subdomain.
  - For schools' own domains, use Caddy's on-demand certificates. Caddy asks the API whether a domain belongs to an active school before it gets a certificate.
- **File storage:** move from the server's disk to S3-compatible storage, such as Cloudflare R2 or self-hosted MinIO, with one folder per school. This allows more than one API server and makes backups simple.
- **Backups:**
  - A nightly database dump copied off the server, kept 30 days.
  - A monthly test restore.
  - A per-school export.
- **Capacity:**
  - PDF making (result cards, ID cards) is the heaviest work. Limit how many PDF jobs each school runs at once so one school cannot slow the others.
  - Watch CPU and memory.
  - Start on one stronger server and add a second API server when needed.
- **Staging:** a separate test copy of the system where changes are checked before production.
- **Monitoring:** an uptime check, error alerts, and per-school request and job counts.

### Phase 6: Business and legal (not code)

- Brand name and domain.
- Terms of service, privacy policy, and a data agreement with each school, since we hold student data for them.
- Support channel (phone or WhatsApp), and a public status page.
- An onboarding guide for new schools, based on [SETUP-GUIDE.md](SETUP-GUIDE.md).

## 5. Rough size

These are working days for one developer, assuming the current pace.

| Phase | Days |
|---|---|
| Brand | **One School App**, powered by **Sombhabona Innovation Hub**. Domain `sombhabona.org`. |
| 1. School from address and isolation tests | 6–8 |
| 2. Owner panel and provisioning | 6–8 |
| 3. Billing | 6–8 |
| 4. Per-school settings | 2–3 |
| 5. Infrastructure | 4–6 |

A second school can go live after **phases 1 and 2 plus the DNS part of phase 5**. Billing can be done by hand for the first few schools while phase 3 is built.

## 6. Still to decide

1. ~~Brand name and domain~~: decided. **Sombhabona**, with addresses like `school.sombhabona.org`.
2. **Price per student per year,** and whether early schools get a discount.
3. **SMS:** does every school buy SMS credit from the platform (recommended, since there is one gateway and you earn a margin), or may a school use its own gateway?
4. **Android app:** one app on the Play Store for all schools, or a private APK per school as agreed earlier? One app is simpler; login already works across schools.
5. **Server location:** keep using the current Rocky Linux server, or move to a larger one or one inside Bangladesh?
