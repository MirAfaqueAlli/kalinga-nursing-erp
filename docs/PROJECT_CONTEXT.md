# Nursing College ERP: Project Context

> Written at the start (5 December 2026). Where it differs from the decisions in `WALKTHROUGH.md`, those count: payroll, for example, was taken out later.

## What we are building
A web ERP for one nursing college in India. Programmes: GNM, ANM, B.Sc Nursing, Post Basic B.Sc, M.Sc. The college is regulated by the Indian Nursing Council (INC) and a State Nursing Council, and is affiliated to a university. The system runs the college's academic, administrative, clinical, financial, and student lifecycle operations: admission, student docbook (biodata), staff & payroll, courses and curriculum, timetable, attendance, hours, leave, fees, exams and results, clinical training, library, notices/grievances/feedback/events, add-on training & internships, alumni, and council inspection reports.

The college currently uses a paper "docbook" per student. The system must reproduce it from data and print it in the same layout. Its parts: (1) biodata with photo, (2) previous studies, (3) documents, (4) leave status per year, (5) hours per subject per year, (6) paper-wise results per year, (7) exam summary per year.

### Scope boundaries (locked)
- **Hostel management is OUT OF SCOPE — keep ONLY hostel fees:** Do NOT build hostel buildings/rooms/bed allocations, outpasses, transport routes, or campus asset/maintenance management (`C21` campus services). Keep `ENROLLMENT.is_hosteller` and `FEE_HEAD` targeting (`all` / `hostellers` / `day_scholars`) so hostel fees are billed properly inside the Fees module. (Staff Payroll stays in scope.)
- **Placement is OUT OF SCOPE — keep Training & Internship:** Do NOT build recruiters, placement drives, interview rounds, or placement offers (`C22` placement). Keep add-on `TRAINING_PROGRAM` / `TRAINING_ENROLLMENT` (e.g., NCLEX, IELTS, OET, BLS, ACLS), mandatory `INTERNSHIP`, `ALUMNI`, and Council/University inspection reports.

## Users and roles
- There is a Super Admin (system admin) with full access and no limits (`is_super` or unrestricted bypass).
- Roles are DATA, never hard-coded. The Super Admin can create any number of roles and give them any permissions. Seed roles (editable): `Super Admin`, `Principal`, `Vice-Principal`, `HOD`, `Faculty`, `Clinical Instructor`, `Accountant`, `Exam Cell`, `Librarian`, `Warden` (or remove/deactivate if unused), `Office Staff`, `Student`.
- Accounts are created by admin or office; credentials are emailed via outbox; first login forces a password change (`must_change_password`).

## Core principles (never break these)
1. **EVERYTHING CONFIGURABLE.** The Super Admin can add, edit and deactivate any list value with no limit: document types, categories, religions, boards, leave types, hour components, fee heads, payment plans, exam types, grade scale, division rules, roles. Avoid fixed SQL/code enums for business values going forward; use editable master tables (`MASTER_TYPE` + `MASTER_VALUE`). Only technical states (for example `queued`/`sent`/`failed`) may be enums.
2. **ENROLLMENT IS THE SPINE.** `STUDENT` is the permanent person. `ENROLLMENT` is that student in one academic year of one batch and section. Attendance, hours, marks, results, fees, clinical postings, leave balances and warnings all point to `ENROLLMENT`.
3. **COURSE_OFFERING IS THE TEACHING UNIT.** A course is defined once (`COURSE`), placed in a programme year and semester (`CURRICULUM_COURSE`), and taught to a batch as a `COURSE_OFFERING`. Timetable, attendance, lesson plans, study materials and exams attach to the offering.
4. **ONE BILLING FLOW.** Every charge becomes an invoice line: tuition, hostel fees (for hostellers), exam, re-evaluation, library fine, training fees. One payment and receipt path.
5. **RULES ARE DATA.** Minimum attendance, pass marks, late fees, leave rules, number formats live in tables or settings, not in code.
6. **NEVER DELETE business records.** Use `is_active` or `status`. All sensitive changes (marks, fees, attendance after lock, leave, roles) are written to `AUDIT_LOG` with old and new values via `recordAudit()`.
7. **CHUNKS OWN THEIR TABLES.** Only the owning chunk writes to its tables. Other chunks use its exported service functions. Shared tables (`STUDENT`, `ENROLLMENT`, `COURSE_OFFERING`, `USER_ACCOUNT`, `INVOICE`) change only by additive migration, recorded in `docs/BUILD_LOG.md`.

## Shared tables (key fields; see `src/db/schema.ts` for live columns)
- `USER_ACCOUNT(user_id, username UK, email UK, phone, password_hash, status, must_change_password, last_login)`
- `STUDENT(student_id, user_id FK UK, application_id FK, admission_no UK, council_enrollment_no, name, father_name, mother_name, gender, dob, blood_group, category_id/category, religion_id, photo_url, status, admission_date)`
- `ENROLLMENT(enrollment_id, student_id FK, batch_id FK, ay_id FK, section_id FK, year_no, semester_no, roll_no, is_hosteller, status)`
- `COURSE_OFFERING(offering_id, cc_id FK, batch_id FK, ay_id FK, coordinator_staff_id FK)`
- `INVOICE(invoice_id, enrollment_id FK, invoice_no UK, issued_on, due_date, total_amount, discount_amount, fine_amount, status)`
- Other key links: `PROGRAMME -> BATCH -> SECTION`; `PROGRAMME + COURSE -> CURRICULUM_COURSE`; `STAFF -> DEPARTMENT`; `ACADEMIC_YEAR` (one is current).

## Engineering conventions
- **Existing Repo & Stack (Locked):** Next.js `16.5.3` (App Router), React `19.2.8`, TypeScript, **MySQL 8** (`mysql2` + Drizzle ORM in `src/db/`), custom HTTP-only signed cookie session (`bcryptjs`), Tailwind CSS v4, Zod.
- **Next.js 16 rule:** Read `node_modules/next/dist/docs/` before writing App Router, caching, proxy/middleware, or Route Handler code (per `AGENTS.md`).
- **Incremental / Additive Changes:** A live MySQL 8 schema (`database/00..14_*.sql`) and initial modules (`src/app/(app)/{core,staff,admissions,students}`) already exist. **Always inspect existing files and `docs/BUILD_LOG.md` first.** Never drop/recreate existing working tables or overwrite existing UI/routes unless explicitly upgrading them; use **additive SQL migrations** in `database/` followed by `drizzle-kit pull` to update `src/db/schema.ts`.
- **Code Organization:** Organise new work cleanly by module/feature (`src/app/(app)/<module>/` + `src/lib/` services, shared Zod schemas, Server Actions/Route Handlers, UI, tests).
- **Database Naming:** Table and column names are `snake_case`. New tables include `created_at` and `updated_at` (and `created_by` on business tables).
- **Permissions:** Codes follow `module.entity.action` (matching `src/lib/permissions.ts`, e.g., `student.profile.view`, `fees.payment.create`). Every page, Route Handler, and Server Action checks permissions through one shared helper. Hide menu items the user cannot use, and enforce on the server.
- **Validation:** Shared Zod schema on client and server. Never trust the client.
- **UI:** Clean data tables with search, filters, sorting and pagination; forms with clear errors; responsive down to phone width; loading and empty states; confirm before destructive actions.
- **India:** Dates shown `dd/mm/yyyy` (`DD-MM-YYYY`), currency `INR` (store as fixed-decimal or integer paise, never float), phone as 10 digits with optional `+91`, academic year label like `2026-27`, timezone `Asia/Kolkata`.
- **Privacy & Security:** Hash passwords (`bcryptjs`/`argon2`), secure sessions, rate-limit login, CSRF protection, uploaded files outside web root or private storage (`./uploads` in dev, AWS S3 in prod) with signed access, mask Aadhaar and similar IDs by default (full view requires permission and is audited), no secrets in code or logs.
- **Messaging:** All email and SMS go through `MESSAGE_OUTBOX` and a sender with a provider interface (SMTP/nodemailer for email, pluggable interface for SMS). Never send inline from request handlers.
- **Files:** Use one storage abstraction (local in development, AWS S3 in production).
- **Tests:** Unit tests for business rules/math; end-to-end smoke check matching the chunk's "Done when" criteria.
- **Seed Data:** Seed examples only for convenience; everything seeded must be editable and deactivatable.

## Definition of done for every chunk
- Additive migrations run cleanly against MySQL 8 and `src/db/schema.ts` is synced via `drizzle-kit pull`; seeds are idempotent.
- `npm run lint`, type check (`npx tsc --noEmit`), `npm run build`, and tests pass.
- The chunk's "Done when" check works end to end in the browser.
- Permissions registered and enforced; audit log written for sensitive actions.
- `docs/BUILD_LOG.md` updated: tables, routes, permission codes, exported functions, settings keys, master type codes, decisions, known gaps.
- No change to another chunk's tables except an additive migration noted in the log.

## Hand-off format (append to `docs/BUILD_LOG.md` at the end of each chunk)
```markdown
## Cx: name (date)
- Tables created / changed:
- Routes and pages:
- Permission codes:
- Exported functions other chunks may call (name, inputs, output):
- Settings keys and master type codes:
- Decisions and assumptions:
- Known gaps / TODO for later chunks:
```
