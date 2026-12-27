# Nursing College ERP — Build Log

> Append one entry per completed chunk using the hand-off format in `docs/PROJECT_CONTEXT.md`.

---

## Session 0: Repo Audit — Baseline (5 Dec 2026)

Status snapshot of everything already implemented **before** the C1–C5 upgrade. This is the reference for the delta plan (missing pieces listed separately at the end of this file / in the session hand-off).

### Stack (locked)
- Next.js `16.5.3` (App Router) + React `19.2.8` + TypeScript, Tailwind CSS v4.
- MySQL 8 via `mysql2` (`mysql2/promise` singleton pool) + Drizzle ORM (`src/db/`), introspected with `drizzle-kit pull` into `src/db/schema.ts` (95 tables) + `src/db/relations.ts`.
- Custom HTTP-only signed-cookie session (HMAC-SHA256, `bcryptjs` for hashing). Zod v4 + `react-hook-form`. `lucide-react`. Minimal dependency-free PDF builder.

### Database (`database/00..14_*.sql`) — 95 tables, InnoDB / utf8mb4
- `00` database bootstrap · `01` core · `02` staff · `03` students · `04` academics · `05` attendance · `06` fees · `07` exams · `08` assignments · `09` clinical · `10` library · `11` communication · `12` deferred FK (`department.head_staff_id`) · `13` fine-grained role/permission migration · `14` `user_account.must_change_password`.
- Two DB users: `erp_migrator` (DDL+DML) and `erp_app` (DML only). Live schema mirrored 1:1 in `src/db/schema.ts` (verified `drizzle-kit pull`).

### Tables by module
| Module | Tables |
| :-- | :-- |
| Core (01) | `institution`, `department`, `programme`, `academic_year`, `user_account`, `role`, `permission`, `user_role`, `role_permission`, `audit_log` |
| Staff (02) | `designation`, `staff`, `faculty_profile`, `faculty_qualification`, `staff_attendance`, `leave_type`, `staff_leave`, `payroll` |
| Students (03) | `admission_application`, `application_document`, `student`, `guardian`, `student_document`, `student_health`, `batch`, `section`, `enrollment`, `certificate_request`, `alumni` |
| Academics (04) | `course`, `curriculum_course`, `course_offering`, `offering_faculty`, `syllabus_unit`, `lesson_plan`, `study_material`, `room`, `timetable_slot`, `substitution`, `calendar_event` |
| Attendance (05) | `attendance_session`, `attendance_record`, `student_leave_request`, `attendance_summary` |
| Fees (06) | `fee_head`, `fee_structure`, `fee_structure_item`, `invoice`, `invoice_line`, `payment`, `receipt`, `refund`, `scholarship`, `student_scholarship`, `concession`, `late_fee_rule` |
| Exams (07) | `exam_type`, `exam`, `exam_schedule`, `invigilation_duty`, `hall_ticket`, `mark`, `grade_scale`, `result`, `reevaluation_request`, `supplementary_registration`, `marksheet` |
| Assignments (08) | `assignment`, `assignment_submission` |
| Clinical (09) | `hospital`, `clinical_area`, `clinical_posting`, `clinical_attendance`, `procedure_master`, `procedure_log`, `case_study`, `clinical_evaluation` |
| Library (10) | `book_category`, `book`, `book_copy`, `library_member`, `book_issue`, `book_reservation`, `library_fine` |
| Communication (11) | `announcement`, `announcement_target`, `notification`, `disciplinary_action`, `grievance`, `feedback_form`, `feedback_question`, `feedback_response`, `feedback_answer`, `event`, `event_registration` |

### Routes and pages (`src/app`)
- **Auth:** `/(auth)/login`, `/change-password`, `/403`.
- **Core:** `/core` (dashboard), `/core/institution`, `/core/departments`, `/core/programmes`, `/core/academic-years`, `/core/users`, `/core/roles`, `/core/audit-log`.
- **Staff:** `/staff` (dashboard), `/staff/directory`, `/staff/directory/[id]`, `/staff/attendance`, `/staff/leave`, `/staff/payroll`, `/staff/settings` (designations + leave types).
- **Admissions:** `/admissions`, `/admissions/batches`, `/admissions/applications`, `/admissions/applications/[id]`.
- **Students:** `/students`, `/students/directory`, `/students/directory/[id]`, `/students/promotions`, `/students/certificates`, `/students/certificates/[id]/pdf` (route handler).
- **API:** `/api/health`, `/api/upload`.

### Permission codes (`src/lib/permissions.ts`) — 49 codes, `module.entity.action`
- **core (20):** `core.institution.view/edit`, `core.department.view/add/edit/delete`, `core.programme.view/add/delete`, `core.academic-year.view/add/edit`, `core.user.view/add/edit`, `core.role.view/add/edit`, `core.audit.view`.
- **staff (16):** `staff.designation.view/add/delete`, `staff.profile.view/add/edit`, `staff.attendance.view/edit`, `staff.leave.view/add/approve`, `staff.payroll.view/edit`.
- **student (13):** `student.application.view/add/edit`, `student.batch.view/add/delete`, `student.profile.view/edit`, `student.promote`, `student.admit`, `student.certificate.view/add/approve`, `student.alumni.edit`.
- 12 roles (`ROLE_NAMES`): Super Admin, Principal, Vice-Principal, HOD, Faculty, Clinical Instructor, Accountant, Exam Cell, Librarian, Warden, Office Staff, Student. Super Admin = all; Student = none by default. `ROLE_PERMISSIONS` maps role → codes (seeded).

### Exported helpers (`src/lib/`)
- **Auth guards** (`src/lib/auth/index.ts`): `getSessionUser()`, `requireAuth()`, `requirePermission(code)` (unauthenticated → `/login`, no permission → `/403`, `must_change_password` → `/change-password`). `SessionUser` type.
- **Session** (`src/lib/auth/session.ts`): `encodeSession`, `decodeSession`, `setSession`, `destroySession`, `getSessionToken` (cookie `erp_session`, 7-day).
- **Auth actions** (`src/lib/auth/actions.ts`): `loginAction`, `changePasswordAction`, `logoutAction`.
- **Audit** (`src/lib/audit.ts`): `recordAudit(input, tx?)` — writes `AUDIT_LOG` with old/new JSON; `toAuditValues`. (Equivalent to C1's `audit()` helper; different name.)
- **DB** (`src/db/index.ts`): `db` (Drizzle), `pool` (mysql2), `withTransaction(fn)`; types `Db`, `Tx`.
- **DB errors** (`src/lib/db-errors.ts`): `isDuplicate`, `isForeignKeyError`, `isInUse`.
- **PDF** (`src/lib/pdf.ts`): `buildTextPdf(texts)` (A4, Helvetica, no deps).
- **Misc:** `cn` (`src/lib/utils.ts`), `env` (`src/lib/env.ts`, Zod-validated).
- **Permissions registry** (`src/lib/permissions.ts`): `CORE_PERMISSIONS`, `STAFF_PERMISSIONS`, `STUDENT_PERMISSIONS`, `ALL_PERMISSIONS`, `ROLE_NAMES`, `ROLE_PERMISSIONS`.

### Server actions (per module)
- **core:** `saveInstitution`, `createDepartment`, `deleteDepartment`, `createProgramme`, `deleteProgramme`, `createAcademicYear`, `setCurrentAcademicYear`, `createUser`, `setUserStatus`, `createRole`, `saveRolePermissions`, `setDepartmentHead`.
- **staff:** `createDesignation`, `deleteDesignation`, `createLeaveType`, `deleteLeaveType`, `createStaff`, `updateFacultyProfile`, `addQualification`, `deleteQualification`, `markStaffAttendance`, `recordStaffLeave`, `decideStaffLeave`, `savePayroll`.
- **admissions:** `createBatch`, `deleteBatch`, `createSection`, `deleteSection`, `createApplication`, `setApplicationStatus`, `addApplicationDocument`, `toggleApplicationDocument`, `admitStudent` (transactional admit).
- **students:** `updateStudentBasics`, `addGuardian`, `setPrimaryGuardian`, `deleteGuardian`, `addStudentDocument`, `toggleStudentDocument`, `deleteStudentDocument`, `addHealthRecord`, `deleteHealthRecord`, `promoteBatch`, `requestCertificate`, `issueCertificate`, `convertToAlumni`.

### Seed (`npm run db:seed` → `src/db/seed.ts`)
Idempotent (`INSERT ... ON DUPLICATE KEY UPDATE`). Seeds: institution, 6 departments, academic year (`2026-27` current), 12 roles, 7 designations, 5 leave types, 49 permissions + `role_permission`, and the Super Admin `USER_ACCOUNT` (username/password/email from `.env`: `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_EMAIL`, `INSTITUTION_NAME`, `DEFAULT_ACADEMIC_YEAR`).

### Notable decisions / divergences already in the baseline
- Permission convention is 3-segment `module.entity.action` (`core.institution.view`, `student.profile.view`), matching PROJECT_CONTEXT.
- C2's spec uses `structure.*`; the repo uses `core.*` for institution/department/programme/academic-year. **Reconcile before C2-style work.**
- `AUDIT_LOG` timestamp column is `occurred_at` (C1 names it `at`); no `ip` column.
- `leave_type` uses `days_per_year` (staff-centric) rather than C4's `applies_to` + `LEAVE_ENTITLEMENT`/`LEAVE_BALANCE` model.
- Course hours are stored as `theory_hours`/`lab_hours`/`clinical_hours` on `course` and marks as `internal_max`/`external_max`/`pass_marks` on `curriculum_course` — not yet the C3 component-based `CURRICULUM_HOURS`/`ASSESSMENT_COMPONENT` model.
- No `created_at`/`updated_at`/`created_by` timestamps exist on existing tables (they were designed before that convention was locked).

### Known gaps (see DELTA plan for C1–C5)
`MASTER_TYPE`/`MASTER_VALUE`, `SYSTEM_SETTING`, `MESSAGE_TEMPLATE`/`MESSAGE_OUTBOX`, `LEAVE_ENTITLEMENT`/`LEAVE_BALANCE`, `STUDENT_ADDRESS`, `PREVIOUS_EDUCATION`, `CURRICULUM_HOURS`, `ASSESSMENT_COMPONENT`, `DIVISION_RULE`, `ENROLLMENT.is_hosteller`, plus many missing columns on existing tables and missing service helpers (`getMaster`, `getSetting`, `createUserAccount`, `getCurrentAcademicYear`, `getStudent`, leave balance services, etc.).

---

## Hand-off template (for future chunks)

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

---

## C1: Platform base (5 Dec 2026)

- **Tables created / changed:**
  - Created (`database/15_c1_platform_base.sql`): `master_type`, `master_value`, `system_setting`, `message_template`, `message_outbox`.
  - Altered (additive):
    - `user_account`: added `password_reset_token`, `reset_expires_at`, `created_at`, `updated_at`
    - `role`: added `description`, `is_super`, `is_active` (set `is_super = 1` on `Super Admin`)
    - `permission`: added `description`
    - `audit_log`: added `ip` (keeps existing `occurred_at` timestamp column)
  - Updated `src/db/schema.ts`, `src/db/relations.ts`, `database/migrate.sh`, `database/run_all.sql`.
- **Routes and pages:**
  - Auth: `/(auth)/login` (username or email + rate-limiting), `/(auth)/forgot-password`, `/(auth)/reset-password`
  - Core pages: `/core/masters`, `/core/settings`, `/core/templates` (with live `{{placeholder}}` preview), `/core/outbox`, plus upgraded `/core`, `/core/users`, `/core/roles`, `/core/audit-log`
  - API: `POST /api/internal/outbox/process` (protected by `x-cron-secret` or `core.outbox.manage`), updated `POST /api/upload` to use `requireApiPermission`
  - CLI worker: `npm run outbox:send` (`src/scripts/process-outbox.ts`), live DB audit script (`src/scripts/verify-c1.ts`)
- **Permission codes:**
  - Added to `CORE_PERMISSIONS` (`src/lib/permissions.ts`): `core.user.reset_password`, `core.role.deactivate`, `core.master.view`, `core.master.add`, `core.master.edit`, `core.master.deactivate`, `core.setting.view`, `core.setting.edit`, `core.outbox.view`, `core.outbox.manage`, `core.template.view`, `core.template.edit`
  - Auto-syncs all registered codes on server startup (`src/instrumentation.ts` → `syncPermissionsToDb`)
- **Exported functions other chunks may call:**
  - `getMaster(typeCode, options?)`, `getMasterValue(typeCode, code, options?)` (`src/lib/masters.ts`)
  - `getSetting(key, defaultValue)`, `setSetting(...)` (`src/lib/settings.ts`)
  - `createUserAccount({ email, phone, name, username?, roleIds, actorUserId?, sendCredentialsEmail? }, tx?)`, `resetUserPasswordByAdmin(...)` (`src/lib/users/create-user-account.ts`)
  - `hasPermission(user, code)`, `hasAnyPermission(user, codes)` (`src/lib/auth/can.ts`); `can(code)`, `requirePermission(code)`, `requireAnyPermission(codes)`, `requireApiPermission(code)` (`src/lib/auth/index.ts`); `useCan()`, `useCanAny()` (`src/components/permission-provider.tsx`)
  - `registerPermissions(entries)`, `getRegisteredPermissions()` (`src/lib/permissions.ts`); `syncPermissionsToDb()` (`src/lib/permission-sync.ts`)
  - `recordAudit(input, tx?)`, `audit({ action, entity, id, old, new, userId, ip }, tx?)` (`src/lib/audit.ts`)
  - `queueMessage(input, tx?)`, `dispatchOutboxIds(ids, options?)` (automatic post-commit atomic delivery for password resets, credentials, leaves, certificates, substitutions, and assignments; pooled SMTP + retry fallback), `processOutbox(options?)`, `retryOutboxMessage(id, actorUserId?)`, `cancelOutboxMessage(id, actorUserId?)` (`src/lib/messaging/outbox.ts`)
  - `renderTemplate(template, variables)`, `extractPlaceholders(template)` (`src/lib/messaging/template.ts`)
- **Settings keys and master type codes:**
  - Settings: `attendance.min_percentage_theory` (`75`), `attendance.min_percentage_practical` (`80`), `attendance.lock_after_hours` (`24`), `numbering.admission_no_pattern` (`"NC-{YEAR}-{SEQ4}"`), `numbering.receipt_no_pattern` (`"RCP-{AY}-{SEQ5}"`), `auth.app_base_url` (`"http://localhost:3000"`)
  - Master types: `document_type`, `category`, `religion`, `board`, `hour_component`, `gender`, `blood_group`, `room_type`, `enrollment_status`, `leave_applies_to`
  - Message templates: `user_credentials`, `password_reset`, `generic_notice`
- **Decisions and assumptions:**
  - Login rate-limiter uses a sliding-window in-memory store (`globalThis`-backed in `src/lib/auth/rate-limit.ts`) for 5 failures/15 min per IP+account and 20 failures/15 min per IP; suitable for single-instance EC2 deployment.
  - Password reset tokens are stored as SHA-256 hashes in `user_account.password_reset_token` with 60-minute UTC expiry (`reset_expires_at`).
  - `EmailProvider` uses `nodemailer` SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`) with `SMTP_DRIVER=mock` option for local testing; `SmsProvider` uses `StubSmsProvider` pending gateway credentials.
- **Known gaps / TODO for later chunks:**
  - **Live DB applied (5 Dec 2026):** `database/15_c1_platform_base.sql` applied with `root`; `npm run db:seed` run; `npx tsx src/scripts/verify-c1.ts` → **C1 LIVE DB AUDIT PASSED**. Live `nursing_erp` now has 100 tables (5 C1 tables + 4 extended) with 10 master types / 53 values, 6 settings, 3 templates, 58 permissions, 205 role grants; Super Admin `is_super=1`. `src/db/schema.ts` already matches (100 tables) — no `drizzle-kit pull` needed.
  - Existing `admissions` and `staff` user-creation helpers can be refactored to call `createUserAccount(...)` during their respective C4/C5 delta chunks.

---

## C2: College structure (5 Dec 2026)

- **Tables created / changed:**
  - Altered (`database/16_c2_college_structure.sql`):
    - `institution`: added `website` (`logo_url` already existed in live DB; also added `logo_url` to `01_core.sql` for fresh builds)
    - `department`: added `is_active`
    - `programme`: added `is_active`
    - `batch`: added `is_active`
    - `section`: added `is_active`
    - `room`: added `room_type_id` (FK → `master_value.value_id`, backfilled from `room_type` master) and `is_active`
    - `designation`: added `is_active`
  - Updated `src/db/schema.ts`, `src/db/relations.ts`, `database/migrate.sh`, `database/run_all.sql`.
- **Routes and pages:**
  - New: `/core/rooms` (`ROOM` CRUD with `room_type` master dropdown, search/filter, inline edit, activate/deactivate), `/core/structure` (College Structure Overview tree: Institution → Departments → Programmes → Batches → Sections)
  - Upgraded: `/core/institution` (added `website`), `/core/departments`, `/core/programmes`, `/core/academic-years` (edit + non-overlapping date check), `/core` hub, `/admissions/batches` (editable auto-suggested `<programme> <start>-<end>` batch name + soft deactivate with active-children blocks), `/staff/settings` (designation edit + soft deactivate)
- **Permission codes & reconciliation:**
  - Canonical codes added to `src/lib/permissions.ts`: `core.department.deactivate`, `core.programme.edit`, `core.programme.deactivate`, `core.room.view/add/edit/deactivate`, `core.structure.view`, `staff.designation.edit/deactivate`, `student.batch.edit/deactivate`.
  - Reconciled `structure.*` vs `core.*`: `src/lib/auth/can.ts` (`PERMISSION_ALIASES` + `resolvePermissionCode`) aliases every C2 `structure.*` code (e.g., `structure.institution.view` → `core.institution.view`, `structure.programme.create` → `core.programme.add`, `structure.room.view` → `core.room.view`, `structure.batch.create` → `student.batch.add`, `structure.designation.view` → `staff.designation.view`, `structure.overview.view` → `core.structure.view`) so both conventions work seamlessly without duplicating DB rows.
- **Exported functions other chunks may call (`src/lib/structure.ts`):**
  - `getCurrentAcademicYear(institutionId?)`
  - `getBatchesForProgramme(programmeId, options?)`
  - `getSections(batchId, options?)`
  - `listRoomsWithTypes(options?)`
  - `getCollegeStructureTree()`
  - `datesOverlap(startA, endA, startB, endB)`
- **Settings keys and master type codes:**
  - Uses `room_type` master from C1 (`classroom`, `nursing_lab`, `skill_lab`, `auditorium`, `seminar_hall`).
- **Decisions and assumptions:**
  - Soft deactivation (`is_active = 0`) is enforced across Departments, Programmes, Batches, Sections, Rooms, and Designations; deactivating parents with active children is blocked with explicit errors.
  - `room.room_type` legacy string is preserved nullable and kept synchronized alongside `room.room_type_id` FK for backward compatibility.
  - Hard-delete server actions for Department/Programme/Batch/Section were removed and their `core.department.delete`, `core.programme.delete`, `student.batch.delete` permission codes dropped (live DB cleaned: −3 permissions, −7 role grants → 67 codes) to honour the "never delete business records" principle; retire these via `is_active`. (Designation + leave-type hard-delete later removed in C4.)
- **Known gaps / TODO for later chunks:**
  - **Live DB applied (5 Dec 2026):** `database/16_c2_college_structure.sql` applied with `root`; `npm run db:seed` run; `npx tsx src/scripts/verify-c2.ts` → **C2 LIVE DB AUDIT PASSED**. Live `nursing_erp` now has `institution.website`, the six `is_active` flags (department/programme/batch/section/room/designation) and `room.room_type_id` (FK→`master_value`); permission registry synced to 70 codes. No new tables (structure reuses existing ones).

---

## C3: Curriculum (2026-12-05)

- **Tables created / changed:**
  - Created (`database/17_c3_curriculum.sql`):
    - `curriculum_hours(id, cc_id FK->curriculum_course, component_id FK->master_value [hour_component], recommended_hours, created_at, updated_at, created_by)` (`UNIQUE uk_curriculum_hours_cc_comp(cc_id, component_id)`)
    - `assessment_component(component_id, cc_id FK->curriculum_course, name, max_marks, pass_marks, sort_order, is_active, created_at, updated_at, created_by)` (`UNIQUE uk_assessment_component_cc_name(cc_id, name)`)
    - `division_rule(rule_id, min_pct, label UK, sort_order, is_active, created_at, updated_at, created_by)`
  - Altered (`database/17_c3_curriculum.sql`):
    - `course`: added `course_type_id` (FK→`master_value` for `course_type` master), `is_active`, `created_at`, `updated_at`, `created_by` (plus backfill from `course.course_type` where present)
    - `curriculum_course`: modified `semester_no` to `NULL` (optional for yearly programmes), added `sort_order`, `is_active`, `created_at`, `updated_at`, `created_by` (replaced inline `internal_max`/`external_max`/`pass_marks` usage in C3 with `assessment_component`, keeping legacy columns nullable for additive safety and backfilling any existing rows)
    - `syllabus_unit`: added `is_active`, `created_at`, `updated_at`, `created_by`
    - `exam_type`: added `is_active`, `created_at`, `updated_at`, `created_by`
    - `grade_scale`: added `is_active`, `created_at`, `updated_at`, `created_by`
  - Updated `src/db/schema.ts`, `src/db/relations.ts`, `database/migrate.sh`, `database/run_all.sql`, `src/db/seed.ts`, and froze shared contract in `docs/SHARED_TABLES.md`.
- **Routes and pages:**
  - `/curriculum` (Curriculum overview hub & configuration metrics)
  - `/curriculum/courses` (Course catalog CRUD using `course_type` master, search/filter, soft deactivate/reactivate, and per-course `SYLLABUS_UNIT` CRUD)
  - `/curriculum/builder` (Per-programme & year/semester builder, placement reorder, inline recommended hours editor across every active `hour_component` master, unlimited `ASSESSMENT_COMPONENT` CRUD, computed year totals and programme grand totals across all years)
  - `/curriculum/grading` (`GRADE_SCALE` CRUD with overlap blocking & gap warnings, `DIVISION_RULE` CRUD sorted descending by `min_pct`, `EXAM_TYPE` CRUD)
  - `/curriculum/print` (Clean A4 landscape print view with institution letterhead, per-year subjects/hours/assessment marks, year totals, and all-years programme grand totals)
- **Permission codes:**
  - Added 20 `CURRICULUM_PERMISSIONS` codes in `src/lib/permissions.ts`:
    - `curriculum.course.{view,add,edit,deactivate}`
    - `curriculum.curriculum.{view,add,edit,deactivate}`
    - `curriculum.grade_scale.{view,add,edit,deactivate}`
    - `curriculum.division_rule.{view,add,edit,deactivate}`
    - `curriculum.exam_type.{view,add,edit,deactivate}`
  - Wired into `AppSidebar` (`/curriculum` + sub-links) and role grants for Super Admin, Principal, Vice-Principal, HOD, Faculty, Clinical Instructor, Exam Cell, and Office Staff.
- **Exported functions other chunks may call:**
  - `src/lib/curriculum.ts`:
    - `getCurriculum(programmeId, yearNo?, options?)` → returns programme details, institution letterhead info, active `hourComponents`, `years[]` (with placed courses, dynamic hours map, assessment components, year totals), `assessmentColumnNames`, and `grandTotals`
    - `listCourses(options?)`, `getCourseWithUnits(courseId, options?)`, `listProgrammesForCurriculum(options?)`
    - `getExamTypes(options?)`, `getGradeScale(options?)`, `getDivisionRules(options?)`
    - `resolveGradeForPct(pct)`, `resolveDivisionForPct(pct)`
  - `src/lib/curriculum-calc.ts` (pure helpers):
    - `enrichCurriculumCourseRow(...)`, `computeCurriculumYearSummary(...)`, `buildProgrammeCurriculumSummary(...)`, `validateGradeScale(...)`, `validateDivisionRules(...)`, `sortDivisionRules(...)`, `resolveGradeBand(...)`, `resolveDivisionRule(...)`
- **Master type codes:**
  - Reads `hour_component` (C1 master: `theory`, `practical`, `clinical`, `internship` + any admin-added values).
  - Added `course_type` master (`src/lib/c1-defaults.ts`: `theory`, `practical`, `clinical`, `combined` — editable & unlimited).
- **Decisions and assumptions:**
  - Null `semester_no` in `curriculum_course` is supported for yearly nursing programmes (e.g. GNM/ANM); uniqueness on `(programme_id, course_id, year_no, semester_no)` is enforced explicitly in server actions for `semester_no IS NULL` rows as well as non-null rows, reactivating soft-deactivated placements cleanly.
  - All sensitive C3 mutations write `AUDIT_LOG` diffs (`oldValue`, `newValue`, `userId`, `ip`) via `recordAudit()`.
- **Known gaps / pending live DB verification:**
  - **Live DB applied (5 Dec 2026):** `database/17_c3_curriculum.sql` applied with `root`, then `database/18_c3_fix_grade_point.sql`; `npm run db:seed` run; `npx tsx src/scripts/verify-c3.ts` → **C3 LIVE DB AUDIT PASSED**. Live `nursing_erp` now has 103 tables (3 new: `curriculum_hours`, `assessment_component`, `division_rule`), 87 permissions, 11 master types (incl. `course_type`).
  - **Fix in `18_c3_fix_grade_point.sql`:** original `grade_scale.grade_point` was `DECIMAL(3,2)` (max 9.99) which made the seed fail on grade `O` = `10`; widened to `DECIMAL(4,2)` (schema.ts updated). Seed is now clean.

---

## C4: Staff and staff leave (2026-12-05)

- **Tables created / changed:**
  - Created (`database/19_c4_staff_leave.sql`):
    - `leave_entitlement(id, leave_type_id FK->leave_type, ay_id FK->academic_year, designation_id FK->designation nullable, programme_id FK->programme nullable, year_no nullable, allowed_days, carry_forward_days, max_consecutive_days, min_notice_days, requires_document, half_day_allowed, allow_exceed, is_active, created_at, updated_at, created_by)`
    - `leave_balance(id, person_type, staff_id FK->staff nullable, enrollment_id FK->enrollment nullable, ay_id FK->academic_year, leave_type_id FK->leave_type, allowed_days, availed_days, created_at, updated_at, created_by)` (`uk_leave_balance_staff`, `uk_leave_balance_student`)
  - Altered (`database/19_c4_staff_leave.sql`):
    - `staff`: added `gender`, `gender_id` (FK→`master_value`), `dob`, `phone`, `email`, `address`, `photo_url`, `staff_type_id` (FK→`master_value` for `staff_type`), `created_at`, `updated_at`, `created_by`
    - `faculty_profile`: added `created_at`, `updated_at`
    - `faculty_qualification`: added `file_url`, `is_active`, `created_at`, `updated_at`, `created_by`
    - `leave_type`: added `applies_to`, `applies_to_id` (FK→`master_value` for `leave_applies_to`), `is_active`, `created_at`, `updated_at`, `created_by`
    - `staff_leave`: added `ay_id` (FK→`academic_year`), `days`, `half_day`, `half_day_slot`, `reason`, `document_url`, `requires_principal`, `hod_approved_by`, `hod_decided_on`, `decided_on`, `decision_note`, `created_at`, `updated_at`, `created_by`
  - Verified existing circular FKs (`department.head_staff_id -> staff` in `12_foreign_keys.sql`, `batch.coordinator_staff_id -> staff` in `03_students.sql`) already exist; not duplicated.
  - Added private file storage helper `src/lib/storage.ts` (`env.UPLOAD_DIR`) + authenticated `/api/files/[...key]/route.ts`.
  - Updated `src/db/schema.ts`, `src/db/relations.ts`, `database/migrate.sh`, `database/run_all.sql`, `src/db/seed.ts`.
- **Routes and pages:**
  - Upgraded: `/staff` (hub with live pending counts), `/staff/directory` (search/filters, `staff_type` + `gender` masters, photo upload, multi-role `createUserAccount` login & email outbox provisioning), `/staff/directory/[id]` (edit staff details/photo, provision login if missing, qualification certificate upload & soft deactivate, leave balances), `/staff/settings` (`leave_applies_to` master, inline edit & soft deactivate for leave types), `/staff/leave` (filtered leave approval queue supporting HOD → Principal 2-stage workflow, reject notes, and cancellation restoring `availed_days`)
  - New: `/staff/leave-rules` (AY switcher, designation entitlement rule CRUD, admin button `"Generate Leave Balances for AY"`, annual staff balances table & adjust), `/staff/my-profile` (staff self-service bio/contact/photo/qualifications/attendance/payroll), `/staff/my-leave` (staff self-service balance cards, rule-validated apply with half-day & document upload, own history + cancel), `/staff/calendar` (HOD & leadership department monthly leave calendar)
- **Permission codes:**
  - Added to `STAFF_PERMISSIONS` (`src/lib/permissions.ts`):
    - `staff.leave_rule.{view,add,edit,deactivate}`
    - `staff.leave.balance.manage`
    - `staff.leave.approve_principal`
    - `staff.leave.calendar.view`
    - `staff.self.view`
  - Updated role grants and `AppSidebar` (`staff.*` sub-links gated per permission).
- **Exported functions other chunks may call (`src/lib/leave.ts` & `src/lib/leave-rules.ts`):**
  - `getApprovedLeaveRanges(staffId, from, to)` → `{ leaveId, staffId, leaveTypeId, leaveTypeName, fromDate, toDate, clippedFrom, clippedTo, days, halfDay, halfDaySlot, reason }[]`
  - `isStaffOnLeave(staffId, date)` → `Promise<boolean>`
  - `ensureStaffLeaveBalancesForAcademicYear({ ayId, staffId?, actorUserId? }, tx?)` → generates/updates `leave_balance` rows with capped carry-forward while preserving `availed_days`
  - `getStaffByUserId(userId)`, `getStaffLeaveBalances(staffId, ayId)`, `listStaffEntitlementsForYear(ayId, options?)`, `getLeavePrincipalThreshold()`, `getDepartmentLeaveCalendar({ month, deptId? })`
  - Pure engine (`src/lib/leave-rules.ts`): `validateLeaveApplication(...)`, `computeEntitledAllowedDays(...)`, `clipApprovedLeaves(...)`, `inclusiveCalendarDays(...)`, `rangesOverlap(...)`, `formatIndiaDate(...)`
- **Settings keys and master type codes:**
  - Setting: `leave.principal_approval_threshold_days` (default `3`, module `staff`)
  - Master types: `staff_type` (added C4), `leave_applies_to` (C1), `gender` (C1)
  - Message template: `staff_leave_status` (queued on HOD forward, final approval, rejection, or admin cancellation)
- **Decisions and assumptions:**
  - Removed hard delete for `leave_type`, `faculty_qualification`, and `designation` (`is_active = 0` soft deactivation per Core Principle 6). Kept legacy `staff.staff_type`, `staff.gender`, and `leave_type.applies_to` strings synchronized alongside master FK columns for backward compatibility.
  - All staff profile, entitlement, balance, and leave mutations record diffs via `recordAudit()`.
- **Known gaps / pending live DB verification:**
  - **Live DB applied (5 Dec 2026):** `database/19_c4_staff_leave.sql` applied with `root`; `npm run db:seed` run; `npx tsx src/scripts/verify-c4.ts` → **C4 LIVE DB AUDIT PASSED**. Live `nursing_erp` now has 105 tables (2 new: `leave_entitlement`, `leave_balance`), 94 permissions, 12 master types (`staff_type` added), 7 settings (`leave.principal_approval_threshold_days=3`), 4 templates (`staff_leave_status` added).
  - Hard-delete cleanup: removed the leftover `deleteDesignation` server action and `staff.designation.delete` permission code (live DB: −1 permission, −2 role grants → 94 codes), completing the "never delete business records" fix across designations and leave types.


---

## C5: Admission and student biodata (2026-12-05)

- **Tables created / changed:**
  - Created (`database/20_c5_admissions_students.sql`):
    - `student_address(address_id, student_id FK->student, address_type, address_type_id FK->master_value, line1, village, post_office, district, state, pin, is_active, created_at, updated_at, created_by)`
    - `previous_education(id, student_id FK->student, level_id FK->master_value nullable, board_id FK->master_value nullable, school_name, year_of_passing, marks_obtained, marks_total, percentage, is_active, created_at, updated_at, created_by)`
  - Altered (`database/20_c5_admissions_students.sql`):
    - `admission_application`: added `father_name`, `mother_name`, `gender`, `gender_id` (FK→`master_value`), `phone`, `email`, `category_id` (FK→`master_value`), `religion_id` (FK→`master_value`), `photo_url`, `is_hosteller`, `status_id` (FK→`master_value`), `remarks`, `draft_data` (JSON), `intake_override_reason`, `created_at`, `updated_at`, `created_by`
    - `application_document`: added `doc_type_id` (FK→`master_value`), `document_number_enc`, `document_number_masked`, `verified_by` (FK→`user_account`), `verified_on`, `remark`, `is_active`, `created_at`, `updated_at`, `created_by`
    - `student`: added `father_name`, `mother_name`, `gender_id` (FK→`master_value`), `blood_group_id` (FK→`master_value`), `category_id` (FK→`master_value`), `religion_id` (FK→`master_value`), `phone`, `email`, `created_at`, `updated_at`, `created_by`
    - `guardian`: added `relation_id` (FK→`master_value`), `email`, `is_active`, `created_at`, `updated_at`, `created_by`
    - `student_document`: added `doc_type_id` (FK→`master_value`), `number_masked_or_encrypted`, `number_masked`, `remarks`, `is_active`, `created_at`, `updated_at`, `created_by`
    - `student_health`: added `checkup_type_id` (FK→`master_value`), `file_url`, `is_active`, `created_at`, `updated_at`, `created_by`
    - `enrollment`: added **`is_hosteller`** (`TINYINT(1) NOT NULL DEFAULT 0`), `status_id` (FK→`master_value`), `created_at`, `updated_at`, `created_by`
  - Important architectural note: **`ENROLLMENT.is_hosteller` is the single hostel-status source** across the ERP (used by C11 hostel fee invoicing; maintained during admission, yearly promotion, and enrollment edits).
  - Extended `src/lib/storage.ts` subdirs (`applications`, `student-photos`, `student-docs`, `health-reports`) + authenticated upload route `src/app/api/files/upload/route.ts`.
  - Updated `src/db/schema.ts`, `src/db/relations.ts`, `database/migrate.sh`, `database/run_all.sql`, and `src/db/seed.ts`.
- **Routes and pages:**
  - Upgraded: `/admissions`, `/admissions/applications` (status tabs, search & programme filters, hostel badge), `/admissions/applications/[id]` (all C5 draft sections, required-document checklist, document upload + verification with remark/verifier, intake counter + override flow, transactional `admitStudent` pre-filling patterns and hostel flag), `/students`, `/students/directory` (search by name/admission no/roll no/phone + filter by programme/batch/section/status/hostel), `/students/directory/[id]` (7-tab docbook profile: `biodata`, `address`, `education`, `guardians`, `documents` with audited Aadhaar reveal, `health`, `enrollments` with hostel toggle + alumni/certificates; one-time portal credentials banner via signed `HttpOnly` cookie), `/students/certificates` (reads `cert_type` master).
  - New: `/admissions/applications/new` (multi-step localStorage auto-saved `<ApplicationWizard>` with `<PhotoCropper>`), `/students/my-profile` (`student.self.view` read-only personal docbook + requested document upload).
- **Permission codes:**
  - Added to `src/lib/permissions.ts`: `student.admit.override_intake`, `student.sensitive.view`, `student.self.view` (granted across Super Admin, Principal, Vice-Principal, Office Staff, and Student roles; updated `AppSidebar`).
- **Exported functions other chunks may call:**
  - `src/lib/students.ts`: `getStudent(studentId, options?)`, `getStudentByUserId(userId)`, `getEnrollment(enrollmentId)`, `getCurrentEnrollment(studentId)`, `listEnrollments(filters?)`, `listStudentsWithEnrollments(filters?)`, `generateNextAdmissionNumber(programmeId?, tx?)`, `generateNextRollNumber({ batchId, sectionId }, tx?)`, `revealSensitiveDocumentNumber({ docId, studentId, actorUserId })`
  - `src/lib/docbook-registry.ts`: `registerDocbookSection(def)`, `getDocbookSections(options?)` (Sections 1–3 ready for C5; Sections 4–7 registered placeholders for C6, C9, C14)
  - `src/lib/student-utils.ts`: `maskSensitiveNumber`, `encryptSensitiveValue`, `decryptSensitiveValue`, `formatAdmissionNumber`, `formatRollNumber`, `computeEducationPercentage`
- **Settings keys and master type codes:**
  - Settings (`src/lib/c1-defaults.ts`): `numbering.roll_no_pattern` (default `"{YEAR}-{SEC}-{SEQ3}"`), `admissions.required_documents_by_programme` (default `{}`), plus existing `numbering.admission_no_pattern` (`"NC-{YEAR}-{SEQ4}"`).
  - Master types (`src/lib/c1-defaults.ts`): `address_type`, `relation`, `level`, `application_status`, `checkup_type`, `cert_type`, `payment_mode` (plus C1 `document_type`, `category`, `religion`, `board`, `gender`, `blood_group`, `enrollment_status`).
- **Decisions and assumptions:**
  - No hard deletes anywhere in C5; addresses, previous studies, guardians, documents, and health records toggle `is_active` (`0/1`) and sensitive changes record `AUDIT_LOG` entries.
  - Sensitive IDs (such as Aadhaar card numbers) are stored AES-256-GCM encrypted (`enc:v1:...` using `AUTH_SECRET`) alongside masked strings (`XXXX-XXXX-9012`). Full reveal requires `student.sensitive.view` and writes a `student_document.reveal_sensitive` audit event.
  - Temporary portal passwords provisioned during admission/directory sync are delivered via email outbox when an email exists, or displayed once via signed `HttpOnly` cookie (`erp_student_creds`), never placed in query params or logs.
- **Known gaps / pending live DB verification:**
  - **Live DB applied (5 Dec 2026):** `database/20_c5_admissions_students.sql` applied with `root`; `npm run db:seed`; `npx tsx src/scripts/verify-c5.ts` → **C5 LIVE DB AUDIT PASSED**. Cross-chunk regression check: `verify-c1` … `verify-c5` all PASS. Live `nursing_erp` now has 107 tables (2 new: `student_address`, `previous_education`), 97 permissions, 19 master types, 9 settings, 4 templates; 21 key C5 columns confirmed (`admission_application`, `student`, `enrollment.is_hosteller`, `guardian`, `student_document`, `student_health`).
  - **Lint fix:** the C5 client components (`components/students/application-wizard.tsx`, `photo-cropper.tsx`) were adjusted to satisfy `react-hooks` rules (declaration order + one-time draft load); `npm run lint`, `tsc`, `npm test` (28/28) and `npm run build` are all green.


---

## C6: Student leave ledger and docbook print (2026-12-05)

- **Tables created / changed:**
  - Reused from C4 without duplication: `leave_type`, `leave_entitlement` (`programme_id`, `year_no`, `ay_id`, `leave_type_id`), `leave_balance` (`person_type = 'student'`, `enrollment_id`, `ay_id`, `leave_type_id`, `allowed_days`, `availed_days`).
  - Altered (`database/21_c6_student_leave_docbook.sql`):
    - `student_leave_request`: widened `leave_type`, added `ay_id` (FK→`academic_year`), `leave_type_id` (FK→`leave_type`), `days` (`DECIMAL(5,2)`), `requires_principal`, `coordinator_approved_by` (FK→`user_account`), `coordinator_decided_on`, `approved_by_user_id` (FK→`user_account`), `decided_on`, `decision_note`, `created_at`, `updated_at`, `created_by` (FK→`user_account`), plus SQL backfills for `ay_id`, `days`, `leave_type_id`.
    - `certificate_request`: added `cert_type_id` (FK→`master_value` for `cert_type`), `purpose`, `issued_by` (FK→`user_account`), `serial_no` (`UNIQUE KEY uk_certificate_serial_no`), `remarks`, `created_at`, `updated_at`, `created_by` (FK→`user_account`), plus SQL backfills.
  - Updated `src/db/schema.ts`, `src/db/relations.ts`, `database/migrate.sh`, `database/run_all.sql`, and `src/db/seed.ts`.
- **Routes and pages:**
  - New: `/students/leave-rules` (unlimited student leave types CRUD, programme-year entitlement rules, admin one-click `"Backfill Leave Balances for AY"`, student balance inspector/adjuster), `/students/leave` (filtered coordinator/Principal approval queue, office leave entry with balance lookup + doc upload, 2-stage threshold sign-off, cancel restoring balance, outbox notification, live enrollment leave ledger preview), `/students/my-leave` (`student.self.view` leave balances, request form with doc upload, Year leave ledger preview, cancel own leave), `/students/[id]/docbook` (A4 portrait printable docbook using section registry + college letterhead/logo, student photo, signature block), `/students/[id]/docbook/pdf` (multi-page PDF summary download).
  - Upgraded: `/students` (links to Leave Queue, Leave Rules & Balances, My Leave), `/students/directory/[id]` & `/students/my-profile` (`Print Docbook` buttons), `/students/certificates` (student self-request + office issue with sequential serial number & purpose), `/students/certificates/[id]/pdf` (renders editable `cert_template_*` template + serial no + purpose + institution details), `/staff/leave` & `/staff/leave-rules` (include `applies_to IN ('staff', 'both')`).
- **Permission codes:**
  - Added to `STUDENT_PERMISSIONS` (`src/lib/permissions.ts`): `student.docbook.view`, `student.leave.view`, `student.leave.add`, `student.leave.approve`, `student.leave.approve_principal`, `student.leave.cancel`, `student.leave_rule.view`, `student.leave_rule.add`, `student.leave_rule.edit`, `student.leave_rule.deactivate`, `student.leave.balance.manage`.
  - Granted to Principal, Vice-Principal, HOD/Faculty/Clinical Instructor (batch coordinators), and Office Staff; Student portal (`student.self.view`) permits own `/students/my-leave`, own `/students/[id]/docbook`, and own certificate request/download on `/students/certificates`.
- **Exported functions other chunks may call:**
  - `src/lib/student-leave.ts`:
    - `createLeaveBalances(enrollmentId, { actorUserId? }, tx?)` → `{ enrollmentId, ayId, balancesUpserted }` (wired into C5 `admitStudent` and `promoteBatch`; exported for C23/backfills)
    - `backfillStudentLeaveBalancesForYear({ ayId, programmeId?, yearNo?, actorUserId? })` → `{ enrollmentsProcessed, balancesUpserted }`
    - `getApprovedStudentLeave(enrollmentId, date)` → `Array<{ leaveId, enrollmentId, leaveTypeId, leaveTypeName, fromDate, toDate, days, reason }>` (for C8 attendance)
    - `isStudentOnApprovedLeave(enrollmentId, date)` → `Promise<boolean>`
    - `getLeaveLedger(enrollmentId, options?)` → `StudentYearLeaveLedger | null` (`{ enrollmentId, studentId, ayId, ayLabel, yearNo, programmeName, batchName, rollNo, types: [{ leaveTypeId, leaveTypeName, allowedDays, availedDays, remainingDays, entries: [{ leaveId, fromDate, toDate, dateRangeLabel, days, reason, status }] }], totalAllowedDays, totalAvailedDays }`)
    - `getStudentLeaveLedgersByYear(studentId, options?)` → `StudentYearLeaveLedger[]`
    - `getStudentLeaveBalances(enrollmentId, ayId?)`, `listStudentEntitlementsForYear(ayId, options?)`, `getStudentPrincipalThreshold()`, `getStudentEnrollmentForUser(userId)`
  - `src/lib/certificates.ts`: `generateNextCertificateSerial(issuedYear, tx?)`, `renderCertificateContent(...)`
  - `src/lib/pdf.ts`: added `buildMultiPageTextPdf(pages)` and `wrapPdfLines(text, maxChars)` alongside `buildTextPdf(texts)`.
- **How later chunks register Docbook sections (for C9, C14, C16):**
  1. Pure metadata registry (`src/lib/docbook-registry.ts`): call `registerDocbookSection({ key, order, title, description, ownerChunk, isReady: true })` (existing reserved keys: `subject_hours` order `5` [C9], `paper_results` order `6` [C14], `exam_summary` order `7` [C14]; new sections like `clinical_summary` can use order `8` [C16]).
  2. JSX section renderer registry (`src/lib/docbook.ts`): call `registerDocbookSectionRenderer({ key, order, title, description, ownerChunk, render: async (ctx) => <YourSectionComponent ctx={ctx} /> })`, where `ctx` provides `ctx.student`, `ctx.institution`, `ctx.leaveLedgers`, `ctx.printedOnIndia`, and `ctx.firstEnrollmentBatchYear` (and your `render` function can query your own chunk's exported service helpers for `ctx.student.studentId` / `ctx.student.enrollments`). Import your registration module alongside `ensureCoreDocbookSectionsRegistered()` in `src/app/(app)/students/[id]/docbook/page.tsx` and `/students/[id]/docbook` automatically prints your section on its own A4 page in numeric `order`.
- **Settings keys and master type codes:**
  - Settings (`src/lib/c1-defaults.ts`): `leave.student_principal_approval_threshold_days` (default `5`), `numbering.certificate_serial_pattern` (default `"CERT-{YEAR}-{SEQ5}"`).
  - Master updates (`src/lib/c1-defaults.ts`): added `both` ("Both (Staff & Student)") to `leave_applies_to`.
  - Message templates (`src/lib/c1-defaults.ts`): `student_leave_status`, plus editable certificate templates `cert_template_bonafide`, `cert_template_tc`, `cert_template_conduct`, `cert_template_migration` (editable via `/core/templates`).
- **Decisions and assumptions:**
  - Batch coordinator approval checks `batch.coordinator_staff_id`: when assigned, only that staff user or an actor with Principal/Super approval may act on pending leaves; leaves exceeding `leave.student_principal_approval_threshold_days` transition `pending -> coordinator_approved -> approved`.
  - Reuses `MESSAGE_TEMPLATE` (`cert_template_<code >`) for editable certificate templates so office/admins edit certificate wording directly under `/core/templates` with `{{placeholder}}` preview.
  - Docbook HTML print view (`@page docbook-portrait { size: A4 portrait; margin: 12mm; }`) preserves `/curriculum/print` landscape `@page` rules untouched and pairs browser A4 print with an offline multi-page summary PDF endpoint (`/students/[id]/docbook/pdf`).
- **Known gaps / pending live DB verification:**
  - **Live DB applied (5 Dec 2026):** `database/21_c6_student_leave_docbook.sql` applied with `root`; `npm run db:seed` run; `npx tsx src/scripts/verify-c6.ts` → **C6 LIVE DB AUDIT PASSED**. Live `nursing_erp` now has 108 permissions (11 C6 codes added), 11 settings (+`leave.student_principal_approval_threshold_days=5`, `numbering.certificate_serial_pattern`), 9 templates (+`student_leave_status` and 4 `cert_template_*`), and `leave_applies_to` includes `both`. Cross-chunk regression: `verify-c1` … `verify-c6` all PASS.
  - **Regression fix:** `verify-c5.ts` asserted exactly 3 "ready" docbook sections; C6 registers the `leave_status` section (order 4, `isReady: true`), so the assertion was loosened to `>= 3` (C5's three sections remain covered).


---

## C7: Course offerings, timetable, substitutes, lesson plans & assignments (2026-12-05)

- **Tables created / changed:**
  - Altered in Part A (`database/22_c7a_offerings_timetable.sql`):
    - `course_offering` (SHARED TABLE): added `is_active`, `created_at`, `updated_at`, `created_by` (FK→`user_account`).
    - `offering_faculty`: added `role_id` (FK→`master_value` for `offering_faculty_role`), `is_active`, `created_at`, `updated_at`, `created_by`.
    - `timetable_slot`: added `slot_type_id` (FK→`master_value` for `slot_type`), `is_active`, `created_at`, `updated_at`, `created_by`, `idx_timetable_slot_active`, plus made `section_id` nullable (`database/24_c7_optional_section.sql`) so weekly schedules run batch-wise by default with optional section divisions.
    - `substitution`: added `leave_id` (FK→`staff_leave`), `original_staff_id` (FK→`staff`), `status`, `requested_on`, `decided_on`, `created_at`, `updated_at`, `created_by`, `uk_substitution_slot_date (slot_id, sub_date)`.
    - `calendar_event`: added `event_type_id` (FK→`master_value` for `calendar_event_type`), `is_holiday`, `description`, `is_active`, `created_at`, `updated_at`, `created_by`.
  - Altered in Part B (`database/23_c7b_lessons_assignments.sql`):
    - `lesson_plan`: added `staff_id` (FK→`staff`), `topic`, `remarks`, `is_active`, `created_at`, `updated_at`, `created_by`.
    - `study_material`: added `description`, `is_active`, `created_at`, `updated_at`, `created_by`.
    - `assignment`: modified `created_by` to nullable (allowing non-staff admins), added `assignment_type_id` (FK→`master_value` for `assignment_type`), `created_by_user_id` (FK→`user_account`), `is_active`, `created_at`, `updated_at`.
    - `assignment_submission`: added `submission_note`, `is_late` (`TINYINT(1)`), `graded_by` (FK→`user_account`), `graded_on`, `created_at`, `updated_at`.
  - Updated `src/db/schema.ts`, `src/db/relations.ts`, `database/migrate.sh`, and `database/run_all.sql`.
- **Routes and pages:**
  - Part A (`/academics`):
    - `/academics` (hub with active offerings, slots, uncovered classes today/tomorrow, and upcoming holidays KPIs)
    - `/academics/offerings` (bulk generate batch+semester offerings from due `curriculum_course` rows, single create, assign coordinator and multi-faculty with `offering_faculty_role` master, activate/deactivate)
    - `/academics/timetable` (weekly grid defaulting to Batch view with optional section divisions, plus Section, Faculty, and Room views; add slot with room/faculty/batch-or-section clash protection; copy timetable batch-to-batch or section-to-section)
    - `/academics/my-classes` (logged-in faculty's Today classes including substitute cover, minus leave/substitute-out, suppressed on active holidays)
    - `/academics/student-timetable` (`student.self.view` / `academics.timetable.view` daily batch/section schedule showing rooms, effective teachers, and active holiday banners)
    - `/academics/substitutions` (highlights Today & Tomorrow uncovered classes; C4 leave scan; ranks free non-on-leave faculty prioritizing same-course teachers; assigns cover + queues `substitute_assigned` email; Accept / Decline workflow where Decline resets to `open`)
    - `/academics/calendar` (academic calendar events and holidays; `is_holiday = 1` events suppress classes)
  - Part B (`/assignments`):
    - `/assignments` (hub with lessons delivered, study materials, active assignments, and pending grading counts)
    - `/assignments/lessons` (plan lessons against `syllabus_unit`, mark delivered / status updates, and HOD offering completion progress table)
    - `/assignments/materials` (upload PDF/image study materials per offering; soft activate/deactivate)
    - `/assignments/tasks` (create assignments from `assignment_type` master with optional attachment and automatic student + primary guardian outbox notifications; view student roster submissions, auto-flagged late badges, grade or request resubmit with feedback & outbox notifications)
    - `/assignments/my` (`student.self.view` / `assignments.submission.add` student view showing offering study materials, assignments, file upload submission with auto late detection, marks, and faculty feedback)
- **Permission codes:**
  - `ACADEMICS_PERMISSIONS` (`src/lib/permissions.ts`): `academics.offering.{view,add,edit,deactivate}`, `academics.timetable.{view,edit}`, `academics.calendar.{view,edit}`, `academics.substitution.{view,assign,respond}`.
  - `ASSIGNMENTS_PERMISSIONS` (`src/lib/permissions.ts`): `assignments.lesson.{view,edit}`, `assignments.material.{view,add,deactivate}`, `assignments.assignment.{view,add,edit,deactivate}`, `assignments.submission.{view,add,grade}`.
- **Exported functions other chunks may call:**
  - `src/lib/academics.ts`: `getSlotsForDate({ batchId?, sectionId?, staffId?, ayId? }, dateIso)` (returns effective classes for a day incorporating whole-batch `section_id = null` + section slots, active holidays, and accepted/assigned substitutes — ready for C8 Attendance), `getSectionEnrollments(sectionId)`, `getBatchEnrollments(batchId, ayId?)`, `getOfferingEnrollments(offeringId, sectionId?)`, `checkTimetableSlotClashes(...)`, `getHolidaysCoveringDate(dateIso, ayId?)`, `getSubstituteCandidatesForSlot(...)`, `syncOpenSubstitutionsForStaffLeave(...)`, `syncAllOpenSubstitutionsInWindow(...)`, `listSubstitutionsWithCandidates(...)`, `getCurriculumCoursesDueForBatch(...)`, `listActiveOfferingsWithFaculty(ayId?, batchId?)`.
  - `src/lib/timetable-rules.ts`: `WEEKDAYS`, `weekdayLabel`, `getIsoDayOfWeek`, `addDaysIso`, `listIsoDatesBetween`, `timeToMinutes`, `normalizeMysqlTime`, `formatTimeShort`, `timesOverlap`, `validityRangesOverlap`, `isDateWithinValidity`, `detectSlotClashes`, `rankSubstituteCandidates`.
  - `src/lib/assignments.ts`: `getAssignmentMarks(enrollmentId, offeringId)` (returns `{ enrollmentId, offeringId, obtainedMarks, totalMaxMarks, gradedMaxMarks, percentage, assignmentCount, submittedCount, gradedCount, items }` — ready for C14 marks calculation), `getOfferingEnrollmentsWithContacts(offeringId)`, `getLessonPlansAndProgress(filters?)`, `listStudyMaterials(filters?)`, `listAssignmentsWithSubmissions(filters?)`, `getStudentAssignmentsPortalData(userId)`.
  - `src/lib/assignment-rules.ts`: `LESSON_PLAN_STATUSES`, `SUBMISSION_STATUSES`, `extractIsoDatePart`, `isSubmissionLate`, `computeLessonProgressSummary`, `computeAssignmentMarksSummary`.
  - Cross-chunk hooks wired: `src/app/(app)/staff/actions.ts` (`decideStaffLeave` triggers `syncOpenSubstitutionsForStaffLeave` after commit when approved; `cancelStaffLeave` cancels open/assigned/declined cover rows).
- **Settings keys and master type codes:**
  - Master types (`src/lib/c1-defaults.ts`): `offering_faculty_role`, `slot_type`, `calendar_event_type`, `assignment_type`.
  - Message templates (`src/lib/c1-defaults.ts`): `substitute_assigned`, `assignment_posted`, `assignment_graded`.
- **Decisions and assumptions:**
  - ISO weekday `1 = Monday ... 7 = Sunday` computed purely in UTC via `getIsoDayOfWeek`; India wall-clock dates (`todayKolkataIso()`) used for class-today and late-submission comparisons.
  - `assignment.created_by` relaxed to `NULL` alongside `created_by_user_id` so non-staff Super Admins/Office accounts can post assignments seamlessly.
  - No hard deletes on C7 tables; offerings, faculty assignments, slots, calendar events, lesson plans, materials, and assignments use `is_active` (`0/1`) or `status` transitions with `AUDIT_LOG` tracking.
- **Known gaps / pending live DB verification:**
  - **Pending user-run MySQL DDL (`24_c7_optional_section.sql`):** `database/22_c7a_offerings_timetable.sql` and `database/23_c7b_lessons_assignments.sql` were already applied (`verify-c7a.ts` & `verify-c7.ts` passed prior to making `section_id` nullable). Apply `database/24_c7_optional_section.sql` via `root` / `erp_migrator` so `timetable_slot.section_id` allows `NULL`, then re-run `npx tsx src/scripts/verify-c7a.ts` and `npx tsx src/scripts/verify-c7.ts`.
  - Pure unit tests (`timetable-rules.test.ts` & `assignment-rules.test.ts`), `tsc` (`npx tsc --noEmit`), `eslint`, `npm test` (39/39), and production `next build` all pass.
  - **Minor known edge case (non-blocking):** `syncOpenSubstitutionsForStaffLeave` uses `onDuplicateKeyUpdate` that only backfills `leave_id`/`original_staff_id` (COALESCE) and does not reset `status` back to `open`. If a leave is cancelled (`cancelStaffLeave` marks cover rows `cancelled`) and a later leave re-triggers the sync on the same `(slot_id, sub_date)`, those rows stay `cancelled` and would not resurface as uncovered. Recommend resetting `status = 'open'` in the duplicate-update path in a later chunk.


---

## C8: Class attendance (2026-12-06)

- **Tables created / changed:**
  - Extended additively in `database/25_c8_attendance.sql` (registered in `database/migrate.sh` and `database/run_all.sql`; mirrored in `src/db/schema.ts` and `src/db/relations.ts`):
    - `attendance_session`: made `slot_id` nullable (`INT UNSIGNED NULL`, preserving `uk_attendance_session (slot_id, session_date)` so ad-hoc sessions can coexist without slots); added `offering_id` (`NOT NULL` FK→`course_offering`, backfilled from `timetable_slot`), `section_id` (`NULL`able FK→`section` for optional sections / whole-batch attendance), `start_time`, `end_time`, `duration_hours` (`DECIMAL(4,2) DEFAULT 1.00`), `session_type_id` (FK→`master_value` for `attendance_session_type`), `attendance_mode` (`ENUM('manual','sheet','biometric') DEFAULT 'manual'`), `locked_at`, `locked_by` (FK→`user_account`), `unlock_reason`, `remarks`, `is_active`, `created_at`, `updated_at`, `created_by` (FK→`user_account`).
    - `attendance_record`: kept `status` code column and added `status_id` (FK→`master_value` for `attendance_status`), `updated_by` (FK→`user_account`), `created_at`, `updated_at`.
    - `attendance_summary`: preserved existing `classes_held`, `classes_attended`, `percentage`, `is_eligible_for_exam`, and added `hours_held` (`DECIMAL(6,2)`), `hours_attended` (`DECIMAL(6,2)`), `updated_at`.
- **Routes and pages:**
  - `/attendance` (`src/app/(app)/attendance/page.tsx`): role-aware hub showing quick navigation cards, pending class badge, student shortage alert (when logged in as student), and **"Recompute All Attendance"** admin button.
  - `/attendance/take` (`src/app/(app)/attendance/take/page.tsx`, `src/components/attendance/take-attendance-client.tsx`, `src/components/attendance/ad-hoc-session-launcher.tsx`): faculty view of Today's/date-selected timetable classes (`getSlotsForDate`) + ad-hoc session creation launcher; opens enrollment roster (`getOfferingEnrollments`) pre-set to `present` with C6 approved leaves automatically pre-marked `leave` or `on_duty` (`getApprovedStudentLeave`); supports custom statuses, live headcounts, lock detection (`attendance.lock_after_hours`), permission+reason lock editing (`attendance.session.edit_locked`), and audit logging.
  - `/attendance/sessions` (`src/app/(app)/attendance/sessions/page.tsx`, `src/components/attendance/sessions-actions-client.tsx`): faculty & coordinator view of scheduled classes not yet taken today, taken classes today, and recent registers (showing mode, counts, lock state, lock/unlock toggle, and soft-archive controls).
  - `/attendance/shortage` (`src/app/(app)/attendance/shortage/page.tsx`, `src/components/attendance/shortage-list-client.tsx`): coordinator shortage list with Academic Year, Batch, Optional Section, Subject Offering, and custom Threshold % filters; multi-select students to queue & immediately deliver `attendance_shortage_warning` outbox emails (student + primary guardian).
  - `/attendance/summary` (`src/app/(app)/attendance/summary/page.tsx`): Principal summary by batch showing enrolled count, sessions/hours held, overall/theory/practical averages, exam-eligible vs short counts, and `"Recompute All Attendance"`.
  - `/attendance/my` (`src/app/(app)/attendance/my/page.tsx`) + Student card on `/` (`src/app/(app)/page.tsx`): student self-service breakdown showing overall %, theory %, practical %, subject-wise table, recent class logs, and low-attendance warning banner when ineligible.
  - Updated `src/components/app-sidebar.tsx` with `/attendance/*` sub-navigation (`My Attendance`, `Take Attendance`, `Sessions & Pending`, `Shortage & Warnings`, `Batch Summary`).
- **Permission codes (`src/lib/permissions.ts`):**
  - `ATTENDANCE_PERMISSIONS`: `attendance.session.view`, `attendance.session.take`, `attendance.session.edit_locked`, `attendance.report.view`, `attendance.summary.recompute`, `attendance.warning.send`.
- **Exported functions other chunks may call (`src/lib/attendance.ts` & `src/lib/attendance-rules.ts`):**
  - `getAttendanceSummary(enrollmentId)` — overall + theory/practical splits + per-offering breakdown + `isEligible` + `reasons` (for C9, C12, C14).
  - `getAttendanceByOffering(enrollmentId)` — subject-wise held/attended classes & hours, theory/practical %, and eligibility.
  - `isEligible(enrollmentId)` — returns `{ eligible, reasons, theoryPercentage, practicalPercentage, overallPercentage }` (for C14).
  - `createAttendanceSession(input, tx?)` and `saveAttendanceRecords(params, tx?)` — supports `attendanceMode: "manual" | "sheet" | "biometric"` for C17 & C18 ingestion, lock validation, audit logging, and immediate `attendance_summary` recomputation.
  - `recomputeAttendanceSummaryForOffering(offeringId, enrollmentIds?, tx?)` and `recomputeAllAttendanceSummaries(actorUserId?)`.
  - Pure unit-tested helpers in `src/lib/attendance-rules.ts`: `computeDurationHours`, `resolveSessionCategory`, `doesStatusCountAsPresent`, `matchLeaveStatusFromLeaveType`, `isSessionEffectivelyLocked`, `computeAttendanceStats`, `evaluateOfferingEligibility`, `evaluateEnrollmentEligibility`.
- **Settings keys, masters, and templates (`src/lib/c1-defaults.ts`):**
  - Masters: `attendance_session_type` (`theory`, `practical`, `clinical` with `{ category }`), `attendance_status` (`present`, `absent`, `leave`, `on_duty`, `late` with `{ counts_as_present }`).
  - Settings: uses existing `attendance.min_percentage_theory` (`75`), `attendance.min_percentage_practical` (`80`), `attendance.lock_after_hours` (`24`), and adds `attendance.count_leave_as_present` (`false`).
  - Message template: `attendance_shortage_warning` (used by `sendShortageWarningsAction` in `src/app/(app)/attendance/actions.ts` with fallback copy + immediate `dispatchOutboxIds`).
- **Decisions and assumptions:**
  - `attendance_session.section_id` stays nullable (`NULL` = whole batch) so batches without split sections work cleanly alongside C7 `getOfferingEnrollments`.
  - Retained existing DB column name `attendance_summary.is_eligible_for_exam` for compatibility with `/` root dashboard while exposing `isEligible` in service DTOs.
  - Percentages weight attended hours over held hours (`hours_attended / hours_held`) while tracking both classes and hours in `attendance_summary`; per-enrollment session counts scope to active sessions containing a record for that enrollment to keep multi-section offerings isolated.
- **Verification & live DB migration:**
  - `npx tsc --noEmit`: 0 errors.
  - `npm run lint`: 0 errors (1 pre-existing warning in `application-wizard.tsx`).
  - `npm test`: `47/47` tests passing across `20` suites (`src/lib/__tests__/attendance-rules.test.ts` adds 8 unit tests across 4 suites covering duration, status `counts_as_present`, `count_leave_as_present` toggle, theory/practical percentage math, `lock_after_hours`, and `isEligible` reasons).
  - `npm run build`: clean exit `0` across all routes (standard `next build`, no `--webpack` fallback needed this run).
  - **Live DB applied (6 Dec 2026):** `database/24_c7_optional_section.sql` and `database/25_c8_attendance.sql` applied with `root`; `npm run db:seed` run (137 permissions, 25 master types, 12 settings, 13 templates); `npx tsx src/scripts/verify-c8.ts` → **C8 LIVE DB AUDIT PASSED**. `attendance_session` now carries all 21 columns, `timetable_slot.section_id` is nullable, and the `attendance_session_type` (`theory/practical/clinical`) + `attendance_status` (`present/absent/leave/on_duty/late`) masters, 6 `attendance.%` permissions, and 4 `attendance.*` settings are seeded. Cross-chunk regression: `verify-c7a` and `verify-c7` re-run → **PASS**.


---

## C9: Hours tracking (2026-12-06)

- **Tables created / changed:**
  - Created (`database/26_c9_hours_tracking.sql`; registered in `database/migrate.sh` and `database/run_all.sql`; mirrored in `src/db/schema.ts` and `src/db/relations.ts`):
    - `student_hours(id, enrollment_id FK->enrollment, cc_id FK->curriculum_course, component_id FK->master_value [hour_component], obtained_hours DECIMAL(7,2) DEFAULT 0.00, source ENUM('attendance','manual') DEFAULT 'attendance', reason_for_manual VARCHAR(500) NULL, updated_by FK->user_account NULL, created_at, updated_at)` with `UNIQUE KEY uk_student_hours_enr_cc_comp (enrollment_id, cc_id, component_id)`.
  - Reads C3 `curriculum_hours` (recommended), C1/C3 `master_value` (`hour_component`), and C8 `attendance_session` / `attendance_record` (attended duration_hours).
- **Routes and pages:**
  - `/hours` (`src/app/(app)/hours/page.tsx`): hub with tracked record count, manual override count, Student quick card, and `"Recompute All Hours"` control (`RecomputeHoursButton`).
  - `/hours/my` (`src/app/(app)/hours/my/page.tsx`): student self-service hours report showing year-by-year subjects, recommended vs obtained vs shortfall across every `hour_component`, year totals, grand total across all years, Final Year `"Clinical Area and Internship"` C16 placeholder block, and Docbook print shortcut.
  - `/hours/reports` (`src/app/(app)/hours/reports/page.tsx`, `src/components/hours/hours-report-view.tsx`): staff/coordinator/admin student hours report viewer with student selector, shortfall highlighting, `[Manual]` audit flags + reasons, inline adjustment link, Docbook print, and PDF summary download.
  - `/hours/manual` (`src/app/(app)/hours/manual/page.tsx`, `src/components/hours/manual-hours-client.tsx`): single-student adjustment form + per-subject section/whole-batch bulk entry grid requiring mandatory reason (`>= 3` chars), marking `source = 'manual'`, and writing diffs to `AUDIT_LOG`.
  - `/hours/shortfalls` (`src/app/(app)/hours/shortfalls/page.tsx`, `src/components/hours/coordinator-shortfalls-client.tsx`): sortable coordinator class report listing students behind recommended hours filtered by academic year, batch, optional section, subject (`cc_id`), and `hour_component`.
  - Updated Docbook (`src/lib/docbook-registry.ts`, `src/components/docbook/sections.tsx`, `src/app/(app)/students/[id]/docbook/pdf/route.ts`): marked `subject_hours` (`order: 5`) `isReady: true` and registered `Part 5 — Hours per Subject per Year` with year groups, subject component breakdown, per-year totals, grand total across all years, and the Final Year `"Clinical Area and Internship (C16)"` placeholder section (both HTML portrait print and PDF download).
  - Updated root dashboard (`src/app/(app)/page.tsx`) with **"My curriculum & instruction hours"** card when logged in as a student, and added `/hours/*` nav items to `src/components/app-sidebar.tsx`.
- **Permission codes (`src/lib/permissions.ts`):**
  - `HOURS_PERMISSIONS`: `hours.record.view`, `hours.record.edit`, `hours.summary.recompute`.
- **Exported functions other chunks may call:**
  - `src/lib/hours.ts`:
    - `getHoursReport(target: number | { studentId?: number; enrollmentId?: number }, options?)` → returns `StudentHoursReportDTO | null` (years as groups, subject component `recommendedHours`/`obtainedHours`/`shortfallHours`/`source`/`reasonForManual`, year totals, grand totals, and final-year `clinicalAndInternship`).
    - `getHoursTotals(studentId)` → returns `{ studentId, studentName, admissionNo, programmeName, byYear, byComponent, totalRecommendedHours, totalObtainedHours, totalShortfallHours, completionPercentage } | null`.
    - `syncStudentHoursForOfferingAttendance({ offeringId, enrollmentIds, actorUserId? }, tx)` — hooked automatically inside C8 `saveAttendanceRecords` (`src/lib/attendance.ts`) and `deactivateAttendanceSessionAction` (`src/app/(app)/attendance/actions.ts`).
    - `recomputeStudentHoursFromSessions({ enrollmentIds?, ccId?, offeringId?, preserveManual?, actorUserId? }, tx?)` and `recomputeAllStudentHours({ preserveManual?, actorUserId? })`.
    - `saveManualStudentHours(...)`, `bulkSaveSectionHours(...)`, `getCoordinatorHoursShortfalls(...)`, `getBulkEntryGridData(...)`, `getStudentHoursDashboardData(userId)`.
    - `registerClinicalDocbookHoursProvider(provider)` — extension hook for C16 Clinical Training to populate detailed ward/clinical posting hours into the final-year Clinical Area & Internship group.
  - `src/lib/hours-rules.ts` (pure helpers): `resolveHourComponentForSession`, `aggregateRawAttendanceHours`, `buildHoursReportModel`, `sortHoursShortfallItems`.
- **Settings keys and master type codes:**
  - Reads C1/C3 master `hour_component` (`theory`, `practical`, `clinical`, `internship`, plus custom admin values) and maps C8 `attendance_session_type` codes/metadata (`theory`, `practical`, `clinical`, or custom `extra.hour_component_code`).
  - Honors C8 `attendance.count_leave_as_present` and `attendance_status` `extra.counts_as_present` identically when accumulating hours from C8 sessions.
- **Decisions and assumptions:**
  - **Idempotent accumulation from raw C8 sessions:** Automatic C8 hours sync (`source = 'attendance'`) computes obtained hours strictly from active `attendance_session` + `attendance_record` rows deduplicated by `(enrollment_id, cc_id, component_id, session_id)` inside the same transaction, ensuring session saves, edits, duration adjustments, and session archives never double-count.
  - **Preserving manual entries:** Because `student_hours` stores one authoritative row per `(enrollment_id, cc_id, component_id)`, rows explicitly marked `source = 'manual'` (with mandatory `reason_for_manual` and `AUDIT_LOG` diff) are preserved during automatic attendance saves and default recomputes unless an admin explicitly opts to reset manual overrides in `"Recompute All Hours"`.
  - Regression test tweak: updated `src/lib/__tests__/student-leave-ledger.test.ts` to verify ready docbook sections include Parts 1–4 rather than hardcoding equality excluding `subject_hours` (order 5).
- **Verification & live DB migration:**
  - `npx tsc --noEmit`: 0 errors.
  - `npm run lint`: 0 errors (1 pre-existing warning in `application-wizard.tsx`).
  - `npm test`: `51/51` tests passing across `23` suites (`src/lib/__tests__/hours-rules.test.ts` covers session-to-component mapping, idempotent deduplication, leave setting toggle, year/grand totals, final-year clinical placeholder, and coordinator shortfall sorting).
  - `npx next build --webpack`: clean exit `0` across `63` routes (run outside sandbox due to parent-directory browserslist `stat` restriction).
  - **Live DB applied (6 Dec 2026):** `database/26_c9_hours_tracking.sql` applied with `root`; `npm run db:seed` run (140 permissions, 25 master types, 12 settings, 13 templates); `npx tsx src/scripts/verify-c9.ts` → **C9 LIVE DB AUDIT PASSED** (end-to-end: C8 attendance auto-syncs obtained hours idempotently, manual entry with reason is flagged `source='manual'` and audited, reports/totals/shortfalls resolve, and the final-year clinical placeholder exists). Cross-chunk regression: `verify-c1` … `verify-c8` re-run → all PASS.
  - **Regression fix (`src/scripts/verify-c8.ts`):** after C9 added `student_hours` with an FK to `enrollment`, the C8 verify cleanup deleted `enrollment` before `student_hours`, causing a foreign-key failure. Added `studentHours` import and a `delete(studentHours)` step ahead of `delete(enrollment)` in the cleanup; `verify-c8` now passes again.



---

## C10: Fee setup (2026-12-06)

- **Tables created / changed:**
  - Created & altered (`database/27_c10_fee_setup.sql`; registered in `database/migrate.sh` and `database/run_all.sql`; mirrored in `src/db/schema.ts` and `src/db/relations.ts`):
    - `payment_plan(plan_id, name, months_per_installment, installments_per_year, is_active, created_by, created_at, updated_at)` — seeded idempotently via `src/db/seed.ts` with Monthly (`1` mo / `12`), Quarterly (`3` mo / `4`), Half-yearly (`6` mo / `2`), and Yearly (`12` mo / `1`); all editable and unlimited custom plans addable.
    - `fee_head` updated with `applies_to ENUM('all','hostellers','day_scholars') DEFAULT 'all'`, `is_refundable`, `is_active` (seeded idempotently with Tuition, Examination, Laboratory, Library, Hostel [`hostellers`], Uniform, Caution Deposit [`is_refundable`]).
    - `fee_structure` updated with `category_id FK->master_value [category] NULL`, `name VARCHAR(150)`, `created_by`.
    - `fee_structure_item` updated with `is_one_time TINYINT(1) DEFAULT 0`, `is_active TINYINT(1) DEFAULT 1`, `created_by`.
    - `late_fee_rule` updated with nullable `head_id` (`NULL` = global rule across all heads), `created_by`.
    - `scholarship` updated with `amount_or_percent DECIMAL(10,2)`, `is_percent TINYINT(1) DEFAULT 0`, `criteria TEXT NULL`, `created_by`.
  - Reads C1/C2 `programme`, `academic_year`, `master_value` (`category`), and `system_setting`.
- **Routes and pages:**
  - `/fees` (`src/app/(app)/fees/page.tsx`): Fee Setup hub with KPI cards, active fee structures summary table (showing Day Scholar vs Hosteller totals), and quick navigation cards.
  - `/fees/structures` (`src/app/(app)/fees/structures/page.tsx`, `src/components/fees/fee-structures-client.tsx`): Create fee structures per programme, academic year, year number, and optional category; inline add/edit/archive line items (`is_one_time` + hosteller/day-scholar badges); one-click duplicate to another academic year; and interactive **Live Fee & Installment Calculator** powered by `calculateFeePlan`.
  - `/fees/heads` (`src/app/(app)/fees/heads/page.tsx`, `src/components/fees/fee-heads-client.tsx`): CRUD + activate/deactivate for unlimited fee heads with `applies_to` (`all` / `hostellers` / `day_scholars`) and `is_refundable`.
  - `/fees/plans` (`src/app/(app)/fees/plans/page.tsx`, `src/components/fees/payment-plans-client.tsx`): CRUD + activate/deactivate for Monthly, Quarterly, Half-yearly, Yearly, and custom payment plans.
  - `/fees/rules` (`src/app/(app)/fees/rules/page.tsx`, `src/components/fees/late-rules-client.tsx`): Fee due settings (`fees.first_due_rule` and `fees.due_day_of_month`) plus global or head-specific late fee fine rules.
  - `/fees/scholarships` (`src/app/(app)/fees/scholarships/page.tsx`, `src/components/fees/scholarships-client.tsx`): Scholarship scheme CRUD (fixed ₹ or `%`), ready for C11 student awards.
  - Updated `src/components/app-sidebar.tsx` with `/fees` & its 5 sub-routes.
- **Permission codes (`src/lib/permissions.ts`):**
  - `FEES_PERMISSIONS`: `fees.head.view`, `fees.head.edit`, `fees.structure.view`, `fees.structure.add`, `fees.structure.edit`, `fees.structure.deactivate`, `fees.plan.view`, `fees.plan.edit`, `fees.late_rule.view`, `fees.late_rule.edit`, `fees.scholarship.view`, `fees.scholarship.edit` (granted to Super Admin, Principal, Vice-Principal, Accountant; `*.view` granted to Office Staff).
- **Exported functions other chunks may call:**
  - `src/lib/fees.ts`:
    - `calculateFeePlan({ structureId, isHosteller, planId, startDate? })` → returns `{ lines, total, totalPaise, recurringTotal, recurringTotalPaise, oneTimeTotal, oneTimeTotalPaise, installments, ... }` (exact shared implementation for both the UI calculator and C11 billing).
    - `duplicateFeeStructureToYear({ sourceStructureId, targetAyId, actorUserId })`
    - `getFeeDueSettings()`, `listFeeHeads()`, `listPaymentPlans()`, `listLateFeeRules()`, `listScholarships()`, `listFeeStructures()`, `listFeeSetupFilterOptions()`.
  - `src/lib/fee-calc.ts` (pure integer-paise helpers): `computeFeePlanBreakdown`, `computeInstallmentDueDates`, `doesFeeHeadApply`, `normalizeFirstDueRule`, `toPaise`, `paiseToRupees`, `formatInrAmount`, `addDaysIsoUtc`.
- **Settings keys (`src/lib/c1-defaults.ts`):**
  - `fees.first_due_rule`: `{ mode: "admission_plus_days" | "academic_year_start", offsetDays }` (default `admission_plus_days` + `15` days).
  - `fees.due_day_of_month`: `10` (clamped automatically for short months such as Feb).
- **Decisions and assumptions:**
  - **Integer-paise arithmetic with remainder on Installment #1:** `computeFeePlanBreakdown` computes every amount in integer paise (`toPaise`), puts `is_one_time` items cleanly in Installment #1, splits recurring heads as `Math.floor(amountPaise / N)` across `N` installments, and adds the exact integer remainder paise onto Installment #1 so `sum(installments.amountPaise) === totalPaise` with 0 paise lost.
  - **Backward-compatible column sync:** `fee_structure.category` (legacy text code) stays synced with `fee_structure.category_id` (`null` for All Categories), and `scholarship.amount` stays synced with `amount_or_percent` when `!is_percent`.
- **Verification & pending live DB migration:**
  - `npx tsc --noEmit`: 0 errors.
  - `npm run lint`: 0 errors (0 warnings in C10 files; 1 pre-existing warning in `src/components/students/application-wizard.tsx`).
  - `npm test`: `60/60` tests passing across `26` suites (`src/lib/__tests__/fee-calc.test.ts` adds 9 unit tests across 3 suites covering applicability, paise rounding remainder spread, one-time Installment #1 charges, custom payment plans, and chronological due-date scheduling).
  - `npx next build --webpack`: clean exit `0` across all routes including `/fees`, `/fees/heads`, `/fees/plans`, `/fees/rules`, `/fees/scholarships`, and `/fees/structures`.
  - **Live DB applied (7 Dec 2026):** `database/27_c10_fee_setup.sql` applied with `root`; `npm run db:seed` run (152 permissions, 14 settings); `npx tsx src/scripts/verify-c10.ts` → **C10 LIVE DB AUDIT PASSED**. Live `nursing_erp` now has `payment_plan` (seeded Monthly/Quarterly/Half-yearly/Yearly), `fee_head.applies_to`, `fee_structure.category_id`/`name`, `fee_structure_item.is_one_time`, `late_fee_rule.head_id` nullable, `scholarship.amount_or_percent`/`is_percent`, and full audit columns across all six tables.



---

## C11: Billing and payments (2026-12-07)

- **Tables created / changed:**
  - Created & altered (`database/28_c11_billing_payments.sql`; registered in `database/migrate.sh` and `database/run_all.sql`; mirrored in `src/db/schema.ts` and `src/db/relations.ts`):
    - `billing_sequence(seq_key PK, ay_id FK->academic_year NULL, last_seq INT UNSIGNED, updated_at)` — transactional `FOR UPDATE` counter guaranteeing gap-free, non-reused receipt and invoice numbers per academic year.
    - `student_fee_plan(id, enrollment_id FK UK, structure_id FK, payment_plan_id FK, chosen_on DATE, created_at, updated_at, created_by FK)`.
    - `fee_installment(installment_id, enrollment_id FK, invoice_id FK, installment_no, due_date DATE, amount, paid_amount, waived_fine, status ENUM('due','partial','paid','overdue','waived'), created_at, updated_at, UK(invoice_id, installment_no))`.
    - `payment_gateway_order(order_id, gateway_order_ref UK, enrollment_id FK, invoice_id FK, gateway_name, amount, currency, idempotency_key UK, status ENUM('created','authorized','paid','failed','expired'), metadata JSON, payment_id FK NULL, created_by FK, created_at, updated_at)`.
    - `invoice` extended with `structure_id FK NULL`, `ay_id FK NULL`, `remarks`, `created_at`, `updated_at`, `created_by`.
    - `invoice_line` extended with nullable `head_id` (supporting ad-hoc extra charges), `source ENUM('structure','scholarship','concession','late_fine','extra_charge','adjustment')`, `reference_id`, `is_active`, `created_at`.
    - `payment` extended with `installment_id FK`, `mode_id FK->master_value [payment_mode]`, `idempotency_key UK`, `received_by_user_id FK`, `is_reversal TINYINT(1)`, `reversed_payment_id FK->payment`, `notes`, `created_at` (append-only; paid entries never edited).
    - `receipt` extended with `ay_id FK`, `print_template_id FK->message_template NULL`, `reprint_count`, `last_reprinted_at`, `created_at`, `created_by`.
    - `refund` extended with `requested_by`, `approved_by`, `approved_by_staff_id`, `mode_id`, `transaction_ref`, `decision_note`, `reversal_payment_id FK->payment`, `created_at`, `updated_at`.
    - `student_scholarship` extended with `applied_to_invoice`, `remarks`, `sanctioned_by`, `sanctioned_on`, `created_at`, `updated_at`.
    - `concession` extended with `head_id FK NULL`, `approved_by_user_id FK NULL`, `is_active`, `created_at`, `created_by`.
  - Reads C5 `enrollment.is_hosteller` & student/batch/programme records, C10 `calculateFeePlan` & `late_fee_rule` & `scholarship`, and C1 `payment_mode` master + `numbering.receipt_no_pattern`.
- **Routes and pages:**
  - `/fees` (`src/app/(app)/fees/page.tsx`): updated Fees hub with Today's Collection & Overdue KPIs, Cash Counter / Student Fee Accounts / Refunds / Reports cards, and Student Fee Standing card when logged in as a student.
  - `/fees/counter` (`src/app/(app)/fees/counter/page.tsx`, `src/components/fees/cash-counter-client.tsx`): Accountant Cash Counter with roll/admission/name search, unpaid installment table, overdue late-fine preview & audited waiver (`fees.fine.waive`), partial/full payment allocation, and immediate redirect to print receipt.
  - `/fees/students` (`src/app/(app)/fees/students/page.tsx`) and `/fees/students/[enrollmentId]` (`src/app/(app)/fees/students/[enrollmentId]/page.tsx`, `src/components/fees/student-fee-account-client.tsx`): Student fee directory & full ledger view for assigning/regenerating plans, awarding scholarships, applying concessions, adding extra invoice charges, and requesting refunds.
  - `/fees/my` (`src/app/(app)/fees/my/page.tsx`): Student self-service view of invoice, installments, payments, receipt print/PDF download, and online payment initiation.
  - `/fees/receipts/[id]` (`src/app/(app)/fees/receipts/[id]/page.tsx`, `src/components/fees/receipt-print-view.tsx`) and `/fees/receipts/[id]/pdf` (`src/app/(app)/fees/receipts/[id]/pdf/route.ts`): Official school letterhead receipt with figure & Indian words conversion, **A5 portrait & 80 mm thermal print stylesheets**, sequential tracking, and automatic `"DUPLICATE (Reprint #N)"` counter + ASCII PDF download.
  - `/fees/pay/callback` (`src/app/(app)/fees/pay/callback/page.tsx`, `src/components/fees/gateway-callback-client.tsx`) & `POST /api/fees/gateway/webhook` (`src/app/api/fees/gateway/webhook/route.ts`): Online gateway checkout simulation, HMAC signature verification, and idempotent payment/receipt finalization.
  - `/fees/refunds` (`src/app/(app)/fees/refunds/page.tsx`, `src/components/fees/refunds-client.tsx`): Refund approval workflow posting immutable negative reversal entries in `payment`.
  - `/fees/reports` (`src/app/(app)/fees/reports/page.tsx`, `src/components/fees/fee-reports-client.tsx`): Collection by mode, overdue student list, programme & year breakdown, and date/AY/programme filters.
  - Updated root dashboard (`src/app/(app)/page.tsx`) with **"My fees & dues"** student card & `/fees/reports` links; updated `src/components/app-sidebar.tsx` with C11 sub-routes.
- **Permission codes (`src/lib/permissions.ts`):**
  - Added to `FEES_PERMISSIONS`: `fees.billing.view`, `fees.billing.assign`, `fees.payment.collect`, `fees.fine.waive`, `fees.refund.request`, `fees.refund.approve`, `fees.report.view` (granted to Super Admin, Principal, Vice-Principal, Accountant; `fees.billing.view` and `fees.report.view` also granted to Office Staff; students access own receipts & `/fees/my` via `student.self.view`).
- **Exported functions other chunks may call:**
  - `src/lib/billing.ts`:
    - `getDues(enrollmentId)` → returns `{ enrollmentId, hasFeePlan, invoiceId, invoiceNo, totalAmount, discountAmount, fineAmount, netTotal, totalPaid, totalDue, overdue, nextDue, status, currency }`.
    - `createInvoiceLine({ enrollmentId, headId?, description, amount, source?, referenceId?, dueDate?, actorUserId? }, tx?)` → appends an active charge onto the enrollment's invoice & updates open installment schedule cleanly (used by hostel extras, exam/re-evaluation fees, and library fines).
    - `hasClearedDues(enrollmentId)` → returns `boolean` (`totalDue <= 0`).
    - `assignOrUpdateStudentFeePlan(...)`, `tryAutoAssignDefaultFeePlanForEnrollment(...)`, `syncEnrollmentFeePlanAfterHostellerChange(...)` (hooked into C5 admission in `src/app/(app)/admissions/actions.ts` and promotion / hosteller status toggle in `src/app/(app)/students/actions.ts`).
    - `awardStudentScholarship(...)`, `revokeStudentScholarship(...)`, `addStudentConcession(...)`, `deactivateStudentConcession(...)`.
    - `recordFeePayment(...)`, `recordReceiptReprint(...)`, `getReceiptPrintData(...)`.
    - `createOnlinePaymentOrder(...)`, `finalizeOnlineGatewayOrder(...)`.
    - `requestFeeRefund(...)`, `decideAndProcessFeeRefund(...)`.
    - `searchStudentEnrollmentsForBilling(...)`, `getStudentFeeAccount(...)`, `getActiveStudentEnrollmentForUser(...)`, `listAllRefundsForManagement(...)`, `getAccountantReportsData(...)`.
  - `src/lib/billing-math.ts` (pure helpers): `amountToIndianWords`, `formatReceiptNumber`, `formatInvoiceNumber`, `allocateDiscountAcrossInstallments`, `allocatePaymentOldestFirst`, `calculateApplicableLateFine`, `reconcileInstallmentSchedule`, `deallocateRefundFromInstallments`, `deriveInstallmentStatus`.
  - `src/lib/payment-gateway.ts`: `PaymentGateway` interface (`createOrder`, `verifyCallback`, `parseWebhook`), `StubPaymentGateway`, `getPaymentGateway()`.
- **Settings keys & templates (`src/lib/c1-defaults.ts`):**
  - `fees.allow_late_fine_waiver` (`boolean`, default `true`), `numbering.receipt_no_pattern` (`"RCP-{AY}-{SEQ5}"`), `payment_mode` master values (`cash`, `upi`, `neft`, `cheque`, `dd`, `card`), and template `fee_receipt_issued`.
- **Decisions and assumptions:**
  - **Atomic sequential receipt numbering per AY:** `allocateSequentialBillingNumber` locks `billing_sequence` via `SELECT ... FOR UPDATE` inside the payment transaction so rolled-back payments roll back the sequence too — no gaps and no reuse.
  - **Safe plan regeneration & discount preservation:** Changing `enrollment.is_hosteller` or switching payment plans reconciles `reconcileInstallmentSchedule` against already-paid installments so settled receipts stay intact while net remaining balance flows strictly across unpaid installments.
  - **Gateway adapter TODO:** `StubPaymentGateway` implements full signed callback & webhook simulation; plug in Razorpay / Cashfree / BillDesk adapter inside `getPaymentGateway()` when merchant credentials are ready.
- **Verification & pending live DB migration:**
  - `npx tsc --noEmit`: 0 errors.
  - `npm run lint`: 0 errors (0 warnings in C11 files; 1 pre-existing warning in `src/components/students/application-wizard.tsx`).
  - `npm test`: `68/68` tests passing across `30` suites (`src/lib/__tests__/billing-math.test.ts` covers Indian rupees-in-words, discount/plan-regen money math, oldest-first allocation & refund deallocation, late-fee grace/cap logic, receipt number formatting, and gateway signature/webhook verification).
  - `npx next build --webpack`: clean exit `0` across all 63 routes/APIs including `/fees/counter`, `/fees/students`, `/fees/my`, `/fees/receipts/[id]`, `/fees/receipts/[id]/pdf`, `/fees/pay/callback`, `/fees/refunds`, `/fees/reports`, and `/api/fees/gateway/webhook`.
  - **Live DB applied (7 Dec 2026):** `database/28_c11_billing_payments.sql` applied with `root` (alongside C12's `29_c12_fee_reminders.sql`); `npm run db:seed` run; `npx tsx src/scripts/verify-c11.ts` → **C11 LIVE DB AUDIT PASSED**. Live `nursing_erp` now has `billing_sequence`, `student_fee_plan`, `fee_installment`, `payment_gateway_order` and all seven additive extensions (`invoice`, `invoice_line`, `payment`, `receipt`, `refund`, `student_scholarship`, `concession`).



---

## C12: Fee reminders (2026-12-07)

- **Tables created / changed:**
  - Created (`database/29_c12_fee_reminders.sql`; registered in `database/migrate.sh` and `database/run_all.sql`; mirrored in `src/db/schema.ts` and `src/db/relations.ts`):
    - `reminder_rule(rule_id, name UK, days_offset INT, channels JSON ['email'|'sms'], recipient_types JSON ['student'|'guardian_primary'|'guardian_all'], template_code, is_active, created_at, updated_at, created_by)` — seeded idempotently via `src/db/seed.ts` when empty with 5 starter schedules (`-7`, `-3`, `0`, `+3`, `+15`).
    - `reminder_log(log_id, installment_id FK NULL, enrollment_id FK, rule_id FK NULL, trigger_type ENUM('auto','manual'), channel ENUM('email','sms'), recipient_role, recipient_name, recipient, outbox_id FK->message_outbox NULL, dedup_key VARCHAR(180) UK, sent_at, status, created_by)`.
  - Updated `src/lib/messaging/providers.ts`, `src/lib/messaging/sms-config.ts`, and `src/lib/messaging/outbox.ts` so SMS messages remain cleanly in `queued` status when `!isSmsProviderConfigured()` (`StubSmsProvider` active) instead of being marked `failed` when email dispatch or `processOutbox` runs.
- **Routes and pages:**
  - `/fees/reminders` (`src/app/(app)/fees/reminders/page.tsx`, `src/components/fees/reminders-hub-client.tsx`): Overdue dashboard for Accountant & Principal, missing-contact follow-up queue (with direct links to update student/guardian contacts), auto/manual reminder delivery log, live SMS readiness banner, and manual **"Run Auto Rules Now"** button.
  - `/fees/reminders/rules` (`src/app/(app)/fees/reminders/rules/page.tsx`, `src/components/fees/reminder-rules-client.tsx`): Unlimited reminder rule builder/editor (`days_offset`, `channels`, `recipient_types`, `template_code`, activate/deactivate).
  - `/fees/reminders/send` (`src/app/(app)/fees/reminders/send/page.tsx`, `src/components/fees/manual-reminders-client.tsx`): Manual reminder sender with overdue-days filter (e.g., `> 15 days`), programme/year/search filters, multi-select students, recipient count & missing-contact preview, and mandatory confirmation click before queuing.
  - API: `POST /api/internal/fees/reminders/run` (`src/app/api/internal/fees/reminders/run/route.ts`) protected by `x-cron-secret` (`OUTBOX_CRON_SECRET`) or permission `fees.reminder.send`.
  - CLI Job: `npm run fees:remind` (`src/scripts/run-fee-reminders.ts`).
  - Updated `/fees/students/[enrollmentId]` with **Fee Reminder History** per student & installment, plus `/fees` hub and `src/components/app-sidebar.tsx` navigation.
- **Permission codes (`src/lib/permissions.ts`):**
  - Added to `FEES_PERMISSIONS`: `fees.reminder.view`, `fees.reminder.manage`, `fees.reminder.send` (`fees.reminder.view` also granted to `Office Staff`; all 3 granted to `Super Admin`, `Principal`, `Vice-Principal`, `Accountant`).
- **Exported functions other chunks may call:**
  - `src/lib/reminders.ts`:
    - `runDailyFeeReminders({ asOfDateIso?, actorUserId? })` → evaluates active rules against unpaid installments, skips paid/waived/zero-balance items (via `getDues`) and previously auto-sent `(rule_id, installment_id)` pairs, queues email/SMS via C1 `queueMessage`, auto-dispatches emails, leaves unconfigured SMS `queued`, logs `REMINDER_LOG`, and returns summary + `noContactList`.
    - `listDuesCandidatesForReminders(...)`, `previewManualFeeReminders(...)`, `sendManualFeeReminders(...)`, `listReminderRules(...)`, `listActiveReminderTemplates()`, `listReminderLogs(...)`, `getOverdueDashboardAndContacts()`.
  - `src/lib/reminder-rules.ts` (pure helpers): `doesRuleMatchInstallment`, `resolveReminderRecipients`, `buildReminderTemplateVariables`, `buildReminderDaysInfo`, `makeAutoReminderPairKey`, `makeAutoReminderDedupKey`.
  - `src/lib/messaging/sms-config.ts` / `providers.ts`: `isSmsProviderConfigured()`.
- **Templates (`src/lib/c1-defaults.ts`):**
  - Added `fee_reminder_upcoming`, `fee_reminder_overdue`, and `fee_reminder_sms`.
- **How to schedule the daily job in deployment:**
  - Option 1 (System cron / systemd timer / PM2 / ECS scheduled task on server): run once daily in the morning (e.g. `08:30 IST`):
    ```bash
    # Example crontab (Asia/Kolkata): run daily fee reminders at 08:30, then process queued emails at 08:35
    30 8 * * * cd /path/to/ERP && npm run fees:remind >> /var/log/erp-fee-reminders.log 2>&1
    35 8 * * * cd /path/to/ERP && npm run outbox:send >> /var/log/erp-outbox.log 2>&1
    ```
  - Option 2 (HTTP webhook scheduler / Vercel Cron / GitHub Actions / External cron): call `POST /api/internal/fees/reminders/run` with header `x-cron-secret: <OUTBOX_CRON_SECRET>` daily at `08:30 IST` (optional JSON body `{"asOfDate":"YYYY-MM-DD"}` defaults to today in `APP_TIMEZONE`).
- **Decisions and assumptions:**
  - **Strict duplicate prevention:** `doesRuleMatchInstallment` + transactional `(rule_id, installment_id)` pre-check + unique `dedup_key` constraint ensure the same automatic rule never fires twice for the same installment, even across concurrent cron invocations.
  - **Any active template works across channels:** `queueMessage` renders `subject` (for email) and `body` (for both email and SMS) keyed by `template_code`.
- **Verification & pending live DB migration:**
  - `npx tsc --noEmit`: 0 errors.
  - `npm run lint`: 0 errors (0 warnings in C12 files; 1 pre-existing warning in `src/components/students/application-wizard.tsx`).
  - `npm test`: `73/73` tests passing across `32` suites (`src/lib/__tests__/reminder-rules.test.ts` adds 5 unit tests covering offset matching, duplicate-send prevention, paid/waived/zero-balance skips, guardian vs student resolution, missing contacts, template placeholders, and SMS status flag).
  - `npx next build --webpack`: clean exit `0` across all 63 routes/APIs including `/fees/reminders`, `/fees/reminders/rules`, `/fees/reminders/send`, and `/api/internal/fees/reminders/run`.
  - **Live DB applied (7 Dec 2026):** `database/29_c12_fee_reminders.sql` applied with `root`; `npm run db:seed` run (162 permissions, 25 master types, 15 settings, 17 templates incl. 3 `fee_reminder_*`); `npx tsx src/scripts/verify-c12.ts` → **C12 LIVE DB AUDIT PASSED** (auto run queues student + primary guardian email/SMS for a 3-days-before installment, re-run sends nothing new, unconfigured SMS stays `queued`, manual send for an overdue student appears as `trigger_type='manual'` with outbox linkage). Cross-chunk regression: `verify-c11` also re-run → PASS.


---

## C16a: Clinical setup masters + INC year-wise curriculum seed (2026-12-18)

Setup-flow completion for steps 8 (hospitals / clinical areas) and 10 (procedure master, curriculum). Postings, clinical attendance, procedure logs and evaluations remain for C16 proper.

- **Tables created / changed:**
  - Altered (`database/32_c16a_clinical_setup.sql`; registered in `database/migrate.sh` and `database/run_all.sql`; mirrored in `src/db/schema.ts` and `src/db/relations.ts`):
    - `hospital`: added `hospital_type_id` (FK→`master_value` [`hospital_type`]), `mou_start_date`, `phone`, `email`, `is_active`, `created_at`, `updated_at`, `created_by` (FK→`user_account`). Legacy `hospital_type` text kept and synced with the master code (same pattern as `room.room_type`).
    - `clinical_area`: added `is_active`, `created_at`, `updated_at`, `created_by`; `UNIQUE uk_clinical_area_hospital_name (hospital_id, name)`.
    - `procedure_master`: added `sort_order`, `is_active`, `created_at`, `updated_at`, `created_by`; `UNIQUE uk_procedure_master_course_name (course_id, name)`.
  - **Pending user-run DDL:** apply `32_c16a_clinical_setup.sql` with `root` / `erp_migrator` (the app user `erp_app` has DML only), then run `npx tsx src/scripts/verify-c16a.ts`. The `/clinical/*` pages read the new columns and will error until this migration is applied.
- **Routes and pages:**
  - `/clinical` (hub: active hospitals, areas, capacity, procedures, MoU attention list).
  - `/clinical/hospitals` (add hospital with type master, beds, MoU start/valid-till, contact/phone/email; search + type + MoU-status + active filters; activate/deactivate).
  - `/clinical/hospitals/[id]` (edit hospital & MoU, add/edit clinical areas with specialty suggestions from departments and student capacity ≥ 1, activate/deactivate; a hospital with active areas cannot be deactivated, an area cannot be activated under an inactive hospital).
  - `/clinical/procedures` (procedure master per course with category, required count, sort order; programme/course/search/active filters; inline edit; activate/deactivate).
  - Sidebar: "Clinical Training" now gated by `anyPerms` with sub-links *Hospitals & Areas* and *Procedure Master*.
- **Permission codes (`CLINICAL_PERMISSIONS` in `src/lib/permissions.ts`):** `clinical.hospital.{view,add,edit,deactivate}`, `clinical.area.{add,edit,deactivate}`, `clinical.procedure.{view,add,edit,deactivate}`. Granted: Super Admin/Principal/Vice-Principal all; HOD hospital.view + procedure.view/add/edit; Faculty & Clinical Instructor hospital.view + procedure.view; Exam Cell procedure.view; Office Staff hospital.view. Live DB: 173 permissions.
- **Exported functions other chunks may call:**
  - `src/lib/clinical-setup.ts`: `listHospitals({ includeInactive? })` → `HospitalDTO[]` (type label, MoU dates, `mou: { status, daysLeft, label }`, area counts, active capacity); `getHospitalWithAreas(hospitalId)`; `getActiveClinicalAreas()` → active areas in active hospitals with hospital MoU status (for C16 postings); `listProcedures({ courseId?, programmeId?, includeInactive? })`; `listCoursesForProcedures()`; `listSpecialtySuggestions()`; `getMouWarningDays()`.
  - `src/lib/clinical-rules.ts` (pure, unit-tested): `computeMouStatus(start, end, todayIso, warningDays)` → `no_mou | not_started | active | expiring | expired`; `isMouUsableForPostings(status)` (C16 should only post to `active`/`expiring`); `validateMouDates`, `sumActiveCapacity`, `isIsoDate`, `toIsoDatePart`, `normaliseNameKey`.
- **Settings keys and master type codes:** setting `clinical.mou_expiry_warning_days` (default `60`); master `hospital_type` (`parent`, `government`, `private`, `district`, `chc`, `phc`, `sub_centre`, `psychiatric`).
- **INC year-wise curriculum seed (`src/scripts/seed-inc-curriculum.ts`, applied to live DB 18 Dec 2026):**
  - The college runs **year-wise**; all placements use `semester_no = NULL`, `programme.total_semesters = 0`.
  - Programmes: existing `BSC Nursing` (4 yrs) reused; **GNM** created (3 yrs, intake 60, department copied from B.Sc — editable). ANM / Post Basic B.Sc / M.Sc deliberately not created yet (user asked for GNM and B.Sc only for now).
  - B.Sc Nursing: 20 courses `BSN101–BSN404`, 21 placements (Midwifery `BSN304` placed in Year 3 for hours and Year 4 for hours + exam), Integrated Practice internship 1150 h with per-area syllabus units. Year totals reconcile with the printed INC tables (theory incl. lab 930 / 540 / 390 / 265; clinical 450 / 935 / 1070 / 355).
  - GNM: 15 courses `GNM101–GNM305`, Part II school-exam papers and 1152 h internship with per-area units. Totals reconcile with the printed course of instruction (theory 625 / 400 / 240+120 incl. co-curricular; practical 1215 / 1440 / 720).
  - Marks from the printed schemes of examination; pass marks = 50% of each component rounded **up** (`assessment_component.pass_marks` is an integer, e.g. 25 → 13, 75 → 38), 40% for B.Sc English. New exam types: `Internal Assessment (Practical)`, `College / School Examination`.
  - Combined papers keep their section split as syllabus units (e.g. Anatomy 60 h / Physiology 60 h; Pharmacology 45 / Pathology 30 / Genetics 15).
  - Procedure master: only counts printed in the syllabi — B.Sc "Essential requirements for registration as midwife" (9 rows on `BSN304`) and GNM midwifery assignments (10 rows on `GNM301`).
  - Existing `BSN101` placement (test values) was corrected with `--overwrite`: hours 5/3/2 → 265 theory / 200 lab / 450 clinical; University Practical 60/20 → 100/50, plus IA and theory components. Its title and test syllabus units were left untouched.
  - Global late fee rule added: after 15 days, ₹10/day, max ₹500.
  - Sources: INC Basic B.Sc Nursing (annual) course of instruction & scheme of examination as reproduced in the Adesh University curriculum (cross-checked with SGT University 2017); INC revised GNM as reproduced in Sharda University's GNM Syllabus & Regulations.
- **Decisions and assumptions:**
  - GNM prints 800 clinical hours once for Medical Surgical Nursing I + II; recorded on `GNM201` (which also carries the single MSN practical exam).
  - B.Sc Year-4 Midwifery hours (40 theory / 220 clinical) are taken from the INC table as printed; some university versions use 180 clinical — verify against the affiliating university.
  - Not seeded (not examined / not tracked): Hindi/regional language, library work, co-curricular activities.
- **Fix to `src/db/seed.ts`:** the seed matched the institution by `INSTITUTION_NAME`; after the admin renamed the institution it inserted a duplicate institution, 6 departments and a second current academic year. The seed now reuses the existing institution (inserting only into an empty table). The duplicates created on 18 Dec 2026 were unreferenced and were removed (audit `seed.duplicate_cleanup`).
- **Verification:** `npx tsc --noEmit` 0 errors; `npm run lint` clean; `npm test` 80/80 (adds `clinical-rules.test.ts`); `npm run build` passes with `/clinical`, `/clinical/hospitals`, `/clinical/hospitals/[id]`, `/clinical/procedures`. `verify-c16a.ts` pending the migration.
- **Known gaps / TODO:** apply migration 32; enter real hospitals / areas / MoUs; add non-midwifery procedures where the university prescribes counts; ANM, Post Basic B.Sc and M.Sc programmes + curricula; C16 postings should call `getActiveClinicalAreas()` + `isMouUsableForPostings()`.

## UI: "Ledger" skin for the setup-flow pages (2026-12-18)

- Design only; no copy, fields or behaviour changed.
- `src/app/globals.css`: scoped `.ledger` skin. It re-points Tailwind's slate/teal/emerald/amber/red and radius theme variables to a warm-ink, deep-teal palette, and restyles page headers, banners, cards, stat tiles, tables (uppercase sticky heads, tabular figures), form controls, buttons, status chips, `<details>` and print.
- `src/components/ledger-scope.tsx`: client wrapper that applies `.ledger` only on the setup routes: `/core` + institution/departments/programmes/academic-years/roles/masters/settings/users/structure/rooms, `/curriculum` + courses/builder/grading (not print), `/fees/heads`, `/fees/rules`, `/staff/settings`, `/staff/directory`, `/students/leave-rules`, `/clinical/*`. Wired in `src/app/(app)/layout.tsx`.
- `src/components/page.tsx`: hook classes `ui-ph*` / `ui-banner*` (they have no effect outside `.ledger`).
- `src/app/(app)/core/core.module.css`: hub retinted to the same palette, Geist font.
- To extend the skin to another page, add its route to `LEDGER_ROUTES`.
- Follow-up (same day): setup pages now use the full canvas (`.ledger > [class*="max-w-"]`). Added a staggered entrance animation and a header rule that draws in (both off under prefers-reduced-motion). Required fields get an asterisk on the label (`label + :required`) and a red ring once the user has interacted (`:user-invalid`).
- Institution: now a two-panel layout (sticky logo panel + fields grid, save bar), and the logo uploader uses the ledger palette. Council registration no., university affiliation, phone, email and address are now **required** (in addition to name) in both the Institution page and the `/core` hub form, and in `saveInstitution`'s Zod schema. Phone check: `^\+?[0-9(][0-9\s\-()]{5,18}$`. The server now shows the first field-specific error instead of a generic one.
- Institution v2: a single split card. The left side is the `.ui-identity` panel (teal gradient, masked grid, floating cross mark, looping heartbeat line) holding `LogoUpload tone="dark"`. The right side holds icon fields (`.ui-field`, `.ui-field-label`, `.ui-field-control`, `.ui-field-icon`; the label and icon turn teal while the field has focus, and the fields rise in staggered). The save bar has a check icon. The `.ui-field*` classes can be reused on other forms.

## Departments: card layout + head (HOD) picker (2026-12-18)

- `/core/departments` is now a grid of department cards (`.ui-dept`). Each card has:
  - a monogram tile and inline rename (pencil);
  - active programme and staff counts;
  - the head shown as a person (avatar, name, designation) with **Change**, or a dashed **Assign head** slot;
  - activate/deactivate in the footer.
- Summary tiles and an inline "add department" composer sit above the grid. The institution picker only shows when there is more than one institution.
- The dropdown is replaced by `components/departments/head-picker.tsx`, a dialog portalled into `.ledger`:
  - search across name, designation and department; arrow keys + Enter to select, Esc to close;
  - groups "In <dept>" first, then other staff;
  - badges for "HOD role", "Heads <other dept>" and "Current";
  - a footer summary (replaces X, also heads Y, will be given the HOD role) and **Remove**.
- Candidates (`lib/department-heads.ts`; pure rules in `lib/department-head-rules.ts` + tests): active accounts holding the active HOD role, plus active **teaching** staff with a linked active login.
- New actions in `core/departments/actions.ts`:
  - `renameDepartment`: name only. This fixes the old flow, where renaming required choosing a HOD.
  - `assignDepartmentHead`: set or clear; same-site `returnTo`.
- Picking someone without the HOD role grants it in the same transaction (audit `user.role_grant`). That needs `core.user.edit`; otherwise the person shows as disabled in the picker and the server refuses.
- Replacing a head does **not** revoke the previous head's HOD role, because they may head another department.
- The `/core` hub's Departments tab uses the same picker. Removed the dead `updateDepartment`, `setDepartmentHead` and `components/department-head-form.tsx`.

## Setup skin re-toned to the dashboard palette (2026-12-18)

- Dropped the warm/cream canvas. `.ledger` now uses the dashboard's (`page.module.css`) cool scale:
  - slate: paper `#f5f8f9`, line `#e7edf0`, muted `#71808b`, ink `#172b3a`;
  - teal re-pointed to dashboard blue (`#2868ad` / `#1e518d`, soft `#eaf2fb`);
  - dashboard status tones, card shadow `0 4px 18px rgb(24 53 68/.055)`, 13px card radius.
- Headers follow the dashboard: 26px/750 title, blue eyebrow back link, no rule underline. Stat tiles follow the KPI style: 11px label, 25px/780 tabular value, icon chip, 3px progress bar.
- Institution identity panel is now a blue→navy gradient. Department monograms use the dashboard KPI icon chip tones; avatars use solid dashboard tones.
- `/core` hub module CSS is back on its original dashboard-blue palette.

## Admissions safety fixes (2026-12-18)

- **Admit gate:** only `shortlisted` applications can be admitted. This is checked in `admitStudent`, and the page shows a notice instead of the form for other statuses. Rules live in `src/lib/admission-rules.ts` (+ tests).
- **Only once:**
  - `admitStudent` locks the application row (`SELECT … FOR UPDATE`) and re-checks inside the transaction.
  - New migration `database/33_admission_safety.sql` adds `UNIQUE uk_student_application(application_id)`. Apply it with root, the same as 32.
- **Intake seats:**
  - `countIntakeUsed()` in `src/lib/admissions.ts` counts students whose **first** enrollment is Year 1 of that programme in that academic year and isn't `dropped`. Seniors and repeaters no longer use seats.
  - The programme row is locked during admission, so concurrent admits can't both take the last seat.
  - The enrollment year is the application's academic year; the admit form no longer offers a year picker.
- **Status changes:** `setApplicationStatus` checks the application exists, refuses any change once admitted (or once a student exists), and audits old → new.
- **Documents:**
  - New setting `admissions.required_documents_by_programme` (default `{default: [marksheet_10, marksheet_12, [aadhaar|id_proof]]}`; a programme id key overrides).
  - Admission requires every requirement uploaded and verified, and no uploaded document left pending.
  - The application page shows a requirement checklist and a "ready / not ready" chip.
  - Verifying a document checks that it belongs to the application.
- **Fees:** the admit form warns when no Year 1 fee structure or payment plan exists. After admitting, the notice says whether the first invoice was created.
- **Other:**
  - Draft guardians and the admit-form guardian are both saved (deduplicated by name; exactly one primary).
  - Applied-on and admission dates use IST.
  - `createApplication` checks the programme is active and the year exists, and blocks the same person (same name + same DOB or phone) applying twice to the same programme and year.
  - The admit form's section list follows the chosen batch (`components/admissions/batch-section-roll.tsx`).

## Admissions: merit lists + Principal approval (2026-12-18)

- **Flow:** applied → (officer) shortlisted → (officer submits merit list) → (Principal) **approved** / rejected → (officer) admitted. `ADMITTABLE_STATUSES` is now `["approved"]`.
- **Migration `database/34_merit_list.sql`:**
  - `merit_list(programme_id, ay_id, round_no, status submitted|approved|returned, seats_available snapshot, prepared_by, submitted_at, submit_remark, decided_by, decided_at, decision_remark, intake_override_reason, …)`;
  - `merit_list_entry(merit_list_id, application_id, rank_no, entrance_score snapshot, decision pending|approved|rejected, remark)`, unique per list on (application) and (rank).
  - Mirrored in `schema.ts` (`meritList`, `meritListEntry`).
- **Seed:**
  - `application_status` gains `approved` (sort 35);
  - permissions `student.merit.view|prepare|approve`. Principal gets all three; Vice-Principal and Office Staff get view + prepare.
- **Rules (`admission-rules.ts`, tested):**
  - `rankApplicants`: score desc → older DOB → earlier applied_on → id; applicants without a score are unranked.
  - `seatsLeft` = intake − admitted − approved-awaiting.
  - `validateMeritApproval`: block over-approval unless the user has `student.admit.override_intake` and gives a reason.
  - `validateStatusChange`: admitted is final, approved needs a merit approver, and applications on a pending list are frozen.
- **Data (`lib/merit.ts`):** `listMeritCandidates`, `getIntakeSummary`, `countApprovedAwaiting`, `pendingMeritApplicationIds` (returns nothing if the tables are missing), `getPendingMeritListId`, `getDocReadinessForApplications`, `listMeritLists`, `getMeritList`, `countPendingMeritLists`.
- **Actions (`admissions/merit/actions.ts`), all audited, transactional and locking:**
  - `bulkSetApplicationStatus`;
  - `shortlistTopN` (next N ranked, applied or waitlisted);
  - `submitMeritList`: one pending list per programme + year; entries are all free shortlisted applicants in merit order; round = approved rounds + 1.
  - `decideMeritList`:
    - `approve` applies each entry's decision after rechecking seats and that every entry is still shortlisted;
    - `return` requires a reason and leaves applications shortlisted and editable again.
- **Pages:**
  - `/admissions/merit`: programme/year picker, intake tiles, shortlist top N, submit, ranked table with bulk actions, history of submitted lists.
  - `/admissions/merit/[id]`: entries with documents-ready flag; the Principal sets Approve/Reject plus a remark per entry, then Confirm or Return.
- **Links:** sidebar "Merit Lists", Admissions hub card (shows the pending count). The application page locks the status form while an application is on a pending list or approved, and links to merit lists.
- **Verify:** `npx tsx --env-file=.env.local src/scripts/verify-admissions.ts` (checks 33 + 34 + seed).

## Admissions: document re-upload, application editing, pre-admission health (2026-12-18)

- **Migration `database/35_application_document_review.sql`:**
  - `application_document.review_status` is one of `pending|verified|reupload_requested`, and is backfilled from `verified`.
  - `application_document.replaces_doc_id` is a self-FK that links a replacement file to the file it replaces.
  - Both are mirrored in `schema.ts`.
- **Seed:** email template `application_document_reupload`.
- **Draft helpers (`lib/application-draft.ts`, pure and tested):**
  - `parseDraft`, `cleanDraftItem` (validates PIN, email, marks, year, percentage and health fields), `addDraftItem` / `removeDraftItem`, `diffFields` (for audits).
  - A new primary guardian unsets the others. Removing the primary promotes the next guardian.
  - `draft_data` gains `health[]`.
- **Actions (`admissions/application-edit-actions.ts`):**
  - All of them lock the application row and refuse once the applicant is admitted, because later changes belong on the student record. All are audited.
  - `setApplicationDocumentVerified` keeps `verified` and `review_status` in step.
  - `requestDocumentReupload` needs a reason. It marks the document `reupload_requested`, and emails the applicant through the outbox when they have an email address.
  - `replaceApplicationDocument` retires the old row (`is_active=0`, kept as history) and adds a new pending row with `replaces_doc_id`.
  - `updateApplicationDetails` saves the core fields and audits only the fields that changed. The entrance score is locked while the applicant is on a pending merit list or has been approved.
  - `addApplicationDraftItem` / `removeApplicationDraftItem` cover addresses, guardians, education and health. A health item stores who recorded it, plus an optional report upload (`health-reports`). Removal sends a fingerprint of the entry, so a concurrent edit cannot remove the wrong one.
- **Changes in `admissions/actions.ts`:**
  - `addApplicationDocument` refuses after admission.
  - `toggleApplicationDocument` was replaced by the action above.
  - `admitStudent` copies `draft.health` into `student_health`, with the type label from the `checkup_type` master.
- **Application page:**
  - Review chip per document, with Verify, Request re-upload (asks for a reason) and Replace file, plus a list of earlier versions.
  - "Edit details" form.
  - Add/remove for addresses, guardians and studies.
  - New "Pre-admission Health" section.
  - All editing controls hide once the applicant is admitted.
- **Verify:** `verify-admissions.ts` now also checks the 35 columns, verified/review_status agreement and the template.

## Admissions: no applicant self-service (2026-12-18)

- **Decision:** at this college only admissions staff enter applications and admit students. Applicants do not apply, upload or track online. An applicant portal (`/apply`) was built and then removed the same day. Its unapplied migration `36_applicant_portal.sql` was deleted, and so were its two settings and two email templates.
- **Kept from that work:**
  - `next.config.ts` sets `experimental.serverActions.bodySizeLimit = "6mb"`. With the 1 MB default, staff uploads over 1 MB failed, even though the forms say 5 MB.
  - Duplicate-applicant detection is now `findDuplicateApplication` in `lib/admissions.ts`.
- The re-upload email asks the applicant to bring a fresh copy to the admissions office.

## Dashboard: per-permission sections + student "today" view (2026-12-19)

- **Problem:** `/` rendered the whole staff dashboard for every signed-in user, below a student's own cards. A student could see:
  - recent payments, with other students' names, admission numbers and amounts;
  - the attendance-shortage list, by name;
  - college collection figures;
  - recent audit-log events.
- **Rules (`lib/dashboard-access.ts`, pure, tested in `__tests__/dashboard-access.test.ts` against the seeded role grants):**

  | Section | Shown with any of |
  | :-- | :-- |
  | Institution at a glance (head-counts) | `core.structure.view`, `core.user.view`, `student.profile.view`, `staff.profile.view` |
  | Financial performance + recent payments | `fees.report.view`, `fees.billing.view` |
  | Attendance watch | `attendance.report.view` |
  | Upcoming exams, results & marks | `attendance.report.view`, `academics.offering.view`, `curriculum.exam_type.view` |
  | Approvals rows | staff leave: `staff.leave.approve(_principal)`; defaulters: the finance codes; logbooks: `clinical.procedure.view`; MoU: `clinical.hospital.view` |
  | Recent activity | `core.audit.view` |

  - Each section's queries run only when it is shown.
  - Quick actions are filtered by permission. Students get their own shortcuts; Super Admin doesn't.
- **Page (`app/(app)/page.tsx`):**
  - New "Today's classes" card for students: `getSlotsForDate` for their batch and section, so holidays and substitutions are applied.
  - The year picker and Export show only with a staff section. The header reads "My day" for students.
  - The announcements box became "Notices" (see the next entry).
  - `.autoGrid` lays out rows where some cards are hidden.
- **Known gaps:** some section links ("View institution overview", "Academic overview") still point to hub pages a viewer may lack access to.

## Communication: notices (2026-12-19)

- **Tables:** none created or altered. The existing `announcement`, `announcement_target` and `notification` tables are used as follows:
  - **Status** comes from the dates (`lib/notice-rules.ts` `noticeStatus`):
    - draft: `publish_at` NULL;
    - scheduled: `publish_at` in the future;
    - live;
    - ended: `expires_at` has passed.
  - **Withdraw** sets `expires_at` to now. Nothing is deleted.
  - **`announcement.kind`** stores a code from the new master `notice_kind`: announcement, circular, exam, holiday, event, clinical.
  - **Priority** is `normal` / `important` / `urgent`. These are technical display states.
  - **`announcement_target.target_type`** is one of `all`, `staff`, `students`, `programme`, `batch`, `section`, `role`, with `target_ref_id` for the last four. A notice with no targets is for everyone.
  - **`notification` rows with channel `in_app`** are read receipts (`read_at`).
  - Datetimes are UTC strings, shown in IST. "Show until" is the end of that IST day.
- **Audience:**
  - Staff: a `staff` row linked to the user.
  - Students: a `student` row. Programme, batch and section come from their **active** enrollments.
  - Roles: the user's active roles.
  - Visibility is evaluated when the notice is read, so students admitted later still see older batch notices.
- **Routes:**
  - `/communication`: every user's notice board, with unread notices highlighted, a kind filter and "Mark all as read".
  - `/communication/[id]`: a notice. Opening a live one marks it read. Anything not addressed to the reader returns 404.
  - `/communication/manage`: status tabs, audience, read count, plus Publish now / Pin / Withdraw.
  - `/communication/manage/new` and `/communication/manage/[id]`: the form. Fields: title, number, kind, priority, pin, text, attachment, audience checkboxes, and draft / publish now / schedule (IST) / show-until.
- **Sidebar and dashboard:**
  - Sidebar "Notices" for everyone, with an unread badge (counted in `app/(app)/layout.tsx`). Managers also get "My Notices / Manage Notices".
  - The dashboard "Notices" card shows the reader's 4 latest, with an unread count.
- **Permissions:**
  - `communication.notice.view` (management list), `communication.notice.add` (create, edit drafts), `communication.notice.publish` (publish, edit published, schedule, pin, withdraw). Reading needs only a login.
  - Granted: Principal, Vice-Principal, Office Staff all three; HOD view + add. Applied to the live DB on 19 Dec 2026 (3 permissions, 14 grants, 6 kinds).
- **Attachments:** new upload folder `notices`, added to the `/api/files` rules (`lib/file-access-rules.ts`).
  - Notice managers read all attachments.
  - Anyone else reads one only while that notice is live and addressed to them: a `notice` record link with `grantsReader`.
  - `findFileLinks` now takes the reader's user id.
- **Exported functions (`lib/notices.ts`):** `getNoticeAudience(userId)`, `listNoticesForUser(userId, {kind?})`, `countUnreadNotices(userId)`, `getNoticeForUser(annId, userId, canManage)`, `markNoticeRead(userId, annId)`, `listNoticesForManage({status?, kind?})`, `getNoticeTargetOptions()`, `describeTargets(targets, options)`.
- **Rules (`lib/notice-rules.ts`, tested in `__tests__/notice-rules.test.ts`):** status, audience matching, target parsing and normalising ("everyone" overrides), sorting (pinned, then newest), IST↔UTC conversion, schedule check.
- **Verified live (dev server, real sessions):**
  - A batch notice reached the student and not the faculty member; a staff notice did the reverse.
  - Opening a notice wrote a read receipt.
  - Faculty were refused the management pages.
  - The attachment opened for the addressed student and returned 404 for others, and for the student after withdrawal.
  - Submitting the real form saved the row, targets, attachment, end date and audit entry, and rejected a notice with no audience.
  - Test rows were removed afterwards.
- **Known gaps / TODO:**
  - No email/SMS copy of a notice yet. It would go through `MESSAGE_OUTBOX`, recording `notification` rows per channel.
  - The sidebar badge is computed by the layout. It refreshes after notice actions and full reloads, not after merely opening a notice through client-side navigation.
  - Faculty can't post to their own classes unless their role is given `communication.notice.add`, and a publisher must then publish it.

## C16 Clinical training: rotations, duty attendance, procedure log book (2026-12-19)

- **Migration `database/36_c16_clinical_training.sql` (additive; registered in `migrate.sh` and `run_all.sql`):**
  - New `clinical_rotation`: a class (batch, optionally one section) posted to a clinical area for a date range, with optional course (`cc_id`), supervisor, shift code, hours per day, hours required and status (`active` / `cancelled`).
  - `clinical_posting` gains `rotation_id` plus created/updated columns. One row per student; status `active`, `withdrawn` or `cancelled`. Dates, supervisor, shift and required hours are copied from the rotation.
  - `clinical_attendance` gains `hours`, `remarks`, `marked_at` plus created/updated columns. One row per posting per day (existing unique key).
  - `procedure_log` gains `status` (`pending` / `verified` / `rejected` / `cancelled`), `verified_at`, `review_remark`, `logged_by` plus created/updated columns. Existing rows with `verified_by` set become `verified`.
- **Masters (in `c1-defaults.ts`):**
  - `clinical_shift`: morning, evening, night, general; `extra.hours` is the shift's usual hours.
  - `procedure_level`: observed, assisted, performed; `extra.counts_toward_required` (only `performed` is true).
  - Duty attendance reuses `attendance_status` and its `counts_as_present` flag.
- **Rules (`lib/clinical-training-rules.ts`, tested in `__tests__/clinical-training-rules.test.ts`):**
  - Default required hours = duty days (Monday–Saturday) × hours per day.
  - The hospital MoU must cover the whole rotation.
  - A student cannot have two active postings on overlapping dates.
  - Ward capacity is checked against the busiest day in the rotation, not just the overlap count.
  - Duty can be marked only inside the rotation and not for future dates. Present-type statuses default to the rotation's hours per day; others count 0 h.
  - Patient reference is a bed number or initials only. Names, phone and ID numbers are rejected.
  - Procedure progress counts **verified** entries at a counting level.
  - Supervisors act on their own rotations; the `.manage` permissions act on any.
- **Data layer (`lib/clinical.ts`, owns the four tables):**
  - Writes: `createRotation` (optionally posting the whole class, skipping and listing clashes or students over capacity), `updateRotation` (supervisor, shift, hours, remarks only), `cancelRotation`, `addStudentsToRotation`, `withdrawPosting`, `saveDutyAttendance`, `addLogEntry`, `withdrawLogEntry`, `reviewLogEntry`. Each runs in a transaction and writes an audit entry (`clinical.rotation.*`, `clinical.posting.*`, `clinical.attendance.save`, `clinical.logbook.*`). Posting locks the area row (`FOR UPDATE`) so two people cannot over-fill a ward.
  - Reads: `listRotations`, `getRotation`, `getRotationRoster`, `listRotationCandidates`, `getDutySheet`, `listRotationsOnDate`, `getStudentLogbook`, `listReviewQueue`, `countPendingLogEntries`, `getTodaysPostingForStudent`.
  - For other chunks: `getClinicalHoursForEnrollments(enrollmentIds)` and `getClinicalAreaRowsForStudent(studentId)`.
  - Nothing is deleted: rotations are cancelled, postings withdrawn, log entries withdrawn or rejected.
- **Hours (C9) integration (`lib/hours.ts`):**
  - `getHoursReport` and `getCoordinatorHoursShortfalls` add duty hours (present-type days) to the rotation's course, under the `clinical` hour component, or `internship` when the course only recommends internship hours.
  - This is added when reading; nothing is written to `student_hours`, so a recompute cannot double it. A `manual` row for that course and component is an override and is left as it is.
  - The final-year "Clinical areas & internship" section of the report and docbook now lists real hospital/ward rows (required vs. obtained) when the student has postings. A provider registered with `registerClinicalDocbookHoursProvider` still takes precedence. Without postings the placeholder stays.
  - **Record clinical duty in Clinical → Duty Attendance, not as C8 "clinical" attendance sessions**, or the hours count twice.
  - Until migration 36 is applied, hours fall back to no clinical duty (missing table/column errors only; see `isPendingMigration` in `lib/db-errors.ts`).
- **Routes:**
  - `/clinical`: hub, now with rotation, duty, verify and log-book cards and counts. Users with no staff clinical permission are sent to `/clinical/my`.
  - `/clinical/rotations` (filters: status, batch, hospital), `/clinical/rotations/new` (choose batch, then ward, section, course, dates, supervisor, shift, hours), `/clinical/rotations/[id]` (roster with duty days, hours and log counts; post more students; withdraw; edit; cancel).
  - `/clinical/rotations/[id]/attendance?date=`: day sheet (status, hours, remarks per student). Returns 404 to staff who are not allowed to mark that rotation.
  - `/clinical/attendance`: rotations running today (own, or all with `.manage`).
  - `/clinical/verify`: pending / verified / rejected tabs. Verify, or reject with a required remark.
  - `/clinical/my`: student log book. Current posting, hours, procedure progress by course, log a procedure, withdraw a pending entry.
  - `/clinical/logbook` and `/clinical/logbook/[studentId]`: the same view, read-only, for staff.
- **Permissions (added to `CLINICAL_PERMISSIONS`):** `clinical.posting.view`, `clinical.posting.manage`, `clinical.attendance.mark` (own rotations), `clinical.attendance.manage` (any), `clinical.logbook.view`, `clinical.logbook.verify` (own rotations), `clinical.logbook.manage` (any).
  - Principal and Vice-Principal: all (module spread).
  - HOD: posting.view/manage, attendance.manage, logbook.view/manage.
  - Clinical Instructor: posting.view, attendance.mark, logbook.view/verify.
  - Faculty: posting.view, attendance.mark, logbook.verify.
  - Office Staff: posting.view. Exam Cell: logbook.view.
  - Students need only a login linked to a student record (`/clinical/my`).
- **Sidebar and dashboard:**
  - Clinical Training sub-menu: My Log Book, Rotations, Duty Attendance, Verify Log Entries, Student Log Books, Hospitals & Areas, Procedure Master.
  - Dashboard: the approvals row "Clinical log entries to verify" now counts `status = 'pending'` (own rotations unless `clinical.logbook.manage`). It is shown to `clinical.logbook.verify` / `.manage`, replacing `clinical.procedure.view`.
  - Students get a "Clinical duty today" card and a "Clinical log book" shortcut.
- **Applied to the live DB on 19 Dec 2026:** migration 36 (by the user, as root), then a targeted seed delta: 7 permissions, 35 default role grants, 7 master values. The full seed was not run.
- **Verified live (dev server, real sessions; 47 checks):**
  - Super Admin, using the real forms:
    - Creating a rotation on a hospital whose MoU ends before the rotation was refused.
    - A ward with capacity 1 took one student and skipped the other. A second ward then skipped the student already posted.
    - Default required hours came to 72 (12 duty days × 6).
    - Editing a rotation updated the active posting. Withdraw and cancel worked; cancelling without a reason was refused.
  - Faculty (supervisor), using the real forms:
    - Duty attendance saved and could be re-marked. Present with no hours entered gave 6 h, absent 0 h. A future date, and another supervisor's rotation, were refused (that sheet returned 404).
    - Only their own students' entries appeared for verification. A reject without a remark, a second review of the same entry, and another supervisor's entry were refused.
    - Refused New rotation and the staff log book (no permission).
  - Student log book (checked in code; both student logins must still change their password): a patient name, a future date, another student's posting and a procedure outside the programme were refused. A verified entry could not be withdrawn; a pending one could.
  - Progress counted 1 of 2 verified antenatal entries (only "performed" counts).
  - Hours: the hours report's BSN101 clinical hours rose by exactly 9.5 h. The docbook showed a real ward row (72 h required, 9.5 h obtained), and `/hours/my` rendered it.
  - Every write left an audit entry. Test rows were removed afterwards.
- **Known gaps / TODO:**
  - Clinical evaluations (`clinical_evaluation`) and case studies (`case_study`) are not built yet.
  - Default required hours ignore college holidays. Staff can type a different figure.
  - To change a rotation's ward or dates, cancel it and create a new one.
  - Internship rotations use the same screens. They count toward `internship` only when the linked course recommends internship hours and no clinical hours.

## Library: catalog, issue & return, reservations, fines (2026-12-19)

- **Migration:** `database/37_library.sql` (additive; registered in `migrate.sh` and `run_all.sql`). It extends the existing library tables:
  - `book_category`: `is_active`, audit columns.
  - `book`: `call_no`, `publication_year`, `is_active`, audit columns, title/author indexes.
  - `book_copy`: `is_reference`, `acquired_on`, `remarks`, audit columns.
  - `book_issue`: `status` (`issued` / `returned` / `lost`), `renew_count`, `reservation_id`, `issued_by_user`, `returned_by_user`, `remarks`. Backfill: rows with `returned_on` become `returned`.
  - `book_reservation`: `copy_id` (the held copy), `ready_on`, `expires_on`, `issue_id`.
  - `library_fine`: `status` (`pending` / `invoiced` / `waived`), `days_late`, `rate`, `waived_by`, `waive_reason`. Backfill: rows with `invoice_id` become `invoiced`.
- **Code:**
  - `src/lib/library-rules.ts` (pure, 19 tests in `__tests__/library-rules.test.ts`): copy and reservation states, loan rules per member type, due dates (a due date on a Sunday moves to Monday), issue / renew / reserve block reasons, fines in paise, ISBN-10/13 check digits, accession ranges.
  - `src/lib/library.ts` owns all seven library tables. Every write is audited (`library.*` actions).
  - Actions: `src/app/(app)/library/actions.ts`. Shared UI: `src/components/library/`.
- **Rules:**
  - Members are created on first issue or reservation. A student needs an active enrollment; staff need an active staff record. The librarian can block a member, set a personal book limit (0 = default) and an expiry date.
  - Issue refuses: reference copies, withdrawn titles, a member over their limit, a member with an overdue book (setting), a second copy of a title already on loan, a copy held for someone else, and a shelf copy when others are already waiting for that title.
  - Return: a late return charges the fine, then the copy goes to the oldest waiting reservation (held for `library.hold_days`) or back on the shelf. "Returned damaged" takes the copy out of circulation.
  - Renew (desk or self-service): not when overdue, not past the renewal limit, not when someone is waiting.
  - Lost: overdue fine plus the copy's price, or `library.lost_book_charge` when no price is recorded.
  - Fines apply to the member types in `library.fine_member_types` (default students only). Each fine becomes a line on the student's fee invoice through `createInvoiceLine` under the `library.fine_fee_head` head. If billing fails, the fine stays "Not billed" on `/library/overdue` to bill later or waive with a reason.
  - Expired holds are released the next time someone issues, returns or reserves; the copy passes to the next in the queue.
- **Settings (`library.*`, editable):** `loan_rules` (student 2 books / 14 days / 1 renewal; staff 5 / 30 / 2), `fine_per_day` (2), `fine_grace_days` (0), `max_fine_per_book` (0 = no cap), `fine_member_types` (["student"]), `lost_book_charge` (500), `fine_fee_head` ("Library Fee"), `hold_days` (3), `max_reservations` (2), `block_issue_when_overdue` (true).
- **Routes:**
  - `/library`: hub with counts and books due in the next two days. People without a staff library permission are sent to `/library/my`.
  - `/library/catalog` (search by title, author, publisher, ISBN, call or accession no.; category and course filters; add books and categories) and `/library/catalog/[id]` (copies, per-copy edit, add copies by accession range, reservations, edit, withdraw/restore).
  - `/library/circulation`: return box; find a member; the member's loans (renew, mark lost), reservations, fines, history, issue box and membership form.
  - `/library/overdue`: overdue loans with the fine so far, fines not yet billed (bill / waive), recent fines.
  - `/library/my`: borrower's loans with due dates and self-renew, books ready to collect, reservations with queue position, fines, history, and a catalog search with Reserve.
- **Permissions:** `library.catalog.view`, `library.catalog.manage`, `library.circulation.manage`, `library.member.manage`, `library.fine.waive`, `library.report.view`. Librarian and Principal get all; Vice-Principal gets catalog.view and report.view. Borrowers need no permission.
- **Sidebar and dashboard:** Library sub-menu (My Library, Issue & Return, Catalog, Overdue & Fines); Library is shown to students and staff too. Students get a Library card (loans, due dates, holds ready) and a "My library" shortcut; desk staff get an "Issue & return" shortcut.
- **Applied to the live DB on 19 Dec 2026:** migration 37 (by the user, as root), then a targeted seed delta: 6 permissions (ids 10979–10984), 20 default role grants (Super Admin, Principal, Librarian, Vice-Principal), 10 `library.*` settings. The full seed was not run.
- **Fixes found while testing:**
  - A renewal now adds a full loan period to the current due date. Before, it counted from today, so renewing on the day of issue used up the renewal without extending the loan.
  - Billing a pending fine re-checks its status under a row lock, so two clicks cannot bill it twice. It now writes a `library.fine.bill` audit entry.
  - Creating a category now records the new category's id in its audit entry. The entry for "Paediatric Nursing" (audit log 337), created before the fix, has no id.
- **Verified live (dev server, real sessions; 90 checks):**
  - Catalog (Super Admin, real forms): a duplicate category, an invalid ISBN check digit, a duplicate ISBN and a duplicate accession number were refused. The ISBN was stored without hyphens. Accession ranges kept their zero padding. A reference copy was flagged.
  - Issue: a reference copy, a second copy of a title the member already holds, a third book for a student (limit 2), issuing while an overdue book is out, and issuing to a blocked member were refused. Loans were due 02/01/2027 for students (14 days) and 18/01/2027 for staff (30 days). A copy on loan could not have its status changed by hand.
  - Reservations (students, in code): only when every copy is out; no duplicates; at most 2. A student could not cancel or renew another student's reservation or loan.
  - Faculty with no library permission, over HTTP: `/library` sent them to `/library/my`, which showed their loans. They reserved and cancelled a book from the search. They were refused the desk, overdue & fines and waiving (sent to /403).
  - Renew: refused while someone waits, when overdue and past the limit. A student renewal moved 02/01 to 16/01/2027; a desk renewal for staff moved 18/01 to 17/02/2027.
  - Late return 15 days overdue: a ₹30.00 fine (rate 2) went onto student A's invoice as a "Library Fee" line, and the invoice total rose by exactly ₹30. The copy went on hold for the waiting student until 22/12/2026. It was refused to anyone else, and issuing it to them fulfilled the reservation. A staff return was not fined.
  - Holds: an expired hold was released and the copy went back on the shelf. The librarian cancelled a reservation from the book page.
  - Lost: needs the confirm box. A student was charged ₹500 (no price recorded) on the invoice; staff were not charged. A title could not be withdrawn while a copy was on loan. Withdrawing it after its last copy was lost cancelled the waiting reservation and hid it from the catalog. It could not then be reserved, and could be restored.
  - Fines not yet billed: waiving needs a reason and records who waived. Billing put the fine on the invoice; billing it twice, and waiving an invoiced fine, were refused. No new invoice was ever created.
  - Every kind of write left an audit entry. Test rows, their audit entries and invoice lines were removed afterwards. Student A's invoice and instalments were restored exactly, and the real "Paediatric Nursing" category was kept.
- **Known gaps / TODO:**
  - No barcode printing or e-books. No library holiday calendar: due dates skip Sundays only.
  - Expired holds are released lazily (on the next desk or reservation action), not by a scheduled job.

## Students: first-login profile check (2026-12-19)

- **No migration.** Uses `student.photo_url`, `guardian`, `student_document` and the existing setting `admissions.required_documents_by_programme` (programme of the active enrollment, else "default").
- **Code:**
  - `src/lib/profile-check-rules.ts` (pure; 9 tests in `__tests__/profile-check-rules.test.ts`): builds the checklist. Each item is done, to do (the student must act) or waiting (uploaded; the office verifies).
    - Photo: on file.
    - Parent / guardian: at least one active guardian with a phone number of 10+ digits.
    - One item per required document; an either-or requirement ("Aadhaar Card or Government ID Proof") is met by any one type.
  - `src/lib/student-profile-check.ts`: `getProfileCheckForUser(userId)` (null for non-students), `shouldShowProfileCheck(userId)`.
  - `src/app/(app)/students/actions.ts`: new `uploadMyPhoto` (only while no photo is on file; JPG/PNG/WebP up to 2 MB; stored in `student-photos`; fills the empty column only, so two uploads cannot overwrite each other; audited `student.photo.self_upload`). `uploadMyDocument` now accepts a `returnTo` limited to `/students/my-profile` and `/students/my-profile/check`.
- **Flow:**
  - After the forced password change (`changePasswordAction`), a student with anything outstanding goes to `/students/my-profile/check?welcome=1` instead of the dashboard. If the check fails, the password change still completes and the student lands on the dashboard.
  - The page does not block: "Continue to dashboard" is always there.
  - The student dashboard shows a "Complete your profile" card while any item is to do. Items only waiting for verification don't trigger it.
  - `/students/my-profile` links to the check.
- **Decisions:**
  - Replacing an existing photo stays with the office (`student.profile.edit`), so a student can't swap their identity photo.
  - Guardians stay office-managed: guardian contacts receive notices. The check tells the student to ask the office.
- **Verified live (dev server; 34 checks)** with a throwaway VERIFY-TEST student login (must change password, no photo, guardian or documents):
  - `/` sent it to `/change-password`; the real password form then led to the welcome check with 5 items to do.
  - Photo: a non-image was refused; the upload worked; a second upload was refused and the photo unchanged. The student, and faculty (who hold `student.profile.view`), could open it; a signed-out request could not. Faculty could not use the upload (/403). A `returnTo` outside the profile fell back to `/students/my-profile`.
  - Documents: the 10th marksheet, then Government ID Proof (chosen in the either-or select), uploaded and showed as "With the office". Document numbers were stored masked.
  - The dashboard card listed the 2 remaining items; faculty saw no card.
  - A guardian with no phone was still flagged; after adding the phone and uploading the 12th marksheet, "Nothing left for you to do"; the dashboard card disappeared. After the office verified the documents: "Your profile is complete."
  - Existing students, checked in code: student 33 has 5 items to do (photo, guardian, 3 documents); student 34 has the 10th and 12th marksheets to do and Aadhaar waiting for verification.
  - Password change, photo and uploads were audited. The test login, its student, guardian, documents, audit entries and 4 uploaded files were removed afterwards.
- **Known gaps:** staff have no first-login check. The check isn't shown again on later logins, only the dashboard card.

## C14 Exams & results (2026-12-19)

- **Migration `database/38_c14_exams.sql`** (additive; the exam tables were empty). Registered in `migrate.sh` and `run_all.sql`.
  - `exam`: `year_no`, `kind` (internal / final / supplementary), `parent_exam_id` (a supplementary exam's original), `published_on` / `published_by`, `remarks`, audit columns. `semester_no` is now nullable (the college runs year-wise).
  - `exam_schedule` (one row = one paper): `component_id` (the curriculum assessment component it examines), `is_active`, `marks_locked_at` / `_by`, audit columns. Unique on (exam, offering, component).
  - `mark` (+ `entered_by_user`, `remarks`), `hall_ticket` (+ `override_reason` / `override_by`, `checked_at`), `result` (+ `max_marks`, `failed_papers`, `computed_at`), `reevaluation_request` (+ `type_id`, `fee`, `requested_on/by`, `decided_by_user`, `decision_remarks`), `supplementary_registration` (+ `fee`, `registered_by`), `marksheet` (+ `issued_by`, `revised_on`).
- **Code:**
  - `src/lib/exam-rules.ts` (pure; 16 tests in `__tests__/exam-rules.test.ts`): status changes, mark parsing (number with up to 2 decimals, `AB` = absent), paper outcome, exam result, hall-ticket blocks, re-evaluation window and decision, serial numbers, and the year result.
  - `src/lib/exams.ts`: data layer. It owns the exam tables. It calls C8 `isEligible` and C11 `getDues` / `createInvoiceLine`.
  - `src/app/(app)/exams/actions.ts`, `src/components/exams/exam-ui.tsx`, `src/components/exams/print-bar.tsx`.
- **Flow:**
  - **Create:** pick batch, academic year, programme year, kind and one or more exam types. One paper is created for each course of that programme year that has an active course offering for the batch and an active assessment component of a chosen type. Max and pass marks are copied from the component. Components without an offering are listed on the exam page; "Add new papers" picks them up once the offering exists.
  - **Marks:** faculty on the offering (or its coordinator) enter marks; `exams.mark.manage` can enter any paper. A save is all-or-nothing: one bad cell and nothing is saved. Locking needs marks or absent for every student on the roster. Only `exams.mark.manage` can unlock, with a reason, and only before publishing.
  - **Roster:** the batch's enrollments for that academic year and programme year (active, promoted, detained or passed out), plus anyone who already has marks. For a supplementary exam, only registered students.
  - **Publish:** every paper must be locked. Computes total, maximum, percentage (rounded to 2 dp before the grade lookup), grade, and pass / fail / absent with the number of failed papers. Results are shown to students only while the exam is published. Withdrawing results needs a reason and puts the exam back to ongoing.
  - **Status:** scheduled ⇄ ongoing → cancelled (can reopen). A supplementary exam with registrations cannot be cancelled.
  - **Hall tickets (final and supplementary):** generate or re-check holds a ticket back when the student is not attendance-eligible or has overdue fees above the tolerance (both checks can be switched off). The exam cell can issue a held-back ticket with a reason, and a re-check keeps the override. Printable at `/exams/hall-ticket/[examId]` (staff add `?enrollment=`; students only ever see their own).
  - **Re-evaluation (final and supplementary):** from publication until the window closes. Types come from master `reevaluation_type` (`extra.fee`). One pending request per paper; none for an absent paper. The fee is an invoice line under the "Examination Fee" head, on the student's active enrollment. The exam cell enters the marks after review (changed / unchanged) or rejects with a reason. A change recomputes the result and marks an issued marksheet as revised. Fees are not refunded automatically.
  - **Supplementary:** created from a published final exam (one open at a time); all its papers are copied. A student, or the exam cell, registers for a paper whose latest published result is a fail or absent; the per-paper fee goes on the invoice. Registration closes when the exam leaves "scheduled". Papers nobody registered for don't block publishing.
  - **Marksheets (final and supplementary):** issued after publishing for every student who appeared, with serials from `numbering.marksheet_no_pattern`. Printable at `/exams/marksheet/[id]`.
  - **Year result (docbook Parts 6 and 7, also in the docbook PDF):** for every curriculum course and component of the year, the most recently published mark counts, so a supplementary or re-evaluated mark replaces the earlier one. A course passes only when every component passes. The year is Pass with a division, Fail (n subjects), or Incomplete while any component has no published mark. If two exams of the same component type are published, the later one counts.
- **Settings (`exams.*`, editable):** `hall_ticket_block_on_attendance` (true), `hall_ticket_block_on_dues` (true), `hall_ticket_dues_tolerance` (0), `reevaluation_window_days` (15), `supplementary_fee_per_paper` (500), `fee_head` ("Examination Fee"); `numbering.marksheet_no_pattern` ("MS-{YEAR}-{SEQ5}"). Master `reevaluation_type`: Re-totalling (₹200), Re-evaluation (₹500).
- **Routes:** `/exams` (list, filters, new exam), `/exams/[id]` (papers with date/time/room, status, unlock, add or remove papers), `/exams/[id]/papers/[scheduleId]` (mark entry), `/exams/[id]/hall-tickets`, `/exams/[id]/results` (publish, results grid, marksheets, supplementary exam and registrations), `/exams/marks` (a teacher's papers), `/exams/reevaluation` (queue), `/exams/my` (student: timetable and hall ticket, results, re-evaluation requests, supplementary registration, year results), plus the two print pages.
- **Permissions:** `exams.exam.view`, `exams.exam.manage`, `exams.mark.enter`, `exams.mark.manage`, `exams.result.view`, `exams.result.publish`, `exams.hallticket.manage`, `exams.reevaluation.manage`.
  - Exam Cell and Principal get all of them.
  - HOD gets exam.view, mark.enter and result.view.
  - Faculty and Clinical Instructor get exam.view and mark.enter.
  - Vice-Principal and Office Staff get exam.view and result.view.
  - Students use `student.self.view`.
- **Sidebar and dashboard:**
  - The sidebar has an Exams & Results sub-menu: My Exams, All Exams, My Papers, Re-evaluation. Students get a plain link.
  - The staff exam panel now counts only open exams and active papers ("papers awaiting marks") and links to `/exams`. It is shown to holders of the exams view/manage permissions instead of attendance/offering permissions.
  - Students get an Exams card (next exam, hall ticket status, latest result, open supplementary registration). New quick actions: "My exams" and "Enter marks".
- **Applied to the live DB on 19 Dec 2026:** migration 38 (by the user, as root), then a targeted seed delta: 8 permissions (ids 10985–10992), 35 default role grants, 7 settings, master `reevaluation_type` (id 432) with 2 values. The full seed was not run.
- **Fixes found while testing:**
  - Withdrawing published results is checked against the exam's real status, not a value sent by the form.
  - A supplementary exam can be published when some of its papers have no registrations. Before, those papers could never be locked, so publishing was impossible.
- **Verified live (dev server, real sessions; 92 checks).** Batch 35 / BSN101 offering 14. Staff used the real forms as Super Admin and Faculty user 10; students ran in code (their logins must still change password).
  - Create: no type chosen, and a type with no curriculum components, were refused. An internal exam got 2 BSN101 papers with 25/13 and 100/50 copied from the curriculum, and listed BSN102–107 as having no offering. Faculty could not create exams.
  - Marks (Faculty): an invalid cell saved nothing; 26 out of 25 was refused; locking with a blank student was refused; AB stored absent. The locked paper could not be edited. Faculty could not unlock; the exam cell needed a reason to. A HOD with no staff record could not enter marks.
  - Internal publish: A got 100/125 = 80% A+ pass; B failed (absent plus 30/100, 2 papers). Faculty could not open the results page. Withdrawing needed a reason, cleared the date and hid the results from the student; it was then republished. The published paper showed read-only.
  - Cancel: a cancelled exam could not go to ongoing and blocked mark entry.
  - Final exam: a bad start time was refused; the paper schedule saved. Hall tickets: 2 issued. A ticket held back by hand was not printable; the override needed a reason; a re-check kept it. The print page showed 11/01/2027 09:30. Publishing with an open paper was refused (and the button hidden). Two marksheets got distinct MS-2026-00001-style serials.
  - Re-evaluation: a request on another student's mark, and one on an internal exam, were refused. ₹200 re-totalling went on invoice 5 under "Examination Fee"; a second pending request on the same paper was refused. 80 out of 75 was refused. Review to 40 changed the mark, recomputed the result (1 failed paper left) and marked the marksheet revised. The second request was rejected with a reason and could not be decided twice.
  - Supplementary: created with both papers; a second one was refused. A was offered only the failed practical, and B nothing. Registering for the passed theory, with another student's enrollment, or twice was refused. A ₹500 line went on invoice 5. A supplementary with a registration could not be cancelled. Hall tickets went only to A. Registration closed once the exam was ongoing. The mark sheet listed only A; 65 was locked and published, even though nobody registered for theory.
  - Year result: A's BSN101 used IA 20, theory 40 (re-evaluated), IA practical 80 and practical 65 (supplementary) = 205/300 = 68.33% B+ pass. Year 1 was incomplete (other courses unpublished). B's year 1 was a fail. The docbook page and PDF showed Parts 6 and 7. A's exam page showed 3 results; the dashboard card showed the supplementary pass; the Faculty dashboard showed the exam panel and "Enter marks".
  - No invoice was created for B. Every test exam, paper, mark, result, ticket, request, registration, marksheet, invoice line and audit entry was removed afterwards. Invoice 5 and its instalments were restored exactly.
- **Known gaps / TODO:**
  - Hall-ticket instructions are fixed text.
  - Moderation, grace marks, external examiners and seating plans are not built.
  - Re-evaluation fees are not refunded when marks change.
  - Student self-service (re-evaluation, supplementary registration) was verified in code only, since both student logins still need a password change.

## Grievances & disciplinary actions (2026-12-19)

Student flow 4.6: raise a grievance (optionally anonymously); view a disciplinary action and acknowledge it. Grievances are open to staff too.

- **Migration `database/39_grievance_discipline.sql`** (additive; both tables were empty). Registered in `migrate.sh` and `run_all.sql`.
  - `grievance`: `ticket_no` (unique), `category_id`, `subject`, `resolution`, `decided_by`, `reopen_count`, `raiser_seen_at`, audit columns.
  - New `grievance_update` (the thread): author, kind (reply / note / status / assign), body, `is_internal`, status from/to.
  - `disciplinary_action`: `action_type_id`, `category_id`, `title`, `incident_date`, `fine_amount`, `invoice_id`, `suspension_from/to`, `issued_by_user`, `acknowledged_at`, `student_response`, `withdrawn_reason/by/at`, audit columns. The old `action_type` / `category` text columns now hold the master codes. Status values: issued / acknowledged / withdrawn.
- **Code:**
  - `src/lib/grievance-rules.ts` (pure; 11 tests).
  - `src/lib/grievances.ts` owns `grievance` and `grievance_update`.
  - `src/lib/discipline.ts` owns `disciplinary_action`. Fines go through C11 `createInvoiceLine`.
  - `src/app/(app)/grievances/actions.ts`, `src/app/(app)/discipline/actions.ts`, `src/components/grievances/grievance-ui.tsx`.
- **Grievance flow:**
  - **Raising:** any user linked to a student or staff record raises one at `/grievances/my` (category, subject, description, optional anonymous). Ticket numbers come from `numbering.grievance_no_pattern`.
  - **Anonymous:** staff pages show "Anonymous", and raiser-side audit entries carry no user or IP. `raised_by` is still stored so the raiser can follow it, so a database administrator can see who it was.
  - **Restricted categories:** categories marked `extra.restricted` in master `grievance_category` (ragging, harassment) are visible only with `grievance.case.restricted` or to the assigned handler.
  - **Desk (`/grievances`):** managers assign a handler (any active staff with a login, never the raiser), mark in progress, reply, add internal notes, resolve with a resolution, or reject with a reason.
  - **Handler:** sees and works the grievance without desk permissions, but cannot reassign or reject. Users with no desk access and nothing assigned are sent to `/grievances/my`.
  - **Raiser:** sees the thread without internal notes or assignment details. They can reply while open, accept a resolution (closed), or reopen within `grievances.reopen_window_days` of the decision, at most `grievances.max_reopens` times. A "New reply" flag clears when they open it.
  - **Email:** replies, resolutions and rejections email the raiser (template `grievance_update`) when `grievances.notify_by_email` is on. Sent at once, otherwise left queued.
- **Discipline flow:**
  - **Issue (`/discipline/new`):** search a student with an active enrollment, then choose type and category, and enter title, description and incident date (not in the future).
  - **Types:** come from master `disciplinary_action_type`. `extra.fine` needs an amount, which becomes an invoice line under the `discipline.fine_fee_head` head (no head if that head doesn't exist). `extra.suspension` needs from/to dates.
  - **Email:** the student is emailed (template `disciplinary_action_issued`) when `discipline.notify_by_email` is on.
  - **Acknowledge:** the student reads and acknowledges at `/discipline/my`, with an optional response.
  - **Withdraw:** `discipline.action.withdraw` withdraws an action with a reason. It stays on record as withdrawn, and its fine is not reversed; the page says to ask accounts.
  - **Student profile:** the "Enrollments & Alumni" tab shows a Disciplinary Record for discipline-permission holders.
- **Masters and settings:**
  - `grievance_category`: 9 values, ragging and harassment restricted.
  - `disciplinary_category`: 8 values.
  - `disciplinary_action_type`: verbal warning, written warning, guardian called, fine, suspension.
  - Settings: `grievances.reopen_window_days` (7), `grievances.max_reopens` (1), `grievances.notify_by_email` (true), `numbering.grievance_no_pattern` ("GRV-{YEAR}-{SEQ4}"), `discipline.fine_fee_head` ("Disciplinary Fine"), `discipline.notify_by_email` (true).
- **Permissions:** `grievance.case.view`, `grievance.case.manage`, `grievance.case.restricted`, `discipline.action.view`, `discipline.action.issue`, `discipline.action.withdraw`.
  - Principal gets all 6.
  - Vice-Principal gets grievance view and manage, and discipline view and issue.
  - HOD gets discipline view and issue.
  - Students and staff raise grievances through `student.self.view` / `staff.self.view`.
- **Sidebar and dashboard:**
  - The sidebar has Grievances (My Grievances / Grievance Desk) and Discipline (My Record / Disciplinary Actions). Users without desk rights get a plain link.
  - Staff with grievance permissions see an "Open grievances" count under Approvals & follow-ups.
  - Students get a "For your attention" card for actions to acknowledge and unread grievance replies.
  - Quick actions: "Raise a grievance" and "Issue disciplinary action".
  - Both new dashboard loaders and the profile section tolerate the migration not being applied yet.
- **Applied to the live DB on 19 Dec 2026:** migration 39 (by the user, as root), then a targeted seed delta: 6 permissions, 13 default role grants (Principal 6, VP 4, HOD 2) plus super, 6 settings, masters 433–435 with their values, and 2 message templates. The full seed was not run.
- **Verified live (dev server, real sessions; 82 checks).** Super Admin and Faculty user 10 used the real forms; students and the staff-24 handler ran in code. Notify settings were switched off for the HTTP part (student 34 has a real address) and restored; email queueing was checked in code and those outbox rows deleted unsent.
  - Grievances:
    - Faculty without desk rights was sent to My Grievances. A short subject was refused. A named and an anonymous (ragging) grievance got distinct GRV-2026 tickets.
    - Anonymity: the anonymous raise was audited without user or IP, and the desk showed "Anonymous", never the name.
    - Restriction: without the restricted permission the ragging case was hidden from the list and detail.
    - Assignment: assigning to the raiser was refused; assigning to staff 24 worked; Faculty posting a desk action was refused.
    - Handling: reply, internal note, start; a short resolution was refused; resolve worked. The handler could open it without permissions but not reject.
    - Raiser view: saw the "New reply" flag (cleared on opening), the reply and resolution, never the note or assignment. Reopen worked once; a second reopen was hidden and refused in code; accept closed it. Other users could neither see nor act on it.
    - Rejection: the reason was shown to the raiser, and no raiser-side audit row carried a user.
    - Email: a reply queued a `grievance_update` email with the ticket; a note queued nothing.
  - Discipline:
    - Faculty was sent to My Record ("for students") and got /403 on the issue page and form.
    - Search found enrollment 33.
    - Refused: short title, a fine on a warning, a future incident date, a suspension without dates or ending before it starts, and a fine type without an amount.
    - Issued: a warning and a 22–24/12/2026 suspension to student 34, and a ₹150.50 fine to student 33. The fine was one line on invoice 5 with no head (no "Disciplinary Fine" head exists yet). All three were audited; no email was queued while notifications were off.
    - Lists: the list, status + search filter, detail page and student profile record showed them.
    - Acknowledgement: student 34 had 2 to acknowledge and saw only their own. Student 33 could not acknowledge 34's action. The acknowledgement stored the response and timestamps; a second one was refused. Staff saw the response.
    - Withdrawal: a short reason was refused. Withdrawing the fine kept the record, said the fine stays on the invoice, removed the form, and blocked acknowledgement.
    - Email: issuing queued a `disciplinary_action_issued` email.
  - Dashboard: showed "Open grievances".
  - Every test grievance, update, action, invoice line, outbox row and audit entry was removed. Invoice 5 and its instalments and the notify settings were restored exactly.
- **Known gaps / TODO:**
  - A withdrawn fine is not reversed on the invoice.
  - There is no "Disciplinary Fine" fee head until accounts creates one.
  - Suspension dates are recorded but not enforced in attendance or access.
  - No escalation or SLA timers on grievances.
  - Student acknowledgement and raising were verified in code only, since both student logins still need a password change.

## Feedback forms (2026-12-20)

Student flow 4.4 item 7: fill feedback forms (faculty, course, clinical, hostel). Staff build and publish the forms; students fill them; results go to management and, once a form closes, to the teachers it is about.

- **Migration `database/40_feedback.sql`** (additive; the feedback tables were empty). Registered in `migrate.sh` and `run_all.sql`.
  - `feedback_form`: `batch_id`, `year_no`, `instructions`, `status` (draft / published / closed), `created_by`, `published_at/by`, `closed_at/by`, audit timestamps.
  - `feedback_question`: `sort_order`, `is_required`, `is_active` (removed questions are kept inactive).
  - `feedback_response.user_id` is now nullable (anonymous responses).
  - New `feedback_submission`: who has submitted what, one row per form / user / target (unique). This is what stops a second submission on anonymous forms.
- **Code:**
  - `src/lib/feedback-rules.ts` (pure; 8 tests).
  - `src/lib/feedback.ts` owns the four feedback tables.
  - `src/app/(app)/feedback/actions.ts`, `src/components/feedback/feedback-ui.tsx`.
  - Pages: `/feedback` (forms list + new form), `/feedback/[id]` (build, publish, close, copy, progress), `/feedback/[id]/results`, `/feedback/my`, `/feedback/my/[id]`, `/feedback/about-me`.
- **Form types and what a student rates:**
  - **Faculty:** one response per teacher of the student's courses (`offering_faculty`, active) in that batch and year.
  - **Course:** one response per course offering of the batch and academic year.
  - **Clinical:** one response per clinical area the student has an active posting in that has already started.
  - **Hostel:** one response, only for enrollments marked `is_hosteller`. No hostel module is needed.
  - **General:** one response.
- **Audience:** active enrollments in the form's academic year, optionally narrowed to a batch and a programme year. A student with nothing to rate (for example no clinical posting) is shown the form but has nothing to fill, and is counted separately in progress.
- **Building:**
  - Title, type, academic year, batch/year, dates, instructions, anonymous (ticked by default).
  - Questions are added one per line (list markers stripped), as 1–5 ratings or written answers, required or optional; up to 40. They can be reordered or removed while the form is a draft.
  - Publishing needs at least one question and a closing date that is not in the past. After publishing only the title, instructions and dates can change; questions, audience, type and anonymity are locked.
  - A form shows as "Opens later" before its opening date, "Open", "Ended" after its closing date, or "Closed" once closed by hand. "Copy as new draft" copies the questions with no dates.
- **Filling:** students see open forms and "n left" at `/feedback/my`, pick a teacher/course/ward and answer. Required ratings, 1–5 only, and a valid target are enforced; a second response for the same target is refused; closed, scheduled and out-of-audience forms are refused. After each response the student goes to the next target.
- **Anonymity:**
  - Anonymous responses store no user and only the date (midnight), not the time.
  - Submissions are not written to the audit log.
  - Written comments are listed alphabetically, not in the order given.
  - Results for a teacher, course or ward show only once it has `feedback.min_responses_to_show` responses (default 3). The overall block across all targets is shown with the same rule.
  - Staff see who is still to respond only on named forms.
  - Residual risk: someone with direct database access could match `feedback_submission` rows to responses by insertion order.
- **Results:**
  - `/feedback/[id]/results` (`feedback.result.view`): average and 1–5 distribution per rating question, and comments, overall and per target. Not available for drafts.
  - `/feedback/about-me`: teaching staff see, after a faculty or course form has ended or closed, only the blocks about themselves and the courses they teach or coordinate. Switched off by `feedback.share_results_with_faculty`.
- **Settings:** `feedback.min_responses_to_show` (3), `feedback.share_results_with_faculty` (true).
- **Permissions:** `feedback.form.view`, `feedback.form.manage`, `feedback.result.view`.
  - Principal and Vice-Principal get all 3.
  - HOD gets view and results.
  - Students fill through `student.self.view`; teachers see their own results through `staff.self.view`.
- **Sidebar and dashboard:**
  - The sidebar has Feedback, with My Feedback / About My Teaching / Feedback Forms for managers and a plain link for everyone else. Users without form permissions are sent to `/feedback/my` (students) or `/feedback/about-me` (staff).
  - The student "For your attention" card shows forms with responses still to give.
  - Quick action: "Give feedback".
  - The dashboard loader tolerates the migration not being applied yet.
- **Applied to the live DB on 20 Dec 2026:** migration 40 (by the user, as root), then a targeted seed delta: 3 permissions, 8 default role grants (Principal 3, VP 3, HOD 2) plus super, and 2 settings. The full seed was not run.
- **Verified live (dev server, real sessions; 52 checks).** Super Admin and Faculty user 10 used the real pages; students 33 and 34 filled in code (both still need a password change). A temporary hospital, clinical area and posting for enrollment 33 were created for the clinical form.
  - Building: a short title, closing before opening, publishing without questions, changing questions after publishing and a past closing date on a published form were refused. Lines with list markers were parsed; reorder and remove worked (the removed question stayed inactive). A published edit changed only title and instructions.
  - Audience: the faculty form offered both BSN101 teachers (staff 3 and 24); the course form offered offering 14; only the hosteller saw the hostel form; student 33 got the posted ward and student 34 had nothing to rate; the draft was hidden; the future form showed "Opens later". Student 33's dashboard showed 3 forms, 4 responses to give, then 0 once filled.
  - Filling: a missing required rating, a rating of 7, a teacher not on the student's courses, a scheduled form, a hostel form for a day scholar, a second response for the same teacher and a closed form were refused.
  - Anonymity: the anonymous form's 4 responses had no user and a date-only time; submissions recorded who; no audit row was written. The named form kept the user.
  - Progress: "4 of 4 responses" with the anonymous note and no names; the named form listed student 34 as still to respond.
  - Results: with minimum 3, the overall block showed (punctual 4.00, clear 3.50) and per-teacher blocks were hidden; with minimum 2, Kalvin Clarke 4.50 and Hero 2.50 showed; comments were alphabetical. Faculty got /403 on results; drafts had no results page.
  - Teachers: nothing while the form was open; after closing, Kalvin Clarke saw only their own block with comments; with sharing off they were told results are not shared.
  - Copy made a draft with 3 questions and no dates. Form changes were audited (create, publish, close, copy, questions).
  - Every test form, question, response, answer, submission, audit row and the temporary hospital/area/posting were removed, and the feedback settings were restored.
- **Known gaps / TODO:**
  - No email or notice to students when a form is published; they find it on the dashboard and sidebar.
  - No CSV/PDF export of results.
  - Students cannot edit or withdraw a response once submitted.
  - Students filling forms was verified in code only, since both student logins still need a password change.

## Scholarship self-apply (2026-12-20)

Student flow 4.5: apply for scholarships (STUDENT_SCHOLARSHIP). Fee staff open a scheme for applications; students apply with a statement, declared income and documents; reviewers approve (award), return for changes or reject.

- **Migration `database/41_scholarship_applications.sql`** (additive; both scholarship tables were empty). Registered in `migrate.sh` and `run_all.sql`.
  - `scholarship`: `accepts_applications`, `apply_from`, `apply_until`, `income_limit`, `required_documents` (one name per line).
  - `student_scholarship`: `applied_at`, `applied_by` (NULL for awards made directly from the fee account), `statement`, `family_income`, `review_note`, `reviewed_by`, `reviewed_at`, `withdrawn_at`. New status values: applied / returned / rejected / withdrawn. Approval moves the row to the existing `sanctioned`.
  - New `scholarship_application_document`: one row per uploaded file; a replaced file is kept with `is_active = 0`.
- **Code:**
  - `src/lib/scholarship-rules.ts` (pure; 14 tests).
  - `src/lib/scholarship-applications.ts` owns the application columns, statuses and the documents table. Awards stay with billing.
  - `src/lib/billing.ts`: `awardStudentScholarship` now wraps a new `awardStudentScholarshipTx`, so approval and award share one transaction. `getStudentFeeAccount` leaves out applications that are not awards (applied / returned / rejected / withdrawn).
  - `src/app/(app)/fees/scholarship-actions.ts`, `src/components/fees/scholarship-ui.tsx`.
  - Pages: `/fees/scholarships/[id]` (application settings), `/fees/scholarships/applications`, `/fees/scholarships/applications/[id]`, `/fees/my/scholarships`, `/fees/my/scholarships/[id]`.
- **Opening a scheme:** `fees.scholarship.edit` holders tick "Students can apply" and set a last date (required, not in the past), an optional first date, an optional annual family income limit, and up to 10 required documents (list markers and duplicates dropped). Only active schemes can be opened. Changes are audited.
- **Applying:**
  - Students see schemes that are open or opening later, and any scheme they already have a row for. One application per scheme per enrollment (year).
  - The application needs a statement (20–2000 characters), income when the scheme has a limit (not above it), and a PDF/PNG/JPG/WEBP file of up to 5 MB for each required document, plus one optional "Other supporting document". Files are checked before any is stored.
  - A pending application is stored with `applied_to_invoice = 0` and ₹0, so billing ignores it.
  - Students can withdraw while submitted or returned, and apply again after withdrawing while the window is open. A rejected application is final for that year; an awarded or revoked one cannot be applied for again.
  - A returned application can be resubmitted even after the last date. Only replaced documents need a new upload, and the first application date is kept.
- **Reviewing (`fees.scholarship.review`):**
  - The list shows the oldest first, with status tabs, a scheme filter and name/admission/roll search. The detail page shows the statement, income against the limit, current documents and earlier versions, the invoice, and other awards that year.
  - **Approve:** the amount defaults to the scheme amount (fixed, or a percentage of the invoice total), can be changed, must be above zero and not above the invoice total, and needs a fee invoice. It runs the C11 award, which adds the credit line and rebalances installments.
  - **Return** needs a note on what to change; **Not approve** needs a reason. Only a submitted application can be decided.
  - The student is emailed with each decision (template `scholarship_application_update`) when `scholarships.notify_by_email` is on. Sent at once, otherwise left queued.
- **Documents:** stored in a new `scholarship-docs` folder that only record links can open: the applicant and `fees.scholarship.review` holders. Scheme viewers and billing viewers cannot.
- **Settings and permissions:** `scholarships.notify_by_email` (true). New `fees.scholarship.review`, which comes with the fees set: Principal, Vice-Principal and Accountant.
- **Sidebar and dashboard:**
  - Fees has "Scholarships" for students and "Scholarship Applications" for reviewers. The scheme list links each scheme to its settings, and My Fees has an "Apply for a scholarship" button.
  - Reviewers see a "Scholarship applications" count under Approvals & follow-ups.
  - Students see returned applications in "For your attention".
  - Quick action: "Scholarships".
  - The dashboard loaders tolerate the migration not being applied yet.
- **Applied to the live DB on 20 Dec 2026:** migration 41 (by the user, as root), then a targeted seed delta: 1 permission, 3 default role grants plus super, 1 setting, 1 template. The full seed was not run.
- **Verified live (dev server, real sessions; 71 checks).** Super Admin and Faculty user 10 used the real pages; students 33 and 34 applied in code (both still need a password change). Notifications were off for the HTTP part.
  - Settings: opening without a last date, a last date before the first, a zero limit, a past last date, and opening an inactive scheme were refused; Faculty got /403. A valid save stored the dates, ₹2,50,000 limit and 2 documents, and was audited.
  - Student view: open and opening-later schemes listed, closed and inactive ones hidden; the opening-later scheme could not be applied for.
  - Applying: a short statement, missing income, income above the limit, a missing document, a wrong file type, an unknown document name, an opening-later scheme and a closed scheme were refused, with no files recorded. A valid application stored 3 documents with the scheme's spelling, left invoice 5 untouched, stayed off the fee account and was audited as the student. Applying twice was refused. Withdraw and apply again worked.
  - Documents: Super Admin and the applicant opened the file; the other student and Faculty got 404. Reviewers could read it; scheme or billing viewers alone could not.
  - Review: the list, scheme filter, search, dashboard count and detail (statement, income, documents, invoice, suggested ₹5,000) were correct. Returning without a note and Faculty reviewing were refused. Return stored the note; the student's dashboard showed 1 returned; a second decision was refused. Resubmission after the window closed kept the first date and the earlier certificate as a past version.
  - Approval: amounts above the invoice and zero were refused. ₹5,000 was awarded, with a −5,000 credit line and the invoice discount up by 5,000. Apply, return, resubmit, award and approve were audited. The fee account listed it, and the student saw "Awarded" and could not apply again.
  - Approving student 34 (no invoice) was refused. A rejection without a reason was refused; with one, student 34 could neither apply again nor withdraw.
  - With notifications on, returning queued the email with the note (deleted unsent).
  - Revoking the award told the student to contact accounts; the list counts and dashboard returned to 0.
  - Every test scheme, application, document row, uploaded file, invoice line, outbox row and audit entry was removed. Invoice 5, its lines and installments, and the setting were restored exactly.
- **Known gaps / TODO:**
  - Students are not notified when a scheme opens.
  - There is no programme, year or hosteller eligibility filter on a scheme; the reviewer judges eligibility from the criteria text.
  - Declared income is not verified automatically; the reviewer checks the certificate.
  - Disbursement from external providers (government schemes paid to the student) is not tracked separately from the invoice credit.
  - Students applying was verified in code only, since both student logins still need a password change.

## Add-on training & internship (2026-12-20)

Student flow 4.5 "register for add-on training (TRAINING_ENROLLMENT)" and the final-year INTERNSHIP. Placement drives, PLACEMENT_APPLICATION and ALUMNI stay out of scope (PROJECT_CONTEXT).

- **Migration `database/42_training_internship.sql`** (additive; three new tables). Registered in `migrate.sh` and `run_all.sql`.
  - `training_program`: title, category (master `training_category`), provider, trainer, venue, schedule, dates, total hours, seats (0 = no limit), fee (0 = free), optional programme and minimum year, last date to register, certificate flag. Status draft / open / closed / completed / cancelled.
  - `training_enrollment`: one row per student per programme. Status registered / waitlisted / cancelled (by the student) / withdrawn (by staff, or the programme was cancelled) / completed / not_completed. Holds `invoice_line_id` for the fee, `fee_reversal_concession_id` for a reversal, and the certificate number (unique).
  - `internship`: one row per enrollment (unique). Internship course (`curriculum_course`), period, required hours, mentor, status active / completed / discontinued, extension count and reason, performance (master `internship_performance`), certificate number (unique).
- **Code:**
  - Pure rules: `src/lib/training-rules.ts` and `src/lib/internship-rules.ts` (16 tests in `training-rules.test.ts`).
  - `src/lib/training.ts` owns the two training tables; `src/lib/internships.ts` owns `internship`.
  - `src/lib/billing.ts`: `addStudentConcession` now wraps a new `addStudentConcessionTx`, so a fee reversal shares the training transaction.
  - `src/lib/db-errors.ts`: `isDuplicate`, `isForeignKeyError` and `isInUse` now look through a wrapped `cause`, as `isPendingMigration` already did. Drizzle wraps mysql2 errors, so before this a duplicate caught from a Drizzle query was rethrown as a 500 (found by the live test; new `db-errors.test.ts`, 2 tests). This also fixes the same latent problem in the other modules that use these helpers.
  - Actions: `src/app/(app)/training/actions.ts`, `src/app/(app)/internships/actions.ts`. UI: `src/components/training/training-ui.tsx`.
  - Pages: `/training`, `/training/[id]`, `/training/my`, `/training/my/[id]`, `/training/certificate/[id]`, `/internships`, `/internships/new`, `/internships/[id]`, `/internships/my`, `/internships/[id]/certificate`.
- **Training programmes (`training.program.manage`):**
  - Created as a draft (start not in the past; registration closes on or before the start; hours, seats and fee range-checked). Publishing opens registration; close and reopen are available; every change is audited.
  - Once published, only title, description, trainer, venue, schedule, seats and the last date to register can change. Seats cannot drop below those taken; raising them moves waitlisted students in.
  - Cancelling needs a reason (shown to students). Every registered or waitlisted student becomes withdrawn and any fee is reversed.
  - Outcomes (completed / not completed, with an optional note) can be recorded once the programme has started. Completed students get a certificate numbered by `numbering.training_certificate_pattern` (TRN-{YEAR}-{SEQ4}) when the programme gives one. The programme can be marked completed after its end date once every registered student has an outcome; leftover waitlisted students are cancelled.
- **Students (`student.self.view`):**
  - "My Training" lists open programmes they are eligible for (programme and minimum year) and their own programmes. Ineligible ones explain why.
  - Registering takes a seat or joins the waiting list, which promotes automatically in order while the programme has not started. A cancelled registration can register again; a withdrawn, completed or not-completed one cannot.
  - Students can cancel before the start.
- **Fees (one billing flow):**
  - A paid registration adds one C11 invoice line through `createInvoiceLine` ("Training fee: <title>", head from `training.fee_head`, none when that head does not exist).
  - A cancel or removal before the start reverses the fee as a C11 concession (minus line) when `training.reverse_fee_on_cancel` is on. A cancelled programme always reverses. Nothing is deleted.
- **Internship (`internship.record.manage`):**
  - "Add interns": choose a curriculum course that has internship hours, then tick active students whose programme and year match it. Required hours default to the course's internship hours. Duplicates and mismatched students are skipped with a reason.
  - Hours done are read from C16 duty attendance on rotations for that course, never copied. The detail page shows progress and postings; students see the same under "My Internship".
  - Staff can edit the start date, hours, mentor and remarks while active, and extend the end date (later date, reason of at least 10 characters). Discontinuing needs a reason.
  - Completing needs all hours done and a performance rating, and issues a certificate numbered by `numbering.internship_certificate_pattern` (INT-{YEAR}-{SEQ4}).
- **Certificates:** printable pages for the student who owns them and for staff with the module's view rights; everyone else gets 404.
- **Permissions:** `training.program.view`, `training.program.manage`, `internship.record.view`, `internship.record.manage`. Principal and Vice-Principal get all four. HOD gets training view and internship view and manage. Clinical Instructor gets internship view. Accountant and Office Staff get training view.
- **Sidebar and dashboard:** a "Training & Internship" section (My Training and My Internship for students; Training Programmes and Internships for staff with the rights). Quick actions: "Add-on training" for students, "Internships" for internship managers.
- **Applied to the live DB on 20 Dec 2026:** migration 42 (by the user, as root), then a targeted seed delta: 4 permissions, 14 default role grants plus super, 2 masters (6 categories and 4 performance ratings), 4 settings. The full seed was not run.
- **Verified live (dev server, real sessions; 82 checks).** Super Admin and Faculty user 10 used the real pages; students 33 and 34 acted in code (both still need a password change). Only student 33 joined paid programmes; student 34 joined free ones, and still has no invoice.
  - Access: Faculty got /403 on both modules and when posting a real create action.
  - Creating: a past start and a last registration date after the start were refused. Drafts were hidden from students; publishing twice was refused.
  - Eligibility: the open list showed eligible programmes only; registering for a GNM-only programme and a year-3 programme was refused with the reason.
  - Fees: registration added a ₹500 line to invoice 5 with the registration as reference. Cancelling before the start reversed it with a −₹500 concession line, keeping the original line. Re-registering charged a fresh fee. Removal by the office needed a reason and reversed the fee, and the student could not re-register. Cancelling a programme needed a reason, withdrew the student and reversed 1 fee.
  - Seats: with 1 seat, the second student was waitlisted at position 1 and moved in when the first cancelled. Re-registering then waitlisted, raising seats to 2 promoted, and lowering below those taken was refused.
  - Outcomes: refused before the start. After the dates were moved into the past, the student could not cancel, completion was refused while an outcome was pending, a completed outcome issued TRN-2026-0001, not completed issued none, and the programme completed. The certificate printed for Super Admin and was 404 for Faculty and for the not-completed registration.
  - Internship: year-4 B.Sc students (enrollments 33 and 34, temporarily set to year 4) appeared for BSN404 and not for GNM305. Faculty could not add interns; end before start was refused. Two records were added with hours and mentor; adding one again was skipped.
  - With a temporary hospital, area, BSN404 rotation, posting and 6 h duty, the record showed 6 of 12 h, the posting, and the list search. Details saved; an extension to an earlier date was refused and a valid one stored count 1. Completion was refused with 6 h missing, then (after 6 more hours) without a rating, then issued INT-2026-0001 rated "Very good". A completed record could not be edited. The student saw it; the certificate printed with the institution name for Super Admin and was 404 for Faculty and for an active record.
  - Discontinuing needed a reason and then worked; the student saw it with the reason.
  - Every action was audited and no message was queued.
  - Every test programme, registration, internship, clinical fixture, concession, invoice line and audit entry was removed. Invoice 5 (row, lines, installments) and enrollments 33 and 34 were restored exactly.
- **Known gaps / TODO:**
  - No email or notice when a programme opens, a waitlisted student gets a seat, or a programme is cancelled.
  - No attendance per training session; the outcome is recorded once per student.
  - The internship mentor is recorded but has no mentor-only view; duty is still marked through C16 clinical attendance.
  - Placement drives, applications and alumni are out of scope.

## Faculty: teachers act only on their own classes (2026-12-20)

Faculty flow audit, item 1. Before this, any holder of the attendance or assignments permissions could act on every course in the college: take or archive attendance, plan and mark lessons, upload materials, create and deactivate assignments, and grade submissions.

- **Tables created / changed:** none. Two permission rows and role grants only (below).
- **Rule:** a teacher may act on a course offering they coordinate or are active `offering_faculty` on. For attendance only, they may also act on a timetable slot they are the slot teacher of, or the `assigned`/`accepted` substitute for on that date. Holders of the "any" permission (and Super Admin) may act on every offering.
- **Code:**
  - `src/lib/teaching-access-rules.ts` (pure; 11 tests in `__tests__/teaching-access-rules.test.ts`): `decideTeachingAccess`, `staffCoversSlot`, `scopeIncludes`, `findEnrollmentsOutsideRoster`, `COVERING_SUBSTITUTION_STATUSES`.
  - `src/lib/teaching-access.ts`: `getTeachingScope(actor, anyPermission)`, `listTaughtOfferingIds(staffId)`, `canTakeAttendanceFor(actor, { offeringId, slotId?, sessionDate })`, `canManageOfferingTeaching(actor, offeringId)`, constants `ATTENDANCE_TAKE_ANY`, `TEACHING_MANAGE_ANY`.
- **Enforced in server actions:**
  - `saveAttendanceAction`: the class is resolved from the database (existing register, the register a slot and date would reuse, or a new one). A slot paired with a different offering is refused; a section outside the offering's batch is refused; every enrollment must be on the class roster (or already in the register).
  - `deactivateAttendanceSessionAction`: checked against the register's own class.
  - `saveLessonPlan`, `markLessonDelivered`, `toggleLessonPlanActive`, `uploadStudyMaterial`, `toggleStudyMaterialActive`, `createAssignment`, `toggleAssignmentActive`, `gradeAssignmentSubmission`: checked against the offering of the row being changed, never the one the form sent. A plan id from another offering is refused.
  - `saveLessonPlan` no longer trusts `staffId` from the form: only `assignments.offering.manage_any` holders pick the teacher; others record as themselves, and an existing plan keeps its teacher.
- **Pages:**
  - `/attendance/take`: a roster for a class the user may not take shows "Not Your Class". The all-classes list follows `attendance.session.take_any` (was `attendance.report.view`, which Faculty hold). The ad-hoc launcher lists only the user's offerings.
  - `/attendance/sessions`: "Take Now" and archive show only on the user's classes.
  - `/assignments/lessons`, `/materials`, `/tasks`: viewing is unchanged (HOD progress still sees all); create forms list only the user's offerings; edit, deactivate and grade controls show only on them. The lesson "Faculty" picker shows only for `manage_any` holders.
- **Permission codes:** `attendance.session.take_any`, `assignments.offering.manage_any` (in `ATTENDANCE_PERMISSIONS` / `ASSIGNMENTS_PERMISSIONS`, so Principal and Vice-Principal get both by default; HOD gets both; Faculty and Clinical Instructor get neither).
- **Applied to the live DB on 20 Dec 2026:** permission rows #11144 (`take_any`) and #11141 (`manage_any`) via `syncPermissionsToDb`; grants to Principal (#2), Vice-Principal (#37) and HOD (#38), each only where the role still held `attendance.session.take` / `assignments.lesson.edit`. The full seed was not run.
- **Verified live (dev server, signed session for Faculty user 10; 20 checks):** own class passes and reaches the roster check; own slot paired with another offering refused; with user 10 temporarily removed from offering 14: roster page shows "Not Your Class", slot and ad-hoc saves refused, createAssignment / saveLessonPlan (with a `staffId` override) / markLessonDelivered refused, pages offer no create targets or plan form; as temporary accepted substitute for slot 8 on 16/12: allowed for that slot and date only, refused on another date, another slot, or once declined. HOD user 55 (no staff record) keeps access through the new grants. No rows were created; `offering_faculty` and `substitution` were restored exactly. `tsc`, lint, `npm test` (283/283) and `next build` pass.
- **Decisions:** viewing stays open to view-permission holders; only writes are scoped. Clinical Instructors now need to be on an offering's faculty (or the slot teacher / substitute) to take its attendance.
- **Known gaps / TODO:**
  - `hours.record.edit` (manual hours) is still not scoped to the teacher's courses.
  - Department scoping for HOD (any course vs own department) is not applied; HOD acts on every course.
  - Audit correction: faculty can already lock a register on save ("lock now" on the take page); only unlocking needs `attendance.session.edit_locked`.

## Staff: self-service qualifications and council registration, verified by the office (2026-12-20)

Faculty flow audit, item 2 ("keep qualifications updated for council inspection"). Before this, only the office could add qualifications; staff saw them read-only.

- **Migration `database/43_staff_self_qualifications.sql`** (additive; registered in `migrate.sh` and `run_all.sql`; mirrored in `src/db/schema.ts` and `src/db/relations.ts`):
  - `faculty_qualification`: `verification_status` (pending / verified / rejected, default pending), `verified_by` (FK→`user_account`), `verified_at`, `rejection_reason`, index on (status, is_active). Existing rows were set to verified (the office entered them).
  - New `faculty_profile_request(request_id, staff_id, field_code, current_value, proposed_value, proof_file_url, note, status [pending/approved/rejected/withdrawn], requested_by, decided_by, decided_at, decision_note, audit columns)`. Only `field_code = 'council_faculty_reg_no'` is used.
- **Code:**
  - `src/lib/staff-qualification-rules.ts` (pure; 9 tests): `validateQualificationInput`, `canOwnerRemoveQualification`, `checkDecision` (pending only; nobody decides their own), `validateRejectionReason`, `validateCouncilRegNo`, `PROFILE_REQUEST_FIELDS`.
  - `src/lib/staff-qualifications.ts`: `listPendingVerifications()`, `countPendingVerifications()`, `getMyQualificationData(staffId)`.
  - `src/app/(app)/staff/qualification-actions.ts`: staff `addMyQualification`, `removeMyQualification`, `requestCouncilRegChange`, `withdrawMyProfileRequest` (`staff.self.view`); office `decideQualification`, `decideProfileRequest` (`staff.profile.edit`). Decisions update only rows still pending, so a double click or race decides nothing twice. Approval upserts `faculty_profile.council_faculty_reg_no` in the same transaction.
  - File access: new link kind `staff_profile_request` (proof files live in `qualifications/`), so the owner and staff-profile readers can open them.
- **Flow:**
  - Staff (`/staff/my-profile`): add a qualification (degree, university, year 1950–this year, certificate required) → "Waiting for office"; remove it until verified; a rejection shows the reason. Propose a new council registration number with the registration certificate; one pending at a time; withdrawable. Specialization and experience stay office-only.
  - Office (`/staff/verifications`, sidebar "Verifications" and a Staff hub card with the count): verify or reject (reason ≥ 5 characters) each qualification; approve or reject registration changes, seeing current → proposed with the certificate. Their own items show "another office member must decide".
  - `/staff/directory/[id]`: each qualification shows Verified, Waiting for verification (links to the queue) or Rejected.
- **Fixes to the office path (`staff/actions.ts`):** `addQualification` no longer accepts a `fileUrl` from the form (it could attach someone else's file), validates the year, and marks entries verified by the office user. `toggleQualificationActive` refuses a qualification that is not that staff member's.
- **Permissions:** none new. Staff use `staff.self.view`; the office uses `staff.profile.edit`.
- **Applied to the live DB on 20 Dec 2026:** migration 43 (by the user, as root). No seed changes.
- **Verified live (dev server, signed sessions: Faculty user 10, Super Admin user 1; 34 checks):** missing certificate, future year and an HTML upload refused; valid add stored pending with tidied degree; teacher opens own certificate, cannot open the queue, verify, or remove another's entry; office lists, opens, rejects (short reason refused), cannot decide twice; teacher sees the reason and removes it; a verified entry cannot be removed by the teacher and shows "Verified by admin"; office-added entry verified at once with the typed `fileUrl` ignored; deactivate with the wrong staff id refused; council number: same-as-current, bad characters, missing proof and a second pending request refused; withdraw works; approval updated the profile and recorded the decider; every step audited. All test rows, audit entries and 4 uploaded files were removed and the profile restored exactly. `tsc`, lint, `npm test` (292/292) and `next build` pass.
- **Known gaps / TODO:**
  - No email to the staff member when the office decides; they see it on their profile.
  - "Cannot verify your own" was checked in unit tests only (the office test user has no staff record).
  - Council registration validity / renewal date is not stored.
  - There is no council inspection report yet to list verified qualifications.

## Student leave: each approver sees and decides only their own batches (2026-12-20)

Faculty flow audit, item 3 ("approve student leave for my batch"). Before this, every Faculty, Clinical Instructor and HOD saw every student leave request in the college, and when a batch had no Coordinator any of them could approve it. Any approver could also cancel any request, including approved ones.

- **Rule** (`src/lib/student-leave-access-rules.ts`, pure; 13 tests):
  - The batch Coordinator takes the first decision. If the batch has no Coordinator, the head of the programme's department (`department.head_user_id`) takes it instead. A department head cannot overrule an assigned Coordinator.
  - The second step (leaves over the threshold, `coordinator_approved`) stays Principal level only.
  - Queue: an approver sees requests from batches they coordinate, plus every batch of a department they head. Principal level, super admins and holders of the new `student.leave.view_all` see everything.
  - Cancel: the student, `student.leave.cancel` holders (office), Principal level, or the batch's Coordinator / department head (when no Coordinator).
- **Code:** `src/lib/student-leave-access.ts` (`getLeaveActor(session)` + re-exports). `students/leave-actions.ts`: `decideStudentLeave` uses `checkLeaveDecision`; the status update now only applies if the request is still in the status that was read, so two people deciding at once cannot both land (the loser gets "Someone else decided this leave request first"); `cancelStudentLeave` uses `canCancelLeaveRequest`. `students/leave/page.tsx`: the queue, the decide/cancel buttons and the ledger preview's student list follow the same rule; a scoped user is told "Showing only batches you coordinate or departments you head."
- **Permission:** new `student.leave.view_all` ("See every batch's student leave requests"). Default grants: Principal, Vice-Principal, Office Staff.
- **Applied to the live DB on 20 Dec 2026:** permission row #11301 granted to Principal (#2), Vice-Principal (#37), Office Staff (#42) (targeted seed delta; super is synced automatically).
- **Verified live (dev server, signed sessions: Faculty user 10 / staff 3, HOD user 55 as head of department 6, Super Admin user 1; 22 checks):** with no Coordinator the teacher does not see the request, the ledger preview or buttons, and cannot decide or cancel; the department head sees and approves it; deciding twice is refused. With another teacher as Coordinator, the teacher still cannot see or decide it and the department head sees it but cannot decide. With the teacher as Coordinator: sees the batch, rejects, sends a long leave on to the Principal, cannot give the Principal's approval, cancels. Two simultaneous decisions: exactly one lands with one audit row. No messages queued, no leave balances changed (test student has no email, requests had no leave type). The 5 test requests and their audit rows were removed, batch 35's Coordinator restored to none and the HOD's must-change-password flag restored. `tsc`, lint, `npm test` (305/305) and `next build` pass.
- **Known gaps / TODO:**
  - Batch 35 (the only batch) has no Coordinator, so today only the department head and Principal level can decide its leaves. Assign a Coordinator on the batch to hand this to them.
  - Leave documents are still readable by anyone with `student.leave.view` who has the link (file names are random).
  - A department head without a staff record is recorded as the decider by user only (`approved_by` staff id is empty).

## Exams: invigilation duty — exam cell assigns, staff see their duties (2026-12-20)

Faculty flow audit, item 4. The `invigilation_duty` table existed since 07 but nothing used it.

- **Migration `database/44_invigilation_duty.sql`** (additive; registered in `migrate.sh` and `run_all.sql`; mirrored in `src/db/schema.ts`): `invigilation_duty` gets `is_active`, `created_at`, `updated_at`, `created_by`, `updated_by` (FKs → `user_account`) and an index on (staff_id, is_active). Roles stored: `invigilator` | `chief` | `relief`.
- **Rules** (`src/lib/invigilation-rules.ts`, pure; 9 tests):
  - Blocks: exam not scheduled/ongoing; paper removed; paper missing date, start time or duration; staff not active; already on duty for a paper (any exam that is not cancelled) whose time overlaps (back-to-back is fine); approved full-day leave that day.
  - Warnings only (the exam cell decides): teaches the course being examined (offering faculty or course coordinator); approved half-day leave; leave request pending / HOD-approved for that day.
  - Removing a duty: only while the exam is scheduled/ongoing.
- **Code:** `src/lib/invigilation.ts` — `getExamInvigilation(examId, status)`, `assignDuty` (locks the paper and the staff row, so two assignments of one person run one after the other; re-assigning reactivates the row; same person + new role = role change), `removeDuty` (sets inactive), `getMyDuties(staffId)`. Actions in `src/app/(app)/exams/invigilation-actions.ts` (`exams.exam.manage`). All changes audited (`exams.invigilation.assign` / `.role` / `.remove`).
- **Screens:**
  - `/exams/[id]/invigilation` (new "Invigilation" tab): per paper, who is on duty with role, red flags (a clash or approved leave that appeared after assigning, e.g. the paper was moved) and amber warnings; exam cell can change role, take off duty, and pick staff (blocked people are disabled with the reason; teaching staff listed first; count of duties in this exam shown). Side panel: duties per person. Teachers and other exam viewers see it read-only.
  - `/exams/duties` "My Invigilation" (`staff.self.view`): upcoming (soonest first) and past duties with date, time, paper, room, role, co-invigilators, and notes ("You teach this course", leave that day). Duties on removed papers or cancelled exams are not shown.
  - Sidebar: Exams → My Invigilation for every staff login; the Exams menu now also appears for staff with only `staff.self.view`, and `/exams` sends them to `/exams/duties` (students still go to `/exams/my`).
- **Permissions:** none new.
- **Applied to the live DB on 20 Dec 2026:** migration 44 (by the user, as root).
- **Verified live (dev server, signed sessions: Faculty user 10 / staff 3, Super Admin user 1; fixtures: 2 exams, 6 papers on offering 14, 2 staff leaves; 26 checks):** teacher sees the tab read-only and cannot assign; two simultaneous assignments of one person to overlapping papers → exactly one lands; overlap in the same exam and in another exam refused; back-to-back allowed; unscheduled paper refused; approved leave refused, pending leave allowed; duplicate and unknown role refused; role change works; page shows warnings, disabled options and counts; My Invigilation shows times, co-invigilator and notes; take off duty keeps the row and hides it from the teacher; double removal refused; re-assign reactivates the same row; moving a paper onto another duty's time flags both duties; published exam blocks add and remove; cancelled exams and removed papers drop off the teacher's page; audit rows written. All fixtures, duties and audit rows removed (tables back to 0 rows). `tsc`, lint, `npm test` (314/314) and `next build` pass.
- **Known gaps / TODO:**
  - No email/notification to the staff member when put on or taken off duty; they see it on My Invigilation.
  - No printable duty chart / room-wise roster yet.
  - Moving a paper's time does not warn at save time; the clash shows as a red flag on the Invigilation tab.
  - Non-teaching staff could not be live-tested (no such staff on this install).

## Exams: re-evaluation requests reach the paper's teacher for review (2026-12-20)

Faculty flow audit, item 5. Before this, a student's re-evaluation request went only to the exam cell (`exams.reevaluation.manage`), which entered the revised marks itself; the teacher of the paper never saw it.

- **Migration `database/45_reevaluation_teacher_review.sql`** (additive; registered in `migrate.sh` and `run_all.sql`; mirrored in `src/db/schema.ts`): `reevaluation_request.review_marks`, `review_remarks` (≤500), `review_staff_id` (FK→`staff`), `reviewed_at`, index on `review_staff_id`. `status` values are unchanged: a request stays `pending` until the exam cell decides.
- **Rule** `checkTeacherReview` in `src/lib/exam-rules.ts` (4 tests): only a teacher of the paper (active offering faculty or course coordinator, same test as mark entry); only while pending; marks validated like the final decision (0..max, 2 decimals); a note of ≥5 characters is required when the marks differ from the original.
- **Code (`src/lib/exams.ts`):** `submitReevaluationReview` (locks the request; can be revised until decided; audited `exams.reevaluation.review`), `countAwaitingTeacherReview(offeringIds)`, `listReevaluations(status, { offeringIds })`; `ReevaluationRow` now carries the review (marks, note, reviewer name, time). Action `submitReevaluationReviewAction` (`exams.mark.enter`). `decideReevaluation` is unchanged: only the exam cell's decision changes marks and recomputes the result.
- **Screens:**
  - `/exams/reevaluation` now opens for `exams.mark.enter` too. Teachers see "Re-evaluation requests on my papers" (only offerings they teach) with a marks + note form ("Send review" / "Update review") and, after the decision, their review next to the outcome. The exam cell sees each request's teacher review (marks, name, time, note) or "Waiting for the teacher's review", and the final-marks box is prefilled with the teacher's marks. The exam cell can still decide without a review.
  - `/exams/marks` (My Papers): banner "N re-evaluation requests on your papers are waiting for your review →".
  - Sidebar: Exams → Re-evaluation also shown for `exams.mark.enter`.
- **Permissions:** none new.
- **Applied to the live DB on 20 Dec 2026:** migration 45 (by the user, as root).
- **Verified live (dev server, signed sessions: Faculty user 10 / staff 3, Super Admin user 1; fixtures: a published final exam, one paper on offering 14, marks and requests for enrollments 33 and 34; 17 checks):** teacher sees the request and the My Papers reminder; changed marks without a note and marks above the maximum refused; review saved with the request still pending and the mark untouched; review revisable; teacher cannot make the final decision; exam cell sees the review, reviewer, note, the prefilled marks and "waiting" on the other request; a teacher taken off the course no longer sees or can review it; exam cell decision revises the mark; review locked after the decision; unchanged marks need no note; reminder clears; teacher sees the outcome; audit rows written. All fixtures, results, audit rows removed and the course assignment restored. `tsc`, lint, `npm test` (318/318) and `next build` pass.
- **Known gaps / TODO:**
  - No email to the teacher when a request arrives; they see it on My Papers and the Re-evaluation page.
  - The student's page shows the request as pending until the exam cell decides (the teacher's proposed marks are not shown to students).
  - Colleges that want a *different* examiner to re-evaluate (not the paper's own teacher) have no way to assign one yet; the exam cell can decide directly instead.

## Discipline: teachers refer students from the attendance shortage list (2026-12-20)

Faculty flow audit, item 6. The shortage list had no path into discipline, and teachers (Faculty, Clinical Instructor) cannot issue disciplinary actions. Decision: teachers **refer**; HOD / Vice-Principal / Principal (`discipline.action.issue`) still issue, since actions can carry fines and suspensions.

- **Migration `database/46_discipline_referral.sql`** (additive; registered in `migrate.sh` and `run_all.sql`; mirrored in `src/db/schema.ts`; value added to `src/lib/c1-defaults.ts`): new table `discipline_referral(referral_id, enrollment_id, category_id, source ['attendance_shortage'], title, details, note, suggested_type_id, status [open/actioned/closed/withdrawn], referred_by, referred_by_staff, decided_by, decided_at, decision_note, action_id → disciplinary_action, created_at, updated_at)`; new `disciplinary_category` value `attendance_shortage` "Attendance shortage".
- **Rules** (`src/lib/discipline-referral-rules.ts`, pure; 7 tests): who may refer (teaches one of the student's short subjects, or coordinates the batch); referral title/text built from the shortage figures; note ≤ 1000; moves only from `open` — withdraw by the referrer, issue/close by issuers, close needs a reason ≥ 5.
- **Code:** `src/lib/discipline-referral.ts` — `getShortageSnapshot` (same numbers as the shortage list), `getReferScope`/`mayRefer`, `createShortageReferral` (server builds the figures; refuses students with no shortage; one open referral per student, serialised by locking the enrollment row), `closeReferral` (close / withdraw), `listReferrals`, `getReferral`, `countOpenReferrals`, `latestReferralsFor`. `issueDisciplinaryAction` takes an optional `referralId`: it must be open and for the same student, and is marked `actioned` with the new action id in the same transaction. Actions `referForShortageAction`, `closeReferralAction` in `discipline/actions.ts`. All steps audited (`discipline.referral.create/actioned/closed/withdrawn`).
- **Screens:**
  - `/attendance/shortage`: each short student's row shows "Refer to HOD / Principal →" (teacher of a short subject or batch coordinator), "Issue disciplinary action →" (issuers; opens the issue form filled in from the figures), or "Referred (#n) · waiting" when a referral is open; the last outcome is shown under the refer link.
  - `/discipline/referrals/new?enrollment=` — figures, optional suggested action and note.
  - `/discipline/referrals` — issuers: all referrals (default "Waiting") with "Issue action" and "Close without action"; teachers: "My referrals" with outcomes and Withdraw. Sidebar Discipline → Referrals for issuers; banner on `/discipline` with the waiting count.
  - `/discipline/new?referral=` fills in category, suggested type, title and description (figures + teacher's note); `/discipline/new?enrollment=&from=shortage` fills in from the figures.
  - Students never see referrals, only an issued action.
- **Permissions:** none new. Referring uses `attendance.report.view` / `attendance.warning.send` (who can open the shortage list) plus the teaching/coordinator check.
- **Applied to the live DB on 20 Dec 2026:** migration 46 (by the user, as root; the first attempt did not reach the database, the second did).
- **Verified live (dev server, signed sessions: Faculty user 10 / staff 3, HOD user 55, Super Admin user 1; fixtures: 4 theory sessions on offering 14 with enrollment 33 absent; 27 checks):** teacher sees "Refer" only on the short student; form shows the figures; a student without shortage is refused with that reason; a teacher not teaching the subject is refused but the batch coordinator may refer; referral saved open with figures, category and suggestion; duplicate refused; list shows "Referred"; teacher cannot close; HOD banner and queue; closing needs a reason; issue form filled from the referral; issuing marks it actioned with the action linked; actioned referral cannot be withdrawn or issued again; teacher sees the outcome; withdraw only by the referrer; HOD close keeps the reason; issuers see "Issue disciplinary action" on the list with the form filled in from the figures; no messages queued; audit rows written. All fixtures, referrals, actions and audit rows removed; batch coordinator, course assignment and the HOD's must-change-password flag restored. `tsc`, lint, `npm test` (325/325) and `next build` pass. The live run first exposed that a teacher referring a non-short student got the "you can refer only…" message; the shortage check now runs first.
- **Known gaps / TODO:**
  - No email to the HOD / Principal when a referral arrives; they see the Discipline banner and the Referrals queue.
  - Referrals only come from attendance shortage; there is no general "refer a student" form yet.
  - The shortage list itself is not limited to a teacher's own classes (anyone with `attendance.report.view` sees every batch); only the refer link is limited.

## C16: Clinical hours block hall tickets; posting sign-off (2026-12-20)

Clinical instructor flow audit, step 8 and the hours rule. Before this, a student with a clinical hours shortage still got a hall ticket (only C8 attendance and dues were checked), and a posting could not be signed off: "Completed" on the rotations list only meant the end date had passed.

- **Migration:** none. `clinical_posting.status` (VARCHAR 30) gains the value `completed`. Who signed off, when, and any override reason live in `audit_log` (`clinical.posting.complete`, `clinical.posting.complete_override`, `clinical.posting.reopen`; entity `clinical_posting`).
- **Rules (`lib/clinical-training-rules.ts`, tested):**
  - `POSTING_STATUSES` (active, completed, withdrawn, cancelled); `OCCUPYING_POSTING_STATUSES` / `isOccupyingPosting`: a completed posting still holds the student's dates and a ward seat (clash and capacity checks, roster counts, docbook area rows, log-book totals, clinical feedback targets).
  - `postingCompletionCheck`: blocker if not active or before the posting's last day; shortfalls for duty hours below required (exact hours from attendance, not the rounded `hours_completed` column) and for each procedure whose verified, counting-level entries are below `procedure_master.required_count`.
  - `laterPostingForCourse`: a course's procedure counts are checked only at the student's **last** posting for that course (e.g. BSN304 antenatal ward then labour room). Earlier postings are signed off on hours alone and say where the counts will be checked. Rotations with no course have no procedure check.
  - `clinicalHoursShortages`: per course, over active/completed postings that ended before the cutoff. A completed posting counts as fully done (including an override). Each posting counts at most its required hours, so extra hours in one ward do not cover another. Short when obtained / required is below the minimum percentage (floored to 0.1%).
  - `exam-rules.ts`: `hallTicketBlockReasons` takes optional `blockOnClinicalHours`, `clinicalShortages`, `clinicalMinPercent` → reason "Clinical hours below 80%: BSN101 6/12 h (50%); …". `clinicalHoursCutoff(examStart, today)`: the earlier of the exam's first day and today, so a posting still running is not judged yet; re-checking later picks it up.
- **Data layer (`lib/clinical.ts`):** `completePosting({ postingId, userId, override })`, `completeReadyPostings(rotationId, userId)`, `reopenPosting({ postingId, reason, userId })` (row-locked, audited); `getPostingSupervisor(postingId)`; `getRotationRoster` rows carry `completion: CompletionCheck`. **For other chunks:** `getClinicalHoursShortages(enrollmentIds, cutoffIso, minPercent)` → `Map<enrollmentId, ClinicalHoursShortage[]>`, used by C14 `generateHallTickets`.
- **Actions (`clinical/training-actions.ts`):** `completePostingAction` (own rotation with `clinical.posting.complete`, any with `.manage`; an `override` reason ≥ 5 characters needs `.manage`), `completeReadyPostingsAction`, `reopenPostingAction` (`.manage`, reason ≥ 5).
- **Screens:**
  - `/clinical/rotations/[id]`: new Completion column: "Ready to complete" + Complete, or the shortfalls (first 3), or why it cannot be completed yet; "Complete N ready postings" button; managers get "Complete anyway" (reason) and "Reopen" (reason). Completed rows show "Completed", plus "Completed short of hours (override)" when hours were short.
  - Log book (`/clinical/my`, `/clinical/logbook/[id]`): postings show Completed, or "Ended · awaiting sign-off".
  - `/exams/[id]/hall-tickets`: the checks line names the clinical hours check, its percentage and cutoff date.
- **Permission:** new `clinical.posting.complete` ("Sign off postings on rotations you supervise…"). Defaults: Clinical Instructor, Faculty, HOD; Principal and Vice-Principal through the module spread. `clinical.posting.manage` now also covers completing short postings and reopening.
- **Settings:** `exams.hall_ticket_block_on_clinical_hours` (true), `exams.hall_ticket_clinical_hours_min_percent` (80; INC asks 80% to sit the exam and 100% before the award; set 100 for a stricter rule).
- **Applied to the live DB on 20 Dec 2026 (targeted delta, no migration):** permission #11622 via `syncPermissionsToDb`; granted to Principal (#2), Vice-Principal (#37), HOD (#38) (each still held `clinical.posting.manage`), Faculty (#3) and Clinical Instructor (#39) (each still held `clinical.attendance.mark`); super synced automatically; the two settings inserted. The full seed was not run.
- **Verified live (dev server, signed sessions: Faculty user 10 / staff 3 as supervisor, Super Admin user 1, student user 57; fixtures: a test hospital and ward, five rotations on BSN304 (cc 71), BSN101 (cc 20) and no course, duty attendance, one verified "performed" log entry, a test final exam on offering 14; 30 checks):** first BSN304 posting ready on hours alone with the "checked at the later posting" note; the other student short 12 of 18 h with every BSN304 procedure listed; the later posting counts the verified entry; "Complete N ready" signed off only the ready posting; completing short without override refused; override completion audited with reason and shortfalls; double completion refused; reopen and double reopen; a running posting refused until its last day even with an override; a completed posting still clashes with an overlapping new one; roster count and log book show it; shortages: none for the student with all hours, BSN101 6/12 (50%) and BSN304 12/18 (66.6%) for the other, running posting not judged; generated hall tickets held back the short student with that reason and not the other; pages render for Faculty (no override/reopen), Super Admin (both), the hall-ticket page and the student log book. All fixtures and their audit rows removed; student 57's must-change-password flag restored. `tsc`, lint, `npm test` (344/344) and `next build` pass.
- **Decisions:**
  - No migration: completion details are in the audit log rather than new columns, so the feature works without a DDL step. Add `completed_on` / `completed_by` columns later if reports need them.
  - Sign-off is allowed from the posting's last day, not earlier. Completed postings drop off the duty sheet and the student can no longer log procedures against them; reopen to correct.
  - Hall tickets look only at postings. A student with no postings is not blocked; C9 manual hour overrides are not considered here.
- **Known gaps / TODO:**
  - No dashboard count of postings waiting for sign-off.
  - Procedure counts do not block the hall ticket (only hours do); they block sign-off.
  - The rotations list's "Completed" filter is still date-based, not "all postings signed off".

## C16b: Clinical evaluations and case studies (2026-12-20)

Clinical instructor flow audit, steps 6 and 7. `case_study` and `clinical_evaluation` existed since migration 09 with no code.

- **Migration `database/47_c16b_clinical_assessment.sql`** (additive; registered in `migrate.sh` and `run_all.sql`; mirrored by hand in `src/db/schema.ts`):
  - `case_study` + `status` (submitted / returned / marked / withdrawn), `file_url`, `student_note`, `max_marks`, `feedback`, `marked_at`, `marked_by` (FK→`user_account`), `submitted_by` (FK→`user_account`), `created_at`, `updated_at`; indexes on status, file URL (prefix), marked_by, submitted_by. `work_type` holds a `clinical_work_type` code.
  - `clinical_evaluation`: `evaluator_staff_id` now nullable (an HOD or Principal login may have no staff record); + `recorded_by` (FK→`user_account`), `created_at`, `updated_at`; `UNIQUE uk_clinical_evaluation_posting (posting_id)` (one evaluation per posting).
- **Rules (`lib/clinical-assessment-rules.ts`, pure; tested in `__tests__/clinical-assessment-rules.test.ts`):**
  - Submit from the posting's first day until `clinical.case_study_submit_days_after_posting` days after its last; not for signed-off, withdrawn or cancelled postings. Title 3–255, note ≤ 1000. A file is required unless the work type's `extra.requires_file` is false.
  - Student withdraws open (submitted / returned) work; resubmits returned work (a new file when the type needs one).
  - Staff mark submitted work or revise marked work; return submitted work with feedback (≥ 5 characters). Scores 0–max, max > 0 (≤ 999 work, ≤ 1000 evaluation), two decimals.
  - Evaluation: one per posting, recorded or revised while the posting is active and has started; date from the posting's start to today (after the end is allowed).
  - Signed-off postings lock their work and evaluation; reopen the posting to change them.
  - `assessmentShortfalls`: sign-off needs the evaluation (`clinical.completion_requires_evaluation`) and no work awaiting marks or returned (`clinical.completion_requires_marked_case_studies`). Fed into `postingCompletionCheck` via `extraShortfalls`.
- **Data layer (`lib/clinical-assessment.ts`, part of C16):** writes `submitCaseStudy`, `resubmitCaseStudy`, `withdrawCaseStudy`, `reviewCaseStudy` (row-locked), `saveEvaluations` (validates every row first; skips unchanged rows); reads `getStudentAssessment`, `listCaseStudyQueue`, `countCaseStudiesAwaiting`, `getCaseStudySupervisor`, `getEvaluationSheet`, `getWorkTypes`, `getAssessmentConfig`. Audit actions `clinical.casestudy.{submit,resubmit,withdraw,return,mark,remark}` (entity `case_study`) and `clinical.evaluation.{record,update}` (entity `clinical_posting`). `lib/clinical.ts` gains `assessmentStateByPosting` for sign-off. All reads fall back to "nothing recorded" until migration 47 is applied (`isPendingMigration`).
- **Files:** new folder `clinical-work`, link kind `clinical_case_study`. Readable by the student, the posting's supervisor (rotation supervisor first, through the record) and holders of `clinical.assessment.manage` / `clinical.logbook.view` / `clinical.logbook.manage`. PDF or image, 5 MB.
- **Screens:**
  - `/clinical/my` and `/clinical/logbook/[studentId]`: "Clinical evaluations" (score, %, date, evaluator, comments) and "Case studies & care plans" (submit form for students, status, marks, feedback, file; withdraw and resubmit for students).
  - `/clinical/case-studies`: tabs Awaiting marks / Returned / Marked; mark (marks out of max, feedback), revise, return with feedback. Own rotations, or all with `.manage`.
  - `/clinical/rotations/[id]/evaluations`: sheet of the rotation's students (score, out of, date, comments). 404 for staff who may not assess the rotation. Linked from the rotation page ("Clinical evaluations").
  - Sidebar Clinical Training → Case Studies; hub card and "Case studies to mark" count.
- **Permissions:** `clinical.assessment.record` (own rotations: Clinical Instructor, Faculty), `clinical.assessment.manage` (any rotation: HOD; Principal and Vice-Principal through the module spread).
- **Settings:** `clinical.evaluation_max_score` (100), `clinical.case_study_max_marks` (100, used when the work type sets no `extra.max_marks`), `clinical.case_study_submit_days_after_posting` (7), `clinical.completion_requires_evaluation` (true), `clinical.completion_requires_marked_case_studies` (true).
- **Master:** `clinical_work_type` (#438): care_plan, case_study, case_presentation (no file), drug_study, health_talk (no file), process_recording. Editable.
- **Applied to the live DB on 20 Dec 2026 (targeted delta):** permissions #11846 (`record`) and #11847 (`manage`) via `syncPermissionsToDb`; `manage` to Principal (#2), Vice-Principal (#37), HOD (#38) (each still held `clinical.logbook.manage`); `record` to Faculty (#3), Clinical Instructor (#39) (each still held `clinical.logbook.verify`); super synced automatically; master #438 with 6 values; the 5 settings. The full seed was not run.
- **Migration 47 applied by the user as root on 20 Dec 2026.** Before it is applied, pages say the update is pending and sign-off does not require evaluations or case studies.
- **Verification:** tsc, lint, `npm test` 367/367, `npm run build` all pass. Live end-to-end test against the dev server: 39/39 checks pass (submit window and file rules, file access for the student, the supervisor, another student and a non-supervising Faculty, return/resubmit/mark/remark and their audits, withdraw rules, evaluation validation, upsert and audit, sign-off readiness, locking after sign-off, page access and 404 for non-supervisors). The test's rotations, postings, case studies, files and audit rows were removed afterwards; users' `must_change_password` flags restored.
- **Decisions:**
  - One evaluation per posting (score out of max + comments), no criteria rubric.
  - Marks are revisable until the posting is signed off; each change is audited with old and new values.
  - Withdrawn work is hidden from staff views; students still see it.
- **Known gaps / TODO:**
  - No minimum number of case studies per posting or course.
  - ~~Evaluation and case-study marks do not feed C14 internal assessment marks yet.~~ Done in C16i.
  - No criteria-based evaluation form (e.g. knowledge / skills / attitude).
  - A file saved for a submission that is then refused stays on disk unreferenced (only a Super Admin can read it).

## C16c: Health and vaccination clearance (2026-12-21)

Clinical instructor flow, step 2: posting a student now checks health and vaccination clearance as well as ward capacity.

- **Migration `database/48_c16c_health_clearance.sql`** (additive; registered in `migrate.sh` and `run_all.sql`; mirrored by hand in `src/db/schema.ts`): `student_health` + `outcome` (satisfactory / unsatisfactory / pending; existing rows become satisfactory), `valid_until`, key `(student_id, checkup_type_id, is_active)`. **Applied by the user as root on 21 Dec 2026.** On a database without it the student profile page fails ("Unknown column 'outcome'"), as do adding health records and admitting applicants who have them.
- **What is required** is set on the `checkup_type` master: `extra.clearance_required`, `doses_required` (default 1), `valid_months` (empty = does not expire). Defaults: `hepatitis_b` (3 doses), `tetanus` (1 dose, 120 months), `medical_fitness` (12 months).
- **Rules (`lib/clinical-health-rules.ts`, pure; tested in `__tests__/clinical-health-rules.test.ts`):** checked as of the posting's first day, or today once it has begun. Only active, dated, satisfactory records count. The latest record of a type decides: a later unsatisfactory one removes clearance. `valid_until` on the record overrides `valid_months`. A record that runs out before the posting ends still clears the student but warns.
- **Setting `clinical.health_clearance_mode`:** `block` (default), `warn`, `off`.
- **Posting (`lib/clinical.ts`):** `postEnrollments` checks clearance before seats. Whole-class posting skips uncleared students and lists why; ticking one refuses the request. An override needs `clinical.health.override` and a reason (5+ characters), audited as `clinical.posting.health_override` with the reason and missing items. Return type is now `PostResult` (+ `warnings`).
- **Data layer (`lib/clinical-health.ts`):** `clearanceForStudents`, `getClearanceBoard`, `getStudentClearance`, `countUnclearedPostedStudents`, `checkClearanceEntry`, `recordClearanceEntry`, `setClearanceEntryActive`. Writes go through the Students chunk: `addStudentHealthRecord` and `setStudentHealthActive` in `lib/students.ts`, which the profile actions now use too (deactivating checks that the record belongs to the student).
- **Screens:** `/clinical/health` (class board), `/clinical/health/[studentId]` (record, mark as entered in error, restore); clearance on rotation candidates and roster, `/clinical/my`, the staff log book and the clinical hub; outcome and valid-until on the profile Health tab; sidebar Clinical Training → Health Clearance.
- **Permissions:** `clinical.health.view` (#12068), `.record` (#12069), `.override` (#12070). Principal, Vice-Principal, HOD: all three. Clinical Instructor, Office Staff: view + record. Faculty: view. Rotation viewers without view/record see no medical detail. Certificates (`health-reports`) open for view/record holders through the record only.
- **Applied to the live DB on 21 Dec 2026 (targeted delta):** the permissions and grants above, the three `checkup_type` values (#2161–#2163) and the setting. The full seed was not run.
- **Verification:** tsc, lint, `npm test` 387/387, `npm run build` pass. Migration 48 and the flow were tested on a throwaway MySQL instance holding a copy of the live DB, with a production build: 40/40 end-to-end checks (real form posts). Regressions there: C16b 39/39 and C16 sign-off 30/30, both with clearance `off`, the latter also with `clinical.completion_requires_evaluation` off because that script predates evaluations. On the live DB after the migration: columns present, clearance goes from not cleared to cleared with a full set of records (in a rolled-back transaction), and the clinical, clearance, profile and log book pages return 200 as Super Admin and Faculty.
- **Known gaps / TODO:**
  - Students cannot upload their own certificates; staff record them.
  - Requirements apply to every programme and hospital alike.
  - No reminder is sent before a dose is due or a certificate expires.
  - Clearance is checked at posting; duty attendance is not blocked if it lapses later (the roster flags it).

## C16d: Coordinator posting and changing rotation dates (2026-12-21)

The last two items of the clinical instructor flow audit. No migration.

- **Coordinator posting:** new permission `clinical.posting.coordinate` (Faculty, Clinical Instructor). The batch's coordinator (`batch.coordinator_staff_id`, the same field student leave uses; set under Admissions → Batches & Sections) can create rotations for that batch, post and withdraw students, edit details, change dates and cancel. `clinical.posting.manage` still covers every batch. Only `.manage` can reopen postings or complete short ones; a health override still needs `clinical.health.override`. Rule: `canPlanForBatch`; every action re-checks it against the rotation's batch (`requirePlanner`, `requirePlannerFor` in `training-actions.ts`).
- **Changing dates:** `rescheduleRotation` (`lib/clinical.ts`) and "Change dates" on the rotation page. Moves the rotation and its active postings together, or refuses as a whole. Reason required; audited as `clinical.rotation.reschedule` with old and new dates and hours.
  - Recorded work must stay inside: the start cannot pass the first duty, log entry, evaluation or case study; the end cannot come before the last duty or log entry (`rescheduleError`).
  - New days need MoU cover, no other posting of the same student, and ward seats. Shortening skips these three.
  - Health clearance: a student cleared for the old dates but not the new ones blocks the move in `block` mode unless an override holder ticks the box. Students already uncleared do not block it.
  - Required hours are recalculated only when ticked (ticked by default when they still match the automatic figure).
  - Signed-off postings keep their own dates and hours. Because a reopened one can then differ from its rotation, `getDutySheet` and `saveDutyAttendance` go by each posting's dates.
  - The ward still cannot be changed: cancel and create a new rotation.
- **Simultaneous use:** `addStudentsToRotation` now takes the ward lock before its first read; a read before the lock could have missed another user's postings and overfilled the ward. `saveDutyAttendance` re-checks the dates under a shared lock on the rotation.
- **Applied to the live DB on 21 Dec 2026 (targeted delta):** the permission and its two grants. The full seed was not run.
- **Verification:** tsc, lint, `npm test` 394/394, `npm run build` pass. On throwaway copies of the live DB with a production build: 38/38 new end-to-end checks (real form posts, forged requests, simultaneous posting and duty saving), and the earlier clinical tests again: sign-off 30/30, case studies 39/39, health clearance 40/40 (first two with clearance `off`, sign-off also with the evaluation rule off).
- **Known gaps / TODO:**
  - ~~Students and supervisors are not notified when dates change.~~ Done in C16e.
  - Public holidays are not excluded when hours are recalculated (same as when a rotation is created).

## C16e: Emails when rotation dates change (2026-12-21)

No migration.

- **Who is emailed:** when "Change dates" succeeds, every student whose posting moves, and the rotation's supervisor. Signed-off and withdrawn students are not emailed (their dates do not change), nor is a supervisor who made the change themselves or is inactive. Code: `lib/clinical-notify.ts`, called from `rescheduleRotation`.
- **Contents:** new and old dates, ward and hospital, shift, required hours, reason. The supervisor's email has the class and number of students. The form says that the reason will be emailed. Health-override details are never included.
- **Address:** the student or staff record's email, else the login's. The planner's success message says how many were emailed and names students without an address.
- **Delivery:** queued in the same transaction as the date change, so a refused change emails nobody; sent after commit, in the background above 10 messages.
- **Configurable:** setting `clinical.notify_by_email` (default on); templates `clinical_dates_changed_student` and `clinical_dates_changed_supervisor`. Deactivating one stops only that email; the date change still saves.
- **Corrections to past rotations** (old and new end dates both over) email nobody, and the message says so.
- **Applied to the live DB on 21 Dec 2026 (targeted, insert-only delta):** the two templates and the setting. The full seed was not run.
- **Verification:** tsc, lint, `npm test` 397/397, `npm run build` pass. On throwaway copies of the live DB with a production build and mocked email: 18/18 new end-to-end checks, and the earlier clinical tests again: dates 38/38, sign-off 30/30, case studies 39/39, health 40/40. No real email was sent.
- **Known gaps / TODO:**
  - ~~Only date changes send emails. Being posted, withdrawn, or having a rotation cancelled does not.~~ Done in C16f.
  - Email only; SMS is not set up.

## C16f: Emails when students are posted, withdrawn or a rotation is cancelled (2026-12-21)

No migration. Extends C16e; `queueDateChangeEmails` became `queueRotationEmails` (`lib/clinical-notify.ts`), one sender for all four events.

- **Posted:** each newly posted student, and the supervisor with the number and names of students (first 10, then "and N more"). Covers "Post selected" and posting the whole class when the rotation is created. Creating an empty rotation emails nobody.
- **Withdrawn:** that student and the supervisor, with the reason. The reason stays optional; blank reads "Not given" in the email and is audited as "Withdrawn from rotation" as before.
- **Cancelled:** students still posted and the supervisor, with the reason. Signed-off and withdrawn students are not emailed.
- **Same rules as C16e:** address from the record, else the login; a supervisor is not emailed about their own change; nobody is emailed when the dates are over; queued in the same transaction, sent after commit. The planner's message says who was emailed and who has no address. Health-override details are never included.
- **Forms** say that an email will be sent, and that the reason is in it.
- **Configurable:** the same setting `clinical.notify_by_email` now covers all four events (its description was updated); templates `clinical_posted_*`, `clinical_withdrawn_*`, `clinical_cancelled_*` (`_student`, `_supervisor`).
- **Simultaneous use:** `cancelRotation` takes the ward, rotation and posting locks, and `withdrawPosting` the posting lock. Before, a student could be posted to a rotation while it was being cancelled, and a double click could run twice.
- **Interface change:** `createRotation`, `addStudentsToRotation`, `withdrawPosting` and `cancelRotation` also return `outboxIds` and `notice`; callers must pass the ids to `dispatchOutboxIds` after the call. `withdrawPosting` returns an object with `rotationId`, and accepts a null reason.
- **Applied to the live DB on 21 Dec 2026 (targeted delta):** six templates (insert-only) and the setting's description. The full seed was not run.
- **Verification:** tsc, lint, `npm test` 397/397, `npm run build` pass. On throwaway copies of the live DB with a production build and mocked email: 34/34 new end-to-end checks, and the earlier clinical tests again: date emails 18/18, dates 38/38, sign-off 30/30, case studies 39/39, health 40/40. No real email was sent.
- **Known gaps / TODO:**
  - ~~A supervisor assigned or changed under "Edit rotation" is not told.~~ Done in C16g.
  - Email only; SMS is not set up.

## C16g: Emails when a supervisor is assigned or changed (2026-12-21)

No migration. Extends C16f with `queueSupervisorEmails` (`lib/clinical-notify.ts`).

- **New supervisor:** emailed the ward, dates, shift, required hours, class and posted students. **Previous supervisor:** told they no longer supervise it and who takes over. Removing the supervisor emails only the previous one.
- **When:** the supervisor changes under "Edit rotation", or a rotation is created with a supervisor and no student is posted at that moment. When students are posted on creation, the C16f "students posted" email covers it, so the supervisor gets one email, not two. Editing other details emails nobody.
- **Same rules as before:** nobody is emailed about their own change, or when the rotation is over; inactive staff are skipped; the planner is told who was emailed and who has no address; the setting `clinical.notify_by_email` switches it off.
- **Templates:** `clinical_assigned_supervisor`, `clinical_unassigned_supervisor`.
- **Simultaneous use:** `updateRotation` now takes the ward and rotation locks, so a student posted at the same moment cannot be left under the old supervisor, and a double click emails once.
- **Interface change:** `updateRotation` returns `outboxIds` and `notice`; dispatch the ids after the call.
- **Applied to the live DB on 21 Dec 2026 (targeted delta):** two templates (insert-only) and the setting's description. The full seed was not run.
- **Verification:** tsc, lint, `npm test` 398/398, `npm run build` pass. On throwaway copies of the live DB with a production build and mocked email: 25/25 new end-to-end checks, and the earlier clinical tests again: posting emails 34/34 (one check updated: an empty rotation now emails its supervisor), date emails 18/18, dates 38/38, sign-off 30/30, case studies 39/39, health 40/40. No real email was sent.
- **Known gaps / TODO:**
  - ~~Students are not emailed when their supervisor, shift or required hours change; nor is the supervisor when only the shift or hours change.~~ Done in C16h.
  - Email only; SMS is not set up.

## C16h: Emails when a rotation's shift, hours or supervisor change (2026-12-21)

No migration. Completes the clinical emails of C16e–C16g.

- **Who is emailed:** on "Edit rotation", every student still posted, when the shift, hours per day, required hours or supervisor change; and the supervisor, when the shift or hours change. If the supervisor changes too, the new and previous ones get only their C16g emails (the new one's has the current shift and hours). Changing only the remarks, or saving the same values, emails nobody.
- **Contents:** one line per change ("Shift: Night (was Morning)"), then the posting as it is now. One email per person, however many things changed.
- **Code:** event `details_changed` in `queueRotationEmails` (new option `studentsOnly`); pure helpers `rotationChanges` and `mergeEmailNotices` in `lib/clinical-training-rules.ts`; called from `updateRotation`.
- **Same rules as before:** not signed-off students, nobody about their own change, nobody when the rotation is over; the planner is told who was emailed and who has no address; setting `clinical.notify_by_email`.
- **Templates:** `clinical_details_changed_student`, `clinical_details_changed_supervisor` (`{{changes}}` is the list).
- **Applied to the live DB on 21 Dec 2026 (targeted delta):** two templates (insert-only) and the setting's description. The full seed was not run.
- **Verification:** tsc, lint, `npm test` 400/400, `npm run build` pass. On throwaway copies of the live DB with a production build and mocked email: 23/23 new end-to-end checks, and the earlier clinical tests again: supervisor emails 25/25 (with the two new templates off), posting emails 34/34, date emails 18/18, dates 38/38, sign-off 30/30, case studies 39/39, health 40/40. No real email was sent.
- **Known gaps / TODO:**
  - Email only; SMS is not set up.

## C16i: Clinical marks in practical internal assessment (2026-12-21)

No migration.

- **What it does:** on the mark entry page of an "Internal Assessment (Practical)" paper, a column shows each student's mark worked out from clinical records, or what is missing. "Fill n empty marks" puts those marks (and a remark saying where they came from) in the empty boxes. Nothing is saved until the teacher saves, through the existing `saveMarks`; saved marks and absences are never overwritten. A saved mark that no longer matches is pointed out.
- **How it is worked out (`lib/clinical-marks-rules.ts`, pure; tested):** average % of evaluations x its share + average % of marked case studies x its share, times the paper's maximum. Only signed-off postings on rotations linked to the course, of that enrollment. Withdrawn work is ignored.
- **A missing part is never counted as zero:** with no signed-off posting, a posting without an evaluation, no marked case study, or one still to be marked, no mark is offered and the reason is shown. Started postings not signed off are left out and counted on screen.
- **Not used for** supplementary exams or other exam types.
- **Configuration:** `/exams/clinical-marks` (card on Exams & results; `exams.exam.manage`): on/off, exam type, general split, whole-mark rounding, and a split per course. Stored in setting `exams.clinical_marks` (JSON; unusable values fall back to the default). Changes are audited and never alter saved marks.
- **Defaults (60% evaluations, 40% case studies, all courses, whole marks, on) were chosen by Claude at the user's request, not taken from an INC or university rule. The user will review them in a walkthrough.**
- **Files:** `lib/clinical-marks.ts` (reads and configuration), `exams/clinical-marks/page.tsx`, `saveClinicalMarksConfigAction`.
- **Applied to the live DB on 21 Dec 2026 (targeted, insert-only delta):** the setting. The full seed was not run.
- **Verification:** tsc, lint, `npm test` 410/410, `npm run build` pass. On throwaway copies of the live DB with a production build: 24/24 new end-to-end checks, and all earlier clinical tests again (details 23, supervisor 25, posting 34, date emails 18, dates 38, sign-off 30, case studies 39, health 40).
- **Known gaps / TODO:**
  - An internal practical exam held by the college has no share of its own; the teacher adjusts the mark by hand.
  - A rotation with no course linked counts towards no course.

## C5: Year-end promotion fixes (2026-12-21)

First item of the HOD / batch coordinator flow audit. No migration, no new permission, setting or master value. Nothing was written to the live DB.

- **What was wrong:** final-year students were promoted to a year beyond the course; an earlier academic year could be the target; simultaneous submits enrolled students without a roll number twice; sections were dropped; students without a decision were promoted; the list showed nothing to decide on.
- **Rules (`lib/promotion-rules.ts`, pure; 8 tests in `__tests__/promotion-rules.test.ts`):**
  - Decisions: `promote`, `detain`, `complete` (final year only), `hold`. A missing or unknown decision is `hold`.
  - The target is always the academic year that starts soonest after the one being closed. It is no longer chosen by hand.
  - The final year comes from `programme.duration_years`. `promote` is refused there; `complete` is refused before it.
  - Only a passed year is pre-selected to move on. A failed or incomplete result is a warning, not a block.
- **Data layer (`lib/promotions.ts`):** `getPromotionSheet(batchId, fromAyId)` (year result from C14, attendance from C8, unpaid fees from C11) and `applyPromotions(...)`. The batch row is locked before any read, and the whole submission is saved or refused together. Refusals are `PromotionError`.
- **Complete:** the enrollment becomes `passed_out`; no new enrollment is made. `student.status` is unchanged; "Convert to alumni" on the student page is still a separate step.
- **Sections:** kept by default and changeable per student; must be an active section of the batch. Filling one beyond its capacity is refused.
- **Screen `/students/promotions`:** result, attendance, unpaid fees, decision and new section per student; bulk buttons; confirmation; warnings when the year is still running or no next year exists (`components/students/promotion-sheet.tsx`).
- **Audit:** `enrollment.promote` now lists each student's decision and new enrollment.
- **Verification:** tsc, lint, `npm test` 418/418, `npm run build` pass. On a throwaway copy of the live DB with a production build: 27/27 form and database checks, and 6/6 in a real browser.
- **Known gaps / TODO:**
  - Only Principal and Vice-Principal can promote; batch coordinators cannot yet (done in C5b below).
  - The roll number still moves to the new enrollment, so the old year's enrollment has none. `uk_enrollment_batch_roll` is per batch; keeping both needs a migration to make it per batch and academic year.
  - The fee counter search lists active enrollments only, so unpaid fees of a closed year are not found there. The promotion screen warns about them.
  - A promotion cannot be undone from the screen.

## C5b: Batch coordinators run their own batch (2026-12-21)

Second item of the HOD / batch coordinator flow audit. No migration. Four new permissions, granted in the live DB as described below.

- **Who is a coordinator:** the staff member in `batch.coordinator_staff_id`. Each task now has two permissions: the existing one, which covers every batch (Principal, Vice-Principal, HOD, office), and a new `.coordinate` one, which covers only the batches the user coordinates.
- **New permissions (Faculty and Clinical Instructor):** `student.section.coordinate`, `academics.timetable.coordinate`, `academics.substitution.coordinate`, `student.promote.coordinate`. Principal, Vice-Principal and HOD also hold them through the academics/student lists; this changes nothing for them, because they already cover every batch.
- **Rules (`lib/batch-coordination-rules.ts`, pure; 4 tests) and `lib/batch-coordination.ts`:** `getBatchScope(actor, {any, own})` returns every batch, the coordinated batches, or none. Pages use it to filter pickers and buttons. Every server action checks the batch it touches again, so a forged form for another batch is refused with "You can do this only for batches you coordinate."
- **Sections and students (`/admissions/batches`, `lib/batch-sections.ts`):**
  - Adding, editing and deactivating sections is allowed for the coordinator's own batch.
  - New "Students in sections" list per batch: choose each active student's section and save (`assignEnrollmentSections`).
  - The batch and its students are locked while saving.
  - A student whose section was changed by someone else meanwhile is refused, and so are a section of another batch and a section beyond its capacity.
  - Moves are audited as `enrollment.section_assign`.
  - Before this, there was no way to put an admitted student in a section at all.
- **Timetable:**
  - Adding, deactivating, reactivating and copying slots is limited to the user's batches; the copy target must be one of them too.
  - The page opens on the coordinator's own batch.
  - Other batches can still be viewed, but not edited.
- **Substitutions:**
  - A coordinator can scan approved leave, open manual cover, and assign cover for their batch's classes.
  - A coordinator can accept or decline cover on the substitute's behalf for their batch.
- **Promotion:**
  - The page and `promoteBatch` accept `student.promote.coordinate` for the coordinator's batch.
  - `applyPromotions` checks the coordinator again after locking the batch, so a coordinator who was just replaced is refused.
  - The sidebar and the Students hub show Promotions to coordinators.
- **Live DB:** the four permission rows were added. They were granted to Faculty and Clinical Instructor, both active and still holding `student.batch.view`, and to Super Admin: 12 rows in all. The same script was first run on a throwaway copy.
- **Verification:** tsc, lint, `npm test` 422/422, `npm run build` pass. On a throwaway copy of the live DB with a production build: 52/52 form and database checks and 7/7 in a real browser. The checks covered own vs other batch, forged posts, capacity, stale pages, two simultaneous moves, and a coordinator replaced before submit. All four pages fit a phone-width screen.
- **Known gaps / TODO:**
  - Batch 35 (the only active batch) has no coordinator yet. Until a Principal sets one under Admissions → Batches & Sections → Edit batch, no faculty member gets these rights.
  - A coordinator cannot add or change enrollments (admission, transfer between batches); that stays with the office.
  - The substitution and timetable bugs found in the audit are fixed in C5c below.
  - HOD actions are not yet limited to the HOD's department.

## C5c: Substitution and timetable fixes (2026-12-21)

Third item of the HOD / batch coordinator flow audit. No migration and no new permission. One new setting, listed in `c1-defaults.ts`. Nothing was written to the live DB.

- **Rules (`lib/timetable-rules.ts`, pure; tests in `__tests__/slot-cover-rules.test.ts`):** `canTeach`, `slotRequirementError`, `effectiveValidity`, `leaveCoversClass`, `coversToCancel`, `planSlotEdit`.
- **Who teaches:**
  - Only staff of type `teaching` or `clinical_instructor` can be put on a slot or offered as cover; support, admin and non-teaching staff no longer are.
  - The timetable's faculty pickers list teaching staff only.
- **Required fields:**
  - Every slot needs a teacher, except free periods.
  - Every slot needs a room, except clinical and free periods.
  - Rooms and teachers must be active. (The live DB has no rooms yet, so theory and lab slots need rooms added under Core → Rooms & Labs first.)
- **Academic year:**
  - A slot runs only inside its offering's academic year, whatever its own valid-from / valid-to say.
  - This applies to the clash check, the classes-for-a-date list (attendance, My Classes), cover candidates and leave cover.
  - Last year's slots no longer block next year's timetable.
  - Dates outside the year are refused.
  - The timetable page shows the current year's slots only.
- **No duplicate slots under a race:**
  - Adding, reactivating, copying and editing slots run their clash check and write inside one transaction, under the timetable lock (`lockTimetable`: the institution row `FOR UPDATE`).
  - Clash checks span batches (room, faculty), so a per-batch lock would not be enough.
- **Editing slots (`updateTimetableSlot`, "Edit slot" on each slot):**
  - A slot with no past classes is changed in place.
  - A slot with history keeps it. History means attendance taken, or a cover dated in the past. The old row ends yesterday (or the day before the new start date) and a new row starts today, so past registers keep the old time, room and teacher.
  - Date-only changes are made in place.
  - Future covers move to the new row when teacher, day and time are unchanged; otherwise they are cancelled. Approved leave of the new teacher then re-opens the covers still needed (180 days ahead).
  - Edits are audited as `timetable_slot.update`.
- **Deactivating a slot** cancels its covers from today on.
- **Leave and cover:**
  - Cancelling a leave cancels its covers not yet taken, plus accepted covers from today on (`cancelCoversForLeave`). Accepted covers in the past happened and stay. The leave's audit entry records how many covers were cancelled and which substitutes were released.
  - Taking leave again re-opens a cover cancelled with an earlier leave, for the new leave. This is done in one `INSERT … ON DUPLICATE KEY UPDATE` with no read first, so concurrent syncs (the substitutions page syncs on load) can't deadlock. `status` is assigned last because MySQL applies the assignments left to right. Note: mysql2 reports a no-op duplicate as 1 affected row, so `affectedRows` cannot tell an insert from an existing row.
  - A sync for one leave now handles only that leave's dates.
- **Half-day leave:**
  - New setting `academics.half_day_split_time`, default `13:00`. This is my default; it can be changed in Settings once `db:seed` has added the row, and until then the code default applies.
  - A first-half leave opens cover for classes starting before the split time; a second-half leave for classes ending after it.
  - The cover candidate list and "teacher on leave" use the same rule, so someone on afternoon leave is still offered for a morning class.
- **Manual cover:**
  - Refused on a weekday the class doesn't meet, outside the slot's dates, on a holiday, in the past, or for a deactivated slot.
  - A cancelled cover for the same class and date is re-opened instead of being refused as a duplicate.
- **Assign / answer:**
  - Assigning cover is refused once the cover is cancelled or its date has passed.
  - Accept and decline work only while a substitute is waiting for an answer.
- **Verification:** tsc, lint, `npm test` 440/440, `npm run build` pass. On a throwaway copy of the live DB with a production build: 36/36 form and database checks and 6/6 in a real browser, including an edit that splits a slot with history, and phone width with the edit forms open.
- **Known gaps / TODO:**
  - A substitute whose accepted cover is cancelled is not emailed. A new message template would have to reach the live DB through `db:seed`.
  - Clearing "Valid from" on a row created by a split makes it overlap its predecessor. The clash check refuses this, but the message names the older row rather than explaining.
  - The two existing live slots (8 and 9) have no teacher or room. They still show, but can't be edited until a teacher and a room are chosen, and they never get cover.
  - HOD actions are not yet limited to the HOD's department. (Done in C5d.)

## C5d: HOD limited to departments they head (2026-12-21)

- **New permissions** (scoped to departments whose `head_user_id` is the user):
  - `staff.leave.approve.department`: first-stage leave decisions for staff of those departments, and cancelling their leave.
  - `academics.offering.department`: add, edit and deactivate course offerings and faculty for batches whose programme belongs to those departments.
  - The HOD role gets both in place of `staff.leave.approve` and `academics.offering.add/edit/deactivate`. The live role is changed only by `hod-delta` (below); until it runs, HOD keeps today's every-department access.
- **Shared helpers:** `src/lib/department-scope-rules.ts` (pure, tested) and `src/lib/department-scope.ts` (`getDepartmentScope`, `listHeadedDeptIds`, `batchDeptId`, `offeringDeptId`, `resolveDepartmentFilter`); component `src/components/department-filter.tsx`.
- **Staff leave** (`decideStaffLeave`, `cancelStaffLeave`, leave page):
  - A department-scoped approver can decide only for departments they head. Leave in a department with no head goes to the Principal.
  - No one decides their own leave, except super roles; an HOD's own leave goes to the Principal.
  - An every-department approver who is not the Principal leaves first-stage decisions to the department's head when there is one.
  - The leave row is locked and its status re-checked before deciding or cancelling, so two approvers can't both decide; the second is told it changed.
  - The queue opens on "Departments I head"; the dashboard count is scoped the same way.
- **Offerings** (`academics/actions.ts`, offerings page):
  - Generate, add, coordinator change, deactivate, assign and remove faculty are checked against the batch's department.
  - Generating offerings now needs a year of study within the programme's duration; the page defaults to the batch's current year and shows the form only once a year is picked.
  - A single offering's course must be in the batch's programme curriculum.
  - Coordinators and faculty must be teaching staff.
  - Other departments' batches are view-only for an HOD.
- **Review pages:** attendance summary (totals recomputed for the batches shown), lesson plan delivery and exams get a department filter that defaults to "Departments I head". This is a default view, not a hard limit: HOD can still pick "All departments".
- **Rollout script** (scratchpad `hod-delta.cjs`, dry run by default, `--apply` to write): adds the 2 permission rows, grants them to HOD and super roles, removes the 4 every-department rights from HOD, and writes an audit row. It acts only if HOD is active and still holds `staff.leave.approve`, so a second run does nothing. Applied to the live DB on 21/12/2026 (audit log 888).
- **Verification:** tsc, lint, `npm test` 454/454, `npm run build` pass. On a throwaway copy of the live DB with a production build: 40/40 form and database checks, including the role change partway through, two approvers racing, headless and other-HOD departments, and Office Staff and Principal still working across departments.
- **Known gaps / TODO:**
  - HOD still has every-batch rights to edit timetables, assign substitutes, take or edit locked attendance, manage clinical postings, file leave on behalf of staff, and edit staff profiles. (Done in C5e.)
  - The leave calendar is not limited by department.
  - Review pages default to the HOD's departments but don't restrict them.

## C5e: Remaining HOD rights limited to departments they head (2026-12-21)

- **Tables:** none. Role grants change only through `hod-delta2` (below).
- **New permissions.** Each is the ".department" variant of an every-batch right. It covers batches, classes or staff whose programme or department the user heads.
  - `academics.timetable.department`
  - `academics.substitution.department`
  - `assignments.offering.department`
  - `attendance.session.take.department`
  - `attendance.session.edit_locked.department`
  - `clinical.posting.department`
  - `staff.profile.edit.department`
  - `staff.leave.add.department`
  - `staff.leave.add_any`: files leave on behalf of any staff member (Principal, Vice-Principal).
- **HOD role** gets the variants in place of these every-batch rights:
  - `academics.timetable.edit`
  - `academics.substitution.assign`
  - `assignments.offering.manage_any`
  - `attendance.session.take_any`
  - `attendance.session.edit_locked`
  - `clinical.posting.manage`
  - `staff.profile.edit`
- **Shared helpers:**
  - `getBatchScope(actor, { any, own, department })` adds the batches of headed departments. `listDepartmentBatchIds` and `notYourBatchMessage` are new.
  - `getTeachingScope` adds headed departments' offerings for the department variant. `getLockedEditScope`, `canEditLockedAttendance`, `headedOfferingIds` and `listDepartmentOfferingIds` are new.
  - `staffDeptId` is new.
  - `deptInScope` now returns true for every-department holders even when the department is unknown.
- **Timetable and substitutions:** every add, edit, copy, deactivate and cover action checks the batch against the user's coordinated batches and headed departments. My Classes still lets department heads view any teacher's day.
- **Attendance:**
  - Take, archive and edit-locked are checked per class.
  - Locking and unlocking a register now also checks its class. Before, `edit_locked` holders could change any register.
  - The take page lists the department's classes for a department head.
  - The sessions page shows lock controls only where allowed.
- **Lessons, materials, assignments:** department heads manage their departments' offerings. Only there may they pick the teacher on a lesson plan.
- **Clinical rotations:** planning, completing short postings and reopening are checked against the rotation's batch department. The new-rotation page lists only batches the user may plan.
- **Staff records:**
  - A department head edits their departments' staff and may move staff only between departments they head.
  - They add and remove qualifications, and verify qualifications and council-number requests, for those departments only.
  - The verification queue and the staff hub count are scoped the same way.
  - Creating a login stays with `staff.profile.edit`, because it gives roles.
- **Security fixes (found here, affecting every role):**
  - Any holder of `staff.profile.edit` (including HOD) or `staff.profile.add` could create a login with any role, Super Admin included, and send its password to any address typed in the form. Now only a super user can give a super role, and inactive or unknown roles are refused (`src/lib/users/role-grant*.ts`). The role pickers hide super roles from non-super users.
  - Any holder of `staff.leave.add` could file leave in another staff member's name by changing the hidden `staffId` on My Leave. That covers every staff role. Filing for someone else now needs `staff.leave.add_any` or, for headed departments, `staff.leave.add.department`.
- **Rollout script** (scratchpad `hod-delta2.cjs`, dry run by default, `--apply` to write):
  - adds the 9 permission rows;
  - gives HOD the variants and removes its 7 every-batch rights;
  - gives Principal and Vice-Principal `staff.leave.add_any`, and super roles every new code;
  - writes one audit row per changed role.
  It is idempotent. Until it runs, the HOD keeps today's access. Applied to the live DB on 21/12/2026 (audit log 889–892).
- **Verification:**
  - tsc, lint, `npm test` 459/459 and `npm run build` pass.
  - On a throwaway copy of the live DB with a production build, 59/59 form, action and database checks pass. They cover timetable, cover, attendance pages and register locks, lesson plans, rotation planning, staff edits and moves, qualifications and verification, login creation, filing leave, the role change and its second run, and every HOD page loading.
  - The C5d suite still passes, except its two checks of the pre-C5d state, which the live DB no longer has.
- **Known gaps / TODO:**
  - HOD also holds these rights, which this chunk did not check for department limits:
    - academic calendar edit;
    - clinical duty attendance, log book, assessment and health record or override (`*.manage`);
    - hours edit;
    - exam mark entry;
    - discipline;
    - internship records;
    - course and curriculum edit;
    - staff attendance edit;
    - department edit;
    - notices.
  - A login's password is still emailed to whatever address the creator types. Only roles are guarded.
  - The live DB had no leave entitlement rules, so no one could apply for leave. Done 21/12/2026; see the note below.
- **Live data after C5e (21/12/2026, at the owner's request):**
  - **Dummy Principal login:** username `principal` (user 70), email `principal.dummy@example.com`. It has no staff record and sent no email. Deactivate it once the real Principal has a login.
  - **Default leave rules for 2026-27:** 49 rules (audit log 895–943). All values are Claude's defaults and editable.
    - Staff, for each designation:
      - Casual: 12 days, at most 3 in a row, half days allowed.
      - Sick: 12 days, half days allowed.
      - Earned: 15 days, carry forward up to 15, 7 days' notice.
      - Maternity: 182 days, document required.
    - Students, for each programme year:
      - Sick: 10 days.
      - Annual: 10 days, at most 5 in a row, 2 days' notice.
      - Others: 5 days, at most 3 in a row, 1 day's notice.
    - Compensatory Off is left unset: nothing records earned comp-off days yet.
    - The rules are per academic year, so 2027-28 needs its own.

## C5f: The last HOD rights limited to departments they head (2026-12-21)

- **Tables:** none. Role grants change only through `hod-delta3` (below).
- **New permissions:** each is the ".department" variant of an every-department right. It covers records whose department the user heads. For students, that is the department of their batch's programme.
  - `core.department.edit.department`: rename a headed department. Setting heads stays with `core.department.edit`.
  - `curriculum.course.department`: add courses. Edit a course and its units only while every programme that teaches it is in a headed department.
  - `curriculum.curriculum.department`: placements, hours and assessment components in headed departments' programmes.
  - `staff.attendance.edit.department`
  - `staff.payroll.view.department`
  - `attendance.warning.send.department`
  - `hours.record.edit.department`
  - `clinical.attendance.department`, `clinical.logbook.department`, `clinical.assessment.department`
  - `discipline.action.issue.department`: covers acting on referrals too.
  - `internship.record.department`
- **HOD role** takes these variants in place of these rights:
  - `core.department.edit`
  - `curriculum.course.add` / `edit`
  - `curriculum.curriculum.add` / `edit`
  - `staff.attendance.edit`
  - `staff.payroll.view`
  - `attendance.warning.send`
  - `hours.record.edit`
  - `clinical.attendance.manage`, `clinical.logbook.manage`, `clinical.assessment.manage`
  - `discipline.action.issue`
  - `internship.record.manage`
- **Removed from HOD, with no variant:**
  - `academics.calendar.edit`: holidays are college-wide.
  - `clinical.procedure.add` / `edit`: the procedure catalogue has no department.
  Both stay with the Principal and Vice-Principal.
- **Shared helpers:**
  - `department-scope.ts` gains `coversDepartment`, `enrollmentDeptIds`, `studentDeptId` and `enrollmentsInScope`. `department-scope-rules.ts` gains `allDeptsInScope`.
  - In `clinical.ts`, `postingDeptExpr`, `rotationDeptExpr` and `reachCondition` let clinical queues and counts take "my rotations or my departments' students".
  - `getLogSupervisor` and `getCaseStudySupervisor` now return the student's department.
- **Where it is checked (action, then page):**
  - Department rename.
  - Course and unit edits. A course shared with another department refuses: "also taught in a department you don't head".
  - Curriculum placement, hours, moves and assessment components.
  - Staff attendance marking. The page lists only the user's staff.
  - Payroll page rows.
  - Shortage warnings.
  - Manual and bulk hours. The entry page offers only the user's batches and students.
  - Duty attendance, log book review, case-study marking and evaluations, plus their queues, the clinical home counts and the dashboard count.
  - Issuing discipline, closing referrals, and the referral list. The shortage list offers "issue" only for the user's students.
  - Internship add, change, extend, complete and discontinue. The add page offers only the user's programmes and students.
- **Security fixes (found here):**
  - The HOD held `core.department.edit`, which also sets department heads. A HOD could make themselves head of every department, which undid every department limit. Setting heads now needs the every-department right.
  - The staff profile page showed Payroll History to anyone who could open a profile: Faculty, Clinical Instructors, the Accountant and others. Now only payroll viewers see it, plus department heads for their departments and each person for their own record.
- **Rollout script** (scratchpad `hod-delta3.cjs`, dry run by default, `--apply` to write):
  - adds the 12 permission rows;
  - gives HOD the variants and removes the 17 rights above;
  - gives super roles every new code;
  - writes one audit row per changed role.
  It is idempotent. Applied to the live DB on 21/12/2026 at the owner's request: 24 grants (12 to HOD, 12 to Super Admin) and 17 removals from HOD, audit log 944–945. A second run reported nothing to do.
- **Verification:**
  - tsc, lint and `npm test` 464/464 pass.
  - On a throwaway copy of the live DB with a production build, 57/57 checks pass. They cover each area above, each own-versus-other-department pair, Principal still acting everywhere, the role change and its second run, and the audit row.
  - In a smoke pass, 30 touched pages load without server errors for HOD, Principal and Faculty.
- **Known gaps / TODO:**
  - Faculty, Clinical Instructors and Office Staff still hold `hours.record.edit` for every student. Decide whether that is intended.
  - `clinical.health.record` / `override` stay college-wide. Clinical Instructors hold the first everywhere anyway.
  - Viewing rights (`*.view`, reports, log books) remain college-wide for HOD by design.

## Exams: hall tickets gate marks and results; withheld results (2026-12-21)

Exam cell flow audit, fixes 1 and 2. Before this, a held-back hall ticket stopped nothing: a student held back for attendance, fees or clinical hours could still be given marks, pass and get a marksheet, and a final exam could start and be published without hall tickets ever being generated. There was also no way to withhold one student's result.

- **Migration `database/49_result_withheld.sql`** (additive; registered in `migrate.sh` and `run_all.sql`; mirrored in `src/db/schema.ts`): `result.withheld_reason` (≤255), `withheld_at`, `withheld_by` (FK → `user_account`), index on `withheld_at`. `result.status` gains the value `not_permitted` (VARCHAR, no DDL).
- **Rules (`lib/exam-rules.ts`, pure; tests now 32 in `exam-rules.test.ts`):**
  - `markEntryBlockReason` takes optional `examKind`: final and supplementary exams take marks only once **ongoing** (internal exams still also while scheduled).
  - `hallTicketState` (issued / held / none), `sitsWithTicket` (final and supplementary need an issued ticket; internal never), `uncheckedTicketsError` (start / lock / publish refused while any roster student has never been checked), `keepsIssuedTicket` (a re-check keeps overrides, and while the exam is ongoing never takes back an issued ticket).
  - `RESULT_STATUSES` (pass, fail, absent, not_permitted), `RESULT_STATUS_LABELS`, `resultGetsMarksheet`, `withholdResultError`, `releaseResultError` (reason 5–255 characters; not for not-permitted results or cancelled exams).
- **Flow (final and supplementary exams; internal exams unchanged):**
  - **Start:** scheduled → ongoing is refused until every roster student has a hall ticket row (issued or held back).
  - **Marks:** students without an issued ticket show on the mark sheet as "not permitted" with the reason and no inputs. The server refuses new or changed marks or absence for them. It allows clearing old marks, and lets unchanged old marks through so the rest of the sheet can still be saved. Locking needs marks only from students with an issued ticket, and is refused when a held-back student still has marks or any student was never checked. A paper where every ticket is held can be locked.
  - **Re-check while ongoing:** issues tickets that are now clear; an issued ticket is kept and any new shortfall is only noted in the "Why held back / noted" column.
  - **Publish:** refused while any roster student was never checked, and (`lockedPaperTicketError`) while a locked paper does not match the tickets as they are now: a ticket issued after the paper was locked leaves that student without marks, or a ticket held back afterwards (back to scheduled, re-check) leaves marks behind. The message names the paper and students; unlock and correct. A student without an issued ticket gets result `not_permitted` (no total, percentage or grade; `failed_papers` = papers they were due to sit), no marksheet, and counts as having missed each paper, so they can register for it in the supplementary exam (`latestPaperOutcomes` now includes them).
  - **Withheld:** the exam cell (`exams.result.publish`) withholds a result with a reason and releases it with a note, on the Results tab. The computed outcome is kept in `result.status`, so releasing restores it, and re-evaluation or republishing does not clear the hold. While withheld: the student sees only "Result withheld: reason" (no marks, grade or outcome; the data is stripped on the server); no marksheet is issued, and an already issued one cannot be opened by the student (staff see "Do not hand over"); no re-evaluation request; no supplementary registration (also refused server-side); its marks do not count in the year result (docbook Parts 6–7 and year-end promotion show the year as incomplete).
- **Code (`lib/exams.ts`):** `ticketStates`, `uncheckedTicketNames` (internal helpers); `withholdResult`, `releaseResult` (row-locked, audited `exams.result.withhold` / `exams.result.release` with old and new values); `ResultTally` adds `not_permitted`; `ResultRow`, `MarkSheetRow`, `SupplementaryCandidate`, `MarksheetView` and the student overview carry the new fields. Actions `withholdResultAction`, `releaseResultAction`.
- **Screens:** mark entry (not-permitted rows and count), Results tab (Not permitted and Withheld counts, withhold / release per row, "—" totals for not permitted), hall tickets (the gate and the ongoing re-check explained), exam page (hint under "Mark as ongoing"), My Exams (withheld and not-permitted notices, "NP" as last result in supplementary registration), marksheet print, student dashboard card.
- **Permissions:** none new.
- **Applied to the live DB on 21 Dec 2026:** migration 49 (by the user, as root; the app user `erp_app` has no DDL rights).
- **Verified live (dev server; real forms posted with signed sessions as Super Admin user 1, Faculty user 10, students 57 and 58; fixtures: a final exam with BSN101 theory and practical, an internal exam, a temporary ₹1,000 overdue invoice for enrollment 34, supplementary fee set to 0 for the run; 92 checks):** start refused before tickets; teacher sees no mark boxes while scheduled; overdue invoice holds 34 back on a scheduled re-check; start allowed once both checked; 34 not permitted on the sheet, crafted marks and absence for 34 refused with nothing saved; theory locked with 33 only; while ongoing, clearing the dues released 34 and owing again kept the ticket with the shortfall noted; publish refused for 34 missing theory marks; back to scheduled re-held 34, publish then refused for 34's leftover practical marks; changing them refused, the rest of the sheet saved, locking refused until cleared; published 0 pass / 1 fail / 1 not permitted with 34 stored without total, percentage or grade; 1 marksheet (33 only); Faculty sent to /403 on withhold; withholding a not-permitted result, a short reason and a second withhold refused; audit with old/new values; student 33 saw only the notice (no marks, marksheet link, re-evaluation form or year results), marksheet 404 for the student and a warning for staff, dashboard "Result withheld", crafted re-evaluation refused; hold survived withdraw + republish; supplementary listed 34 as NP on both papers and 33 as "Result withheld", crafted registration of 33 refused, student 34 registered; release needs a note, restores everything and is audited; re-totalling 50 → 52 recomputed the result (92) and kept a later hold; internal exam still takes marks while scheduled and starts without tickets. 25 related pages (dashboards, exam tabs, print pages, docbooks, promotions) load as staff and students. Everything was removed afterwards; invoice 5, its instalments, the exam settings and the students' password flags match the pre-test snapshot (invoice ids 6–7 were used by the fixtures). `tsc`, lint, `npm test` (474/474) and `next build` pass.
- **Fixes found while testing:**
  - Publishing now refuses locked papers that no longer match the hall tickets (above). Before, a student issued a ticket after a paper was locked would have been published as failing it, and marks of a student held back later would have counted in the year result.
  - A held-back student's unchanged old marks no longer stop the teacher saving the rest of the sheet.
- **Decisions:**
  - "Withheld" is a hold on top of the result, not a status value, so the real outcome is never lost.
  - Withholding is manual only; results are not withheld automatically for dues (hall tickets already check dues before the exam).
  - A student kept out of the exam is "not permitted", not "absent" or "withheld": they did not sit, and they may re-sit in the supplementary exam.
- **Known gaps / TODO:**
  - No email to the student when a result is withheld or released (results publishing has no notifications yet either).
  - The Accountant still cannot release a hall ticket, and paying dues does not re-check the ticket automatically (audit fix 3).

## Exams × Fees: the fees office releases hall tickets held for fees (2026-12-21)

Exam cell flow audit, fix 3 (step 5: "Accountant or Principal can release a blocked ticket after dues are cleared"). Before this only `exams.hallticket.manage` (Exam Cell, Principal) could act on a held-back ticket, and paying the dues changed nothing until the exam cell re-checked by hand.

- **Migration:** none.
- **Permission:** new `exams.hallticket.release_dues` ("See hall tickets held back for unpaid fees and re-check them once the dues are cleared"). Defaults: Accountant (explicit), and Principal, Exam Cell and Super Admin through `EXAMS_PERMISSIONS`. It does not allow an override: issuing a ticket while fees are still owed, and attendance or clinical-hours holds, stay with `exams.hallticket.manage`.
- **Rules (`lib/exam-rules.ts`; tests now 35):** `DUES_BLOCK_PREFIX` ("Overdue fees of", also used to build the reason), `BLOCK_REASON_SEPARATOR` (" · "), `splitBlockReasons`, `duesHold` (fees are one of the reasons → the other reasons; else null).
- **Data layer (`lib/exams.ts`):**
  - `hallTicketChecks` (internal): the attendance / dues / clinical check, now shared by `generateHallTickets` and the single re-check.
  - `recheckHallTicket({ ticketId, actorUserId, source: "fees_office" | "payment", feesOnly })`: re-checks one held-back ticket in a scheduled or ongoing final / supplementary exam and issues it only when nothing holds it back. It never holds back or takes away a ticket. `feesOnly` refuses tickets not held for fees. Row-locked; audited `exams.hallticket.release` (issued) or `exams.hallticket.recheck` (still held), with the old and new reason and the source.
  - `recheckHallTicketsAfterPayment({ enrollmentId | paymentId, actorUserId })`: re-checks the student's fee-held tickets (any of their enrollments) and never throws (the payment is already saved; failures are logged).
  - `listFeeHolds()`: fee-held tickets in open exams with the live overdue and total due from `getDues`.
- **Hooks (fees chunk calls the exams service):** counter payment (`collectCounterPaymentAction`, not on an idempotent replay), online payment (`completeStubGatewayPaymentAction` and the gateway webhook `POST /api/fees/gateway/webhook`, not on a duplicate), scholarship award and concession. The counter, scholarship and concession messages add "Hall ticket issued for <exam>."
- **Screens:** `/fees/exam-holds` "Hall tickets held for fees" (`exams.hallticket.release_dues` or `exams.hallticket.manage`): student (linked to the fee account for `fees.billing.view`), exam and status, overdue now ("Cleared" once within the tolerance), total due, last checked, other reasons ("Only the exam cell can clear these"), and **Re-check** / **Re-check and issue**. Fees hub card "Hall Tickets Held for Fees (n)"; sidebar Fees → "Hall Tickets Held".
- **Applied to the live DB on 21 Dec 2026 (targeted, insert-only):** permission #13251 and grants to Super Admin (1), Principal (2), Accountant (5) and Exam Cell (40). The full seed was not run.
- **Verified live (dev server; real forms and the client actions posted as the browser does; a temporary Accountant login (role 5) since the install has none; Super Admin user 1, Faculty user 10, student 58; 48 checks):** an extra charge due yesterday created a ₹1,000 overdue invoice for enrollment 34 and the exam cell's re-check held the ticket; Faculty refused the page and the action; the Accountant's hub showed "(1)", the page listed 34 (not 33, held for attendance only); re-check while owed stayed held with the reason and was audited; a crafted re-check of 33's attendance hold was refused; a ₹400 counter payment kept the hold (reason now ₹600), the ₹600 payment released it with "Hall ticket issued for …" in the message, audited as the Accountant with source payment, 33 untouched, student 34 could print the ticket, the list emptied; a ₹500 concession released a new hold; after a waiver made outside these paths the page showed "Cleared", and "Re-check and issue" issued it; re-checking an issued ticket and a cancelled exam's ticket were refused; online: the student started a ₹200 payment, a webhook with a bad signature was refused (401), the signed one recorded the payment and released the ticket (audited with no user, source payment), and a repeated webhook was a duplicate and re-checked nothing.
- **Cleanup:** every test row was removed: exam, papers and tickets; invoice 8, its lines and instalments; payments, receipts and the gateway order; the concession; the temporary user; audit rows. Three fee-receipt emails the payments had queued to student 58's address were deleted while still queued, before sending. The invoice and receipt counters (`billing_sequence`) were set back. A row-count and max-id snapshot of all 127 tables matches the one taken before the test. `tsc`, lint, `npm test` (477/477) and `next build` pass.
- **Decisions:**
  - The fees office re-checks; it does not override. A ticket is issued only when every check passes, so a student also short of attendance stays held until the exam cell acts.
  - Automatic re-checks run only after payments, scholarships and concessions, and only for tickets held for fees. They never take back a ticket.
  - A fee hold is recognised by the "Overdue fees of" reason stored on the ticket (the exams chunk writes it), not by a new column.
- **Known gaps / TODO:**
  - The student is not emailed when their ticket is released; they see it on My Exams and the dashboard card.
  - No dashboard count for the Accountant (the fees hub card shows it).
  - Supplementary exams check dues on the registration's enrollment, while their fees are billed to the active enrollment (unchanged from before).

## Exams: emails to students; paper timetable clash checks (2026-12-22)

Exam cell flow audit, fixes 4 and 5 (step 10 "students are notified"; scheduling mistakes caught before hall tickets are printed). Fix 6 (SGPA/CGPA) was dropped: the university reports percentage and division only.

- **Migration:** none.
- **Emails (`lib/exam-notify.ts`, new; queued in the same transaction as the change, sent after commit by the exams service, in the background above 10):**
  - **Results published** (`exam_result_published_student`): each student's outcome ("Pass (72.50%, grade A)", "Fail: 2 papers not cleared (…)", "Absent", "Not permitted to sit …") and what they can do next: re-evaluation until the window closes (final and supplementary only), supplementary registration for failed, missed or not-permitted papers. All exam kinds. A student whose result is withheld gets the withheld email instead.
  - **Result withheld** (`exam_result_withheld_student`), with the reason and what is blocked. Only while results are published; withholding a withdrawn result emails on republishing.
  - **Result released** (`exam_result_released_student`), with the outcome as above. The release note is not sent.
  - **Hall ticket issued** (`exam_hallticket_issued_student`) and **held back** (`exam_hallticket_held_student`, with each reason and the next step: pay the fees, the ticket is then issued automatically; otherwise contact the exam cell). Sent only when a student's ticket state changes (none/held → issued, none/issued → held): on generate / re-check, override, the fees office re-check and the automatic re-check after a payment. Re-running with nothing changed emails nobody.
  - Address: the student record's email, else the login's. The person acting is told "Emailed n students. No email address for: …" (results, withhold, release, generate, override; the fees office "… and has been emailed").
  - **Configurable:** setting `exams.notify_by_email` (default on); each template can be deactivated on its own. Neither stops the change itself.
- **Clash checks (`paperScheduleProblems` in `lib/exam-rules.ts`; `timetabledPapers`, `assertPaperFits`, `getExamScheduleProblems` in `lib/exams.ts`):** saving a paper's date, time and room (`updatePaperSchedule`) and restoring a removed paper (`setPaperActive`) are refused when:
  - the date is outside the exam's start and end dates;
  - the same class (batch) has another active paper at an overlapping time, in this or any other scheduled / ongoing exam;
  - the room is used at an overlapping time by another class and the combined students exceed its capacity, or its capacity is not set (0) — the message says to set it;
  - the paper alone has more students than the room seats.
  Times overlap only when both papers have a start time; a paper without a duration takes its start minute. Students per paper: the class roster, or a supplementary paper's registrations. Changing an exam's start/end dates is refused while active papers would fall outside them. The exam page lists any clashes already saved ("Timetable clashes") and otherwise says what saving checks.
- **Interface changes:** `publishExam` returns `PublishOutcome` (tally + `emails`); `withholdResult`, `releaseResult`, `overrideHallTicket` return `{ examId, emails }`; `generateHallTickets` adds `emails`; `TicketRecheck` adds `emailed`. New pure helpers: `examDatesText`, `resultEmailLines`, `hallTicketEmailEvent`, `heldTicketNextStep`, `examEmailNote`, `ExamEmailNotice`, `papersOverlap`, `paperScheduleProblems`, `TimetabledPaper` (tests now 48 in `exam-rules.test.ts`).
- **Applied to the live DB on 22 Dec 2026 (targeted, insert-only):** the five templates and the setting. The full seed was not run.
- **Verified live (production build on a second port with `SMTP_DRIVER=mock` so no real email could go out; real forms posted with signed sessions as Super Admin user 1, Faculty user 10, student 58; 55 checks):** paper outside the exam's dates refused; theory and practical of the class overlapping refused, back-to-back accepted, clearing a date allowed; an internal exam's paper overlapping the final's refused, naming the other exam; a room seating 1 refused for 2 students; a room without capacity accepted for one class, then (another class's exam put in it) listed on the exam page as a clash, re-saving refused until the capacity was set, refused at capacity 1 and accepted at 40; an old clash listed on the page, restoring a removed paper into it refused, accepted once moved; shortening the exam's dates past its papers refused. Hall tickets: first generation held 34 for fees and emailed them (reasons and next step), 33 named as having no address; a re-run emailed nobody; clearing and re-owing the dues emailed "ready" and "held back"; override and the fees office re-check each emailed "ready". Publishing emailed 34 "Pass (80.00%, grade A+)" with the re-evaluation deadline; withhold emailed the reason without marks; release emailed the result without the release note; withholding after withdrawing emailed nobody, republishing sent the withheld email instead of the result; with the setting off, or the release template deactivated, release worked and emailed nobody. Every email was handled by the mock driver. Afterwards all test rows (exams, papers, tickets, marks, results, the overdue invoice, rooms, the extra batch, outbox rows, audit rows) were removed; all 127 tables match the snapshot taken before (row counts and max ids). `tsc`, lint, `npm test` (490/490) and `next build` pass.
- **Decisions:**
  - Internal exam results are emailed too; switch off by deactivating the template or the setting.
  - A room with no capacity set holds one class at a time. Setting the capacity allows classes to share it.
  - Clashes are refused, not warned about; papers saved before this are only listed.
- **Known gaps / TODO:**
  - Email only; SMS is not set up.
  - Two people saving clashing papers at the same instant could both succeed (no lock across exams); the exam page would then list the clash.
  - Students are not emailed about re-evaluation decisions or supplementary registration.

---

## Fees: daily late-fee job (2026-12-22)

Flow step 7: "Daily job applies LATE_FEE_RULE to overdue invoices (fine_amount)". Before this, a late fine was only worked out and billed when a payment was taken at the counter, so dues, the defaulter list, reminders and hall-ticket fee checks left the fine out until the student paid.

- **Tables changed:** `database/50_late_fee_accrual.sql` (additive; registered in `migrate.sh` and `run_all.sql`; mirrored by hand in `src/db/schema.ts`): `fee_installment.fine_billed DECIMAL(12,2) NOT NULL DEFAULT 0`, the gross late fine posted for that installment (any waived part is also in `waived_fine`). No backfill: no late fine had been billed on the live DB.
- **How fines are stored now:**
  - One running `invoice_line` per fined installment (`source='late_fine'`, `reference_id = installment_id`, positive amount), updated each day up to the rule's cap. The installment's `amount` grows by the same amount, so the counter collects it the same way as before.
  - A waiver is a separate negative `late_fine` line for each installment. The installment's `amount` goes down and `waived_fine` goes up. `invoice.fine_amount` is the net of all `late_fine` lines (unchanged `syncInvoiceFinancialsTx`).
  - Fine still to post = `min(cap, chargeable days × rate) − max(fine_billed, waived_fine)`, so a second run on the same day adds nothing, and a waived fine is never charged again. Days after a waiver can add a new fine, up to the cap (same rule as before).
- **Bug fixed:** `calculateApplicableLateFine` took away the invoice's whole `fine_amount` from the fine on the installments still unpaid. Once a fined installment was paid, the next overdue installment's fine stayed hidden until it grew past the old fine. Billed fine is now tracked per installment, and the `existingBilledFinePaise` parameter is removed.
- **Exported functions (`src/lib/billing.ts`):**
  - `accrueLateFinesTx(invoiceId, asOfDateIso, tx)` → `{ addedPaise, items[] }`. The caller holds the invoice lock and runs `syncInvoiceFinancialsTx` afterwards.
  - `waiveOutstandingLateFinesTx({ invoiceId, reason, actorUserId, asOfDateIso }, tx)` → `{ waivedPaise }`, audited as `fees.fine.waive`.
  - `runDailyLateFees({ asOfDateIso?, actorUserId? })` → `{ asOfDate, invoicesChecked, invoicesFined, totalFineAdded, failures[] }`. One transaction per invoice; audit `fees.late_fee.accrue` for each fined invoice and `fees.late_fee.run` for each run.
  - `getLastLateFeeRun()`.
  - `recordFeePayment` now posts any fine the job hasn't posted yet (`accrueLateFinesTx` as of the payment date), then waives when asked, then allocates.
  - `getStudentFeeAccount().applicableLateFine` gains `postedUnpaidFine` and `postedUnpaidByInstallment`. `totalFine` is now only the fine not yet posted.
  - `src/lib/billing-math.ts`: `calculateApplicableLateFine` installments take `billedFinePaise`; new pure `planLateFineWaiver`.
- **Routes and pages:**
  - `/fees/rules`: "Daily late-fee job" panel with the last run and a **Run late fees now** button (`fees.late_rule.edit`, `runLateFeesNowAction`).
  - `POST /api/internal/fees/late-fees/run`: `x-cron-secret` (`OUTBOX_CRON_SECRET`) or `fees.late_rule.edit`. Optional body `{"asOfDate":"YYYY-MM-DD"}`.
  - CLI: `npm run fees:late [YYYY-MM-DD]` (`src/scripts/run-late-fees.ts`). Exits 1 if any invoice failed.
  - Cash counter: the fine banner shows fine posted and unpaid plus any not yet posted. The waiver box shows whenever either is above zero, and ticking it takes the waived fine off the suggested amount.
- **Scheduling:** run the late-fee job before the reminders, so reminders include the fine:
  ```bash
  20 8 * * * cd /path/to/ERP && npm run fees:late   >> /var/log/erp-late-fees.log 2>&1
  30 8 * * * cd /path/to/ERP && npm run fees:remind >> /var/log/erp-fee-reminders.log 2>&1
  35 8 * * * cd /path/to/ERP && npm run outbox:send >> /var/log/erp-outbox.log 2>&1
  ```
- **Permissions / settings:** none new. Uses `fees.late_rule.edit`, `fees.fine.waive` and `fees.allow_late_fine_waiver`.
- **Verification:**
  - `npm test`: 492/492, including 2 new tests: per-installment tracking after a paid fined installment, same-day idempotency, no re-charge after a waiver, and the waiver limited to the unpaid balance.
  - `npx tsc --noEmit` and `npm run lint`: clean. `npx next build --webpack`: passes.
  - **Live DB: NOT YET APPLIED.** `erp_app` cannot run DDL. Apply `database/50_late_fee_accrual.sql` as root or `erp_migrator`, then run `npx tsx src/scripts/verify-late-fees.ts`. It runs accrual, a repeat run, growth, waiver and a counter payment on a real invoice inside one transaction, then rolls everything back.
- **Known gaps:** a plan regeneration moves posted fines (like all extras) into installment #1's amount, while `fine_billed` stays on the original installment. Totals stay right and the fine is not charged again, but the per-installment split of the fine is lost after a regeneration.

---

## Fees: reports — collection by head, scholarships pending, programme-wise dues (2026-12-22)

Flow reports: "defaulter list, collection by head, scholarship pending, programme-wise dues". The defaulter list and programme/year table already existed. Collection by head and scholarships pending were missing.

- **Tables:** none.
- **New files:**
  - `src/lib/fee-report-rules.ts` (pure; 6 tests in `src/lib/__tests__/fee-report-rules.test.ts`): `headBucketForLine`, `invoiceHeadWeights`, `splitPaiseByWeights`, `daysBetweenIso`, `toCsv`.
  - `src/lib/fee-reports.ts` (read only):
    - `getCollectionByHead({ fromDate, toDate, ayId?, programmeId?, yearNo? })` → `{ rows[{ key, label, collected, refunded, net }], totals }`.
    - `getScholarshipPendingReport({ ayId?, programmeId?, yearNo? })` → `{ awaitingDecision[], awaitingDisbursement[], totals }`.
  - `src/components/fees/fee-reports-extra.tsx`: `CsvButton`, `CollectionByHeadTable`, `ScholarshipPendingTables`.
- **`/fees/reports` (same permissions: `fees.report.view` or `fees.billing.view`):**
  - Renamed "Fee Reports".
  - Collection by fee head sits beside collection by mode.
  - Programme-wise dues now shows billed, scholarships & concessions, late fine, paid and due, not just paid and due.
  - Defaulter list unchanged, with a clearer title.
  - Two scholarship tables: awaiting a decision, and sanctioned but not yet received.
  - Every table has a CSV download (built in the browser from data already on the page, UTF-8 with BOM for Excel).
- **Decisions (my choices, open to change):**
  - **Collection by head is a proportional split.** A payment pays the invoice, not a head. Each payment (and each refund reversal) is split across the invoice's charges in proportion to what each head charges, after concessions given against that head. Scholarships and concessions not tied to a head reduce every head equally, so they don't change the split. Late fines form their own "Late fine" bucket; extra charges with no head go to "Other charges"; adjustments to "Adjustments". Largest-remainder rounding keeps the total equal to collection by mode, to the paisa. The split uses the invoice's lines as they are today, so a later charge can shift how an old payment is split.
  - Scholarships "awaiting a decision" = status `applied`, `returned` (or legacy `pending`), oldest first. "Not yet received" = an award (`sanctioned` / `disbursed` / `active`) with sanctioned > disbursed. Revoked, rejected and withdrawn rows are left out. Not filtered by date.
  - Family income is left off the report: report viewers include Office Staff, and income is visible only to scholarship reviewers.
- **Verification:**
  - `npm test` 498/498; `tsc`, `lint` and `next build --webpack` pass.
  - Live DB: `getCollectionByHead` for 2026–27 returned ₹34,000 under Tuition Fee, matching the payment table total. `getScholarshipPendingReport` ran; no scholarship rows exist yet.
  - The page needs `database/50_late_fee_accrual.sql` applied first, because the dues tables read `fee_installment`.
- **Known gaps:**
  - "Received" stays ₹0 until scholarship disbursements can be recorded (next fees step).
  - No per-head *dues* (outstanding by head); only collection by head.

---

## Fees: scholarship disbursements — sanctioned vs received (2026-12-22)

Flow step 10: "Track STUDENT_SCHOLARSHIP sanctioned vs disbursed". `student_scholarship.disbursed_amount` existed but nothing ever wrote to it.

**What a disbursement means here.** Every award is credited to the student's invoice when it is sanctioned (`appliedToInvoice = 1`, billing). A disbursement is the money the college then receives from the provider against that sanction. Recording one never changes the student's dues.

- **Tables:**
  - `database/51_scholarship_disbursement.sql` (additive; registered in `migrate.sh` and `run_all.sql`; mirrored by hand in `src/db/schema.ts`). New `scholarship_disbursement`:
    - `disbursement_id`, `student_scholarship_id` FK, `amount` (> 0), `received_on`.
    - `reference` (UTR / cheque / sanction order, required), `mode_id` FK `master_value` (`payment_mode`, optional), `note`.
    - `entry_token` CHAR(36), with UK(`entry_token`, `student_scholarship_id`): one form submission. A lump-sum release for many students shares one token, and a double-submitted form records nothing twice.
    - `status` (`recorded` | `cancelled`), `cancel_reason`, `cancelled_by`, `cancelled_at`, `created_by`, `created_at`, `updated_at`.
  - Never deleted; a mistaken entry is cancelled with a reason.
  - Writes `student_scholarship.disbursed_amount` (the sum of recorded rows) and its status: `disbursed` once fully received, back to `sanctioned` if a receipt is cancelled.
- **Exported functions:**
  - `src/lib/scholarship-disbursements.ts`:
    - `recordScholarshipDisbursements({ entryToken, receivedOn, reference, modeId, note, rows[{ studentScholarshipId, amountPaise }], actorUserId }, tx?)` → `{ count, totalPaise, duplicate }`. All or nothing; locks the awards `FOR UPDATE`; audit `fees.scholarship.disburse`.
    - `cancelScholarshipDisbursement({ disbursementId, reason ≥ 5 chars, actorUserId }, tx?)`, audit `fees.scholarship.disburse.cancel`.
    - `listSchemesWithAwards()`, `listAwardsForScheme(scholarshipId)`, `listScholarshipDisbursements({ scholarshipId?, studentScholarshipId?, limit? })`.
    - `DisbursementError`.
  - `src/lib/scholarship-disbursement-rules.ts` (pure; 6 tests): `validateDisbursement`, `awardStatusAfter`, `revokeBlockedReason`, `resanctionBlockedReason`, `normaliseReference`, `isAwardStatus`.
- **Rules:**
  - Amount > 0, and no more than sanctioned − received.
  - Received date not in the future and not before the sanction date.
  - Award must be `sanctioned` / `disbursed` / `active`.
  - Reference is 3–100 characters.
- **Billing changes (`src/lib/billing.ts`):**
  - `revokeStudentScholarship` refuses when money has been received (cancel the receipts first).
  - Re-awarding the same scheme (`awardStudentScholarshipTx` upsert) refuses an amount below what was received, and keeps status `disbursed` when the new amount is already fully received.
- **Routes and pages:**
  - `/fees/scholarships/disbursements` (`fees.scholarship.disburse` or `fees.scholarship.view`):
    - Totals; per-scheme sanctioned / received / pending.
    - Pick a scheme → entry table of its awards with money still to come: tick-all, amount defaulting to the pending amount, one date / reference / mode / note for the whole entry, live total, confirm before saving.
    - Receipts list, with Cancel (reason) for `fees.scholarship.disburse`.
    - `?award=<id>` pre-ticks one student.
  - Student fee account: each award shows received and pending, with a "record receipt" link. The Revoke button is hidden once money has been received.
  - `/fees/reports` scholarship table links to the page. Sidebar: "Scholarship Disbursements".
  - Actions: `src/app/(app)/fees/disbursement-actions.ts` (`recordDisbursementsAction`, `cancelDisbursementAction`).
- **Permission:** new `fees.scholarship.disburse` (in `FEES_PERMISSIONS` → Super Admin, Principal, Vice-Principal, Accountant). Office Staff can view the page through `fees.scholarship.view` but not record.
- **Verification:**
  - `npm test` 504/504; `tsc`, `lint`, `next build --webpack` pass.
  - **Live DB: NOT YET APPLIED.**
    1. Apply `50_late_fee_accrual.sql` and `51_scholarship_disbursement.sql` as root / `erp_migrator`.
    2. Run `npm run db:seed` so the non-super roles get `fees.scholarship.disburse`.
    3. Run `npx tsx src/scripts/verify-scholarship-disbursements.ts`. It creates a test scheme, awards ₹10,000 on a real invoice, then checks part receipt, duplicate form, over-pending refusal, full receipt → `disbursed`, the re-sanction guard, and cancel → back to `sanctioned`. All in one transaction, rolled back.
- **Known gaps / decisions for later:**
  - **Scholarships paid straight to the student (DBT)** are not modelled. Every award is still credited to fees at sanction. If the college has schemes where the government pays the student and the student then pays the fees, those awards need an option not to credit the invoice.
  - Receipts are not imported from a bank or provider file; they are entered by hand.

---

## Fees: refunds — excess payment, caution deposit, credit transfer (2026-12-22)

Flow step 9: "Handle REFUND (caution deposit, excess payment)". Before this a refund could only give back part of one payment. Two problems:
- **Hidden credit.** A scholarship or concession given after payment only reduces unpaid installments, and `getDues` clamps to zero, so the overpayment showed nowhere.
- **Refunding it broke the schedule.** The existing refund path takes the refund off the paid amount of installments, which turned settled installments back into dues (defaulter list, reminders, hall-ticket holds).

- **Tables:** `database/52_refund_kinds.sql` (additive; registered; mirrored by hand in `src/db/schema.ts`). `refund` gets:
  - `kind` ENUM(`payment` default, `excess`, `caution_deposit`, `credit_transfer`)
  - `adjustment_line_id` FK `invoice_line` (the deposit release line)
  - `target_enrollment_id` FK `enrollment` and `transfer_payment_id` FK `payment` (credit transfer)
  - KEY(`kind`, `status`)
  - `payment_id` stays NOT NULL: credit claims are tied to the newest payment(s) on the invoice, split across payments when one isn't enough.
- **Model:**
  - **Credit balance** = total paid − net bill (`getDues().creditBalance`, new). Credit kinds can claim only credit not already claimed by open (requested / approved) credit requests. Processing checks the credit still exists, since new charges can use it up.
  - **Caution deposit release** (`fees.refund.approve`):
    - For every refundable head (`fee_head.is_refundable`) still held (charged under that head less earlier releases), adds a negative `adjustment` line with that head and rebuilds the schedule.
    - The release first covers this account's dues. Only the credit it newly creates (never more than the deposit) becomes a `caution_deposit` refund request, if "send a refund request" is ticked; otherwise it stays as credit.
    - Deductions (damage, unreturned items) are added as extra charges before releasing. A release cannot be undone; rejecting the refund leaves the credit on the account.
  - **Credit transfer**: credit on one enrollment pays dues on the same student's other enrollment, e.g. a year-1 caution deposit against final-year dues.
    - Goes through the refund queue.
    - Processing posts a reversal on the source (mode `credit_transfer`) and a normal payment with its own receipt on the target (`recordFeePayment`, mode `credit_transfer`, idempotency key `credit_transfer_<refundId>`), then re-checks the target's hall tickets.
    - `credit_transfer` is deliberately not in the `payment_mode` master, so the counter never offers it. `paymentModeLabel` shows it as "Credit transfer (internal)" on receipts, reports and the account.
  - **Every processed refund (all kinds, including the old per-payment ones) now runs `rebalanceExistingEnrollmentScheduleTx`** after the existing deallocation. Refunding credit leaves settled installments settled; refunding a real payment still makes that amount due again.
- **Exported functions:**
  - `src/lib/refunds.ts`:
    - `getRefundOptions(enrollmentId)` → `{ creditBalance, openCreditClaims, availableCredit, deposit{ heads[], held }, otherEnrollmentsWithDues[] }`.
    - `requestCreditClaim({ enrollmentId, kind: 'excess' | 'credit_transfer', amountPaise, reason, targetEnrollmentId?, actorUserId }, tx?)`.
    - `releaseCautionDeposit({ enrollmentId, reason, requestRefund, actorUserId }, tx?)` → `{ releasedPaise, coveredDuesPaise, refundRequestedPaise, refundIds }`.
    - `RefundError`.
  - `src/lib/refund-rules.ts` (pure; 8 tests): `creditBalancePaise`, `openCreditClaimsPaise`, `pickPaymentsForCreditRefund`, `cautionDepositHeld`, `validateCreditClaim`, `paymentModeLabel`, `REFUND_KIND_LABELS`, `CREDIT_KINDS`, `CREDIT_TRANSFER_MODE`.
  - `src/lib/billing.ts`:
    - `rebalanceExistingEnrollmentScheduleTx` is now exported.
    - `decideAndProcessFeeRefund(params, tx?)` returns `transferPaymentId`.
    - `getDues` adds `creditBalance`.
    - Account and refund-list rows carry `kind`.
- **Audit actions:** `fees.refund.request.excess` / `.caution_deposit` / `.credit_transfer`, `fees.deposit.release`; `fees.refund.process` now includes `kind` and `transferPaymentId`.
- **Routes and pages:**
  - Student fee account: a new **Credit & caution deposit** panel (`src/components/fees/refund-options-panel.tsx`): credit balance with "refund to student" / "pay this student's other dues", and the deposit held per head with **Release deposit**. Shown only when there is credit, an open claim or a refundable head.
  - `/fees/refunds` shows the kind on each request. A transfer hides the payout mode and UTR fields, since no money leaves the college.
  - Actions: `src/app/(app)/fees/refund-actions.ts` (`requestCreditClaimAction` needs `fees.refund.request`; `releaseCautionDepositAction` needs `fees.refund.approve` and re-checks hall tickets). `processFeeRefundDecisionAction` re-checks hall tickets for the transfer target.
- **Permissions:** none new.
- **Verification:**
  - `npm test` 512/512; `tsc`, `lint`, `next build --webpack` pass.
  - **Live DB: NOT YET APPLIED** (needs 50, 51 and 52). Then run `npx tsx src/scripts/verify-refunds.ts`. On the first real invoice, inside one rolled-back transaction, it:
    - creates ₹5,000 credit with a concession, refuses ₹5,000.01, then requests and processes ₹5,000 and checks no installment shows as unpaid;
    - charges, pays, releases and refunds a caution deposit, and confirms it cannot be released twice.
  - Credit transfer is not covered by the script: the live data has no student with two enrollments.
- **Known gaps / for the next chunk:**
  - End-of-day cash close must leave out `credit_transfer` rows (both sides). Collection by mode shows them as "Credit transfer (internal)", +amount on the target and −amount on the source, netting to zero.
  - No student self-service for refunds (office-only, like admissions).

## Fees: end-of-day cash close and online settlement reconciliation (2026-12-22)

Flow step 6. Each collector closes their counter day against a denomination count. The close locks that collector-day. Gateway payouts are matched line by line to the online payments the ERP recorded.

- **Migration `database/53_day_close_settlement.sql`** (additive; registered in `migrate.sh` and `run_all.sql`; mirrored in `schema.ts`):
  - `cash_day_close`: one row per (`close_date`, `collector_user_id`), unique.
    - Status `closed` | `reopened`.
    - Snapshot: `summary` JSON by mode, `payment_count`, `expected_cash`, `counted_cash`, `variance`.
    - Count details: `denominations` JSON, `variance_reason`, `deposited_amount`, `deposit_ref`, `note`.
    - Who and when: closed / reopened by and at, plus `reopen_reason`.
    - Re-closing a reopened day updates the same row.
  - `gateway_settlement`: unique (`gateway_name`, `settlement_ref`); gross / fee / tax / net; `line_count`; `matched_count`; status `reconciled` | `exceptions`.
  - `gateway_settlement_line`: `gateway_ref`, amount / fee / tax, `payment_id` (UNIQUE, nullable, so a payment is settled at most once), `match_status` `matched` | `amount_mismatch` | `unmatched` | `duplicate`.
- **Model:**
  - **Counter money** means every payment row the collector posted (`received_by`) on that college date (`DATE(paid_on)`), refund pay-outs (negative rows) included.
    - Excluded: online gateway payments (`paid_online`) and both sides of internal credit transfers.
    - **Expected cash** = cash collected − cash refunds paid out. Other modes (UPI, card, cheque, DD, NEFT taken at the counter) are summarised for checking against the bank, and cheques/DDs are listed for the paying-in slip.
  - **Close:**
    - The collector counts notes and coins (₹500…₹1). A difference needs a reason (at least 5 characters).
    - Deposit cannot exceed the count; a deposit needs a slip number.
    - Closes of one collector are serialised with `SELECT … FOR UPDATE` on their `user_account` row.
  - **Lock:** once a day is `closed`, `recordFeePayment` refuses counter payments dated that day by that collector, and `decideAndProcessFeeRefund` refuses a non-transfer refund pay-out by that collector today. Online payments and credit transfers are never blocked. Error: "The cash book for … is closed for this collector."
  - **Reopen** (reviewer only, reason ≥ 5 chars) unlocks the day. The old snapshot stays visible, with a warning if the day's entries changed since it was closed.
  - **Settlement:**
    - Paste the gateway's report: a header with a reference column (`payment_id` / `order_id` / `reference` / `ref` / `transaction_id` / `utr`) and `amount`; `fee` and `tax` optional; comma- or tab-separated; quoted cells OK.
    - Each line is matched to `paid_online` payments by `payment.transaction_ref` or `payment_gateway_order.gateway_order_ref`. Results: amount differs, not found, repeated in the file, or already settled.
    - The settlement is `reconciled` only if every line matched and gross − fee − tax equals the bank credit; otherwise `exceptions`. A repeated gateway + settlement ref is refused.
- **Exported functions:**
  - `src/lib/day-close-rules.ts` (pure; 7 tests): `DENOMINATIONS`, `isCounterMoney`, `summariseCounterDay`, `denominationTotalPaise`, `validateDayClose`, `parseSettlementCsv`, `matchSettlementLines`, `settlementTotals`.
  - `src/lib/day-close.ts`:
    - `getCollectorDay(userId, date, tx?)`.
    - `closeCollectorDay(input, tx?)` and `reopenCollectorDay(input, tx?)`.
    - `assertCounterDayOpenTx`.
    - `listCollectorsForDate`, `listUnclosedDays(30)`, `listRecentCloses`.
    - `DayCloseError`.
  - `src/lib/settlements.ts`:
    - `recordSettlement(input, tx?)`.
    - `listSettlements`, `getSettlementLines`.
    - `listUnsettledOnlinePayments(3)` and `countLateUnsettled(3)`.
    - `SettlementError`.
- **Audit actions:** `fees.dayclose.close`, `fees.dayclose.reclose`, `fees.dayclose.reopen`, `fees.settlement.record`.
- **Routes and pages:**
  - `/fees/day-close`:
    - Everyone with access sees their own day: the mode summary, the cheque/DD list, all entries, and a denomination count form (`src/components/fees/day-close-form.tsx`) that shows the running total and difference.
    - Reviewers can also pick a date and collector, see every collector's status for the day and the days not closed in the last 30 days, and reopen a closed day.
  - `/fees/settlements`: record form, settlement list, line-by-line detail (`?id=`), and online payments awaiting settlement, flagged when over 3 days old.
  - Fees hub has tiles for both; the Settlements tile warns when payments are overdue. Sidebar has "Day Close" and "Online Settlements".
  - Actions are in `src/app/(app)/fees/day-close-actions.ts`.
- **Permissions:**
  - `fees.dayclose.review` (see and close anyone's day, reopen) and `fees.settlement.manage`, both added to `FEES_PERMISSIONS` (Super Admin, Principal, VP, Accountant).
  - A collector with `fees.payment.collect` can close only their own day.
  - **Run `npm run db:seed` to grant them to non-super roles.**
- **Verification:**
  - `npm test` 519/519; `tsc`, `lint`, `next build --webpack` pass.
  - **Live DB: NOT YET APPLIED** (needs 50, 51, 52 and 53). Then run `npx tsx src/scripts/verify-day-close.ts`. On the first real invoice, inside one rolled-back transaction, it checks that:
    - a ₹100 cash payment shows in expected cash;
    - a short count with no reason is refused;
    - an exact close locks the day, refusing a second close and a new counter payment;
    - an online payment still goes through;
    - reopen needs a reason; after reopening, a payment works and re-closing reuses the row;
    - a settlement matches the online payment and flags an unknown ref as an exception;
    - a duplicate settlement ref is refused.
- **Known gaps:**
  - Settlement refunds/chargebacks from the gateway are not modelled (a negative line is rejected by the parser).
  - Settlements cannot be edited or deleted once saved. To correct one, record the right one under a new ref and note it.
  - Cash refunds approved by someone other than the collector paying them out count against the processor's drawer (`received_by` of the reversal row).

## Fees: fix — negative invoice lines and refund rows were counted as zero (2026-12-22)

Found by the live checks once migrations 50–53 were applied. `toPaise` (`src/lib/fee-calc.ts`) turns any negative value into 0. That is right for user input, but these sums use it over stored rows that are negative on purpose:
- late-fine waivers and caution-deposit releases (negative `invoice_line` rows);
- refund reversals (negative `payment` rows).

**What went wrong:**
- A waived fine stayed in `invoice.fine_amount`.
- A released deposit created no credit and could be released again.
- The day-close expected cash and collection-by-head would have left out cash refunds.

**Fix:** new `toSignedPaise` (keeps the sign; tested), used in:
- `syncInvoiceFinancialsTx` (fine and base/extras sums);
- the schedule rebuild's extras sum and gross sum;
- collection-by-head (line weights and payments);
- caution-deposit held (two places);
- day-close payment sums (three places).

`toPaise` itself is unchanged.

**Live data:** no active negative lines or payments existed, so no stored invoice was wrong.

**Verification:**
- All four live verify scripts pass: late fees, scholarship disbursements, refunds, day close.
- `npm test` 520/520; `lint` and `build` pass.

## Library: reading lists, membership renewal, damage charges, stock verification (2026-12-22)

Checked the librarian flow against what was built on 19 Dec. Already in place: issue (loan rules per member type, book limit, due date), return with the overdue fine on the fee invoice, holds filled on return, adding books and copies with accession numbers and racks, and lost copies charged at price. This chunk adds the missing periodic work and two desk improvements.

- **Migration `database/54_library_ops.sql`** (additive; registered in `migrate.sh` and `run_all.sql`; mirrored in `schema.ts`):
  - `course_reading_list`:
    - Columns: `course_id`, `book_id`, `kind` (`required` | `recommended`), `note`, `is_active`, audit columns.
    - Unique (course, book). Entries are switched off, never deleted.
    - Backfilled from `book.course_id` as "recommended". `book.course_id` stays as the book's main subject; saving a book with a main course also puts it on that course's list.
  - `stock_verification`:
    - Columns: `title`, `scope_category_id`, `scope_rack` (prefix), `status` (`open` | `closed`), started/closed by and at, counts filled at close (`expected`, `found`, `missing`, `marked_lost`), `note`.
  - `stock_verification_scan`:
    - Columns: `verification_id`, `accession_no`, `copy_id` (NULL for an unknown number), `scanned_by` and `scanned_at`.
    - Unique (verification, accession no).
  - Damage charges need no schema change: they are `library_fine` rows with reason `damaged`.
- **Rules (`src/lib/library-ops-rules.ts`, pure; 9 tests):**
  - **Damage charge on return:** "no charge", "repair amount" (must be positive and no more than the replacement price), or "replacement" (copy price, else `library.lost_book_charge`).
    - Billed exactly like overdue and lost fines: the same member types, onto the fee invoice, or left "Not billed" if billing fails.
  - **Membership:**
    - State is no expiry / valid / expiring (within `library.membership_warn_days`, 30) / expired.
    - A new member gets the current academic year's end date as expiry (`library.membership_validity` = `academic_year_end`, the default; `none` = never expires). Existing members keep their dates; members with no expiry stay that way.
    - Bulk renewal moves every active member's expiry to the chosen date if it is earlier. It skips blocked members, students without an active enrollment, inactive staff, and members with no expiry.
    - The suggested date is the next academic year's end, else a year after the current one ends. The date must be after today and within 5 years.
  - **Stock verification:**
    - Scope is the whole library, one category or a rack prefix.
    - Copies that are available, on hold or damaged are expected on a shelf. Results:
      - found;
      - missing (expected, not scanned);
      - on loan (accounted for);
      - scanned but on loan in the system;
      - scanned but lost or withdrawn (found again);
      - found outside the scope;
      - unknown accession numbers.
    - Closing can mark missing copies lost: only available or damaged ones, re-checked under a row lock. Held copies are never marked.
    - One open verification at a time; repeat scans are ignored; a closed verification takes no more scans.
- **Services:**
  - `src/lib/library-ops.ts`:
    - Reading lists: `listReadingListCourses`, `getReadingList`, `getBookReadingLists`, `saveReadingListEntry(tx?)`, `removeReadingListEntry(tx?)`, `getMyReadingLists`, `searchBooksForList`.
    - Members: `listMembers`, `suggestedRenewalDate`, `bulkRenewMemberships(tx?)`.
    - Stock verification: `listVerifications`, `startVerification(tx?)`, `getVerification(id, tx?)`, `recordScans(tx?)`, `closeVerification(tx?)`.
    - Reading-list reads return nothing until migration 54 is applied, so My Library and the book page keep working.
  - `src/lib/library.ts`:
    - `returnBook` takes `damageCharge` and returns `damage`.
    - `defaultMemberValidTill` is used when a member is created.
    - Catalog course filter matches the main subject or the reading list.
- **Audit actions:** `library.reading_list.add` / `.update` / `.remove`, `library.member.bulk_renew`, `library.stock.start` / `.mark_lost` / `.close`; `library.return` now records `damageCharge` and `damageKind`.
- **Routes and pages:**
  - `/library/reading-lists`: course list with counts. The selected course shows its books with on-shelf/total copies; required/recommended can be changed, books removed, or a book searched and added.
  - `/library/members`: filters (expired, expiring soon, no expiry, all), type and name search, and the bulk renewal form (needs a confirm box).
  - `/library/stock`: start a verification; scan box (a scanner's Enter adds a new line, or paste a list); live counts; collapsible lists for each result; close with an optional "mark missing copies lost"; history.
  - Book page: a "Reading lists" section to add the book to a course or remove it.
  - My Library: "Reading lists for your courses this year", from the curriculum for the student's programme and year. It shows required/recommended, on loan to you, reserved, on the shelf, and a Reserve button when no copy is in.
  - Issue desk:
    - The return box has a "Returned damaged?" panel with the charge choice.
    - A member search that exactly matches one admission no. or employee code (a scanned ID card) opens that member directly.
    - The cursor waits in the accession box, ready for the next scan.
  - Hub cards and sidebar entries for Reading Lists, Members and Stock Verification. Actions are in `src/app/(app)/library/ops-actions.ts`.
- **Permissions:** none new.
  - Reading lists: view with `library.catalog.view`, edit with `library.catalog.manage`.
  - Members: `library.member.manage`.
  - Stock verification: `library.catalog.manage`.
- **Settings:** `library.membership_validity` and `library.membership_warn_days`. The code falls back to the defaults; `npm run db:seed` adds them to the settings screen.
- **Verification:**
  - `npm test` 529/529; `tsc`, `lint`, `next build --webpack` pass.
  - **Live DB: NOT YET APPLIED** (needs 54). Then run `npx tsx src/scripts/verify-library-ops.ts`. Inside one rolled-back transaction it checks:
    - reading list add / change / remove (kept) / re-add;
    - bulk renewal renews an expired member and leaves out a blocked one;
    - stock verification: start (a second is refused), scan two copies plus an unknown number, ignore a repeat scan, check the found/missing lists, close marking missing copies lost, refuse scans after closing.
  - The damage charge on return is covered by unit tests and the type checker only: `returnBook` runs its own transaction, so the script cannot roll it back. Test it by hand: issue a book, return it as damaged with a repair charge, and check the fine on the student's invoice.
- **Known gaps:**
  - No barcode label printing.
  - Staff are not charged for damage, matching overdue and lost fines (`library.fine_member_types`).
  - Teachers cannot edit reading lists for their own courses; only library staff with `library.catalog.manage` can.
  - A closed verification's lists are recalculated from current copy statuses; the counts stored at close are the record.
- **Live DB: migration 54 applied by the user (2026-12-22).** `verify-library-ops.ts` passes. It now adds its own test book with 4 copies inside the rolled-back transaction, because the live library has no books yet.
- **Verified live (running dev server, signed sessions for Super Admin user 1, student user 57 and Faculty user 10; real page forms submitted over HTTP; 52 checks):**
  - All seven library pages load for the librarian.
  - **Catalog:** a book is added with BSN101 as its main course and 3 copies by accession range.
  - **Reading lists:**
    - The main course put the book on BSN101's list as Recommended; it was changed to Required from the book page, still as one row.
    - The course page shows 3/3 on the shelf.
    - The book was found by search on BSN102, added there, then removed (row kept with `is_active = 0`).
  - **Issue desk:**
    - The exact admission no. NC-2026-0001 opened the member directly. Issuing created the member with expiry 03/08/2027, the academic year end.
    - A ₹600 repair charge (more than the ₹500 replacement) and a repair with no amount were refused, and the loan stayed open.
    - A damaged return with ₹75 repair: a `damaged` fine (invoiced), the invoice total rose by exactly ₹75, and the copy was set aside as damaged. A normal return charged nothing.
  - **Members:**
    - An expired member is listed under Expired (1) and cannot borrow.
    - Bulk renewal is refused without the confirm box; with it, 1 member was renewed to 03/08/2027.
  - **Student and teacher:**
    - The student's My Library shows BSN101's list with the book as Required and "2 on the shelf".
    - The student and Faculty user 10 (no library rights) were sent to /403 from stock, members and reading lists.
  - **Stock verification (rack UIT-R1):**
    - 1 copy plus 1 unknown number scanned. Counts showed 3 expected, 1 found, 2 not scanned, and the unknown number was listed.
    - Closing was refused without the confirm box. Closing with "mark lost" marked 2 copies lost; the scanned copy stayed available. A closed verification shows no forms.
  - Every action left its audit entry.
  - **Clean-up:** all test rows (book, copies, member, loans, fine, invoice line, reading-list rows, verifications, scans) and their 16 audit entries were removed. Student 33's invoice and instalments are byte-identical to before, and user 57's `must_change_password` was restored to 1.
- **Fixes found while testing:** the scan message counted unknown accession numbers as scanned copies ("2 scanned" for 1 copy + 1 unknown); it now says "1 copy scanned. Unknown: …". A repeated unknown number is no longer reported as unknown again.
- `npm test` 529/529 and lint pass after the fixes.

## C18: paper attendance sheet scanning (OMR) (2026-12-22)

- **What:** the teacher prints the class's sheet from the ERP and puts a cross in the box of each absent student in class. They then photograph the sheet with a phone, or scan it. The ERP reads the crosses and pre-fills the register: crossed = absent, blank = present. The teacher checks the highlighted rows and saves; nothing is written until Save.
- **Choices (user):**
  - Sheets are ERP-printed (fixed boxes, corner squares, code strip), not free-form handwriting.
  - One class per sheet.
  - The teacher reviews before saving.
- **Migration 55** (`database/55_attendance_sheet_scan.sql`; additive; registered in `migrate.sh` / `run_all.sql`; mirrored in `schema.ts`):
  - `attendance_sheet` holds one printed register: offering, slot, section and date, an optional session, the start/end time and type for ad-hoc classes, and the heading. The roster is frozen as JSON in print order, because box positions depend on that order. It also stores the page count.
  - `attendance_sheet_scan` holds one photo of one page: the image file name, the read result (ink, mark and box corners per box) and absent/unclear counts. Its status is `read` or `applied`, and it links to the session it was saved into. Scans are never deleted.
- **Reading engine:**
  - `src/lib/attendance-sheet-rules.ts` (pure) holds:
    - the A4 layout in mm: 4 × 8 mm corner squares; a 40-square code strip (24-bit sheet id, 4-bit page, CRC-12); 56 boxes per page in 2 columns; at most 16 pages;
    - homography, ink classification, and the prefill rules.
  - `src/lib/attendance-sheet-omr.ts` uses `sharp`, now a direct dependency. It renders each page as SVG and reads a photo:
    1. Apply EXIF rotation, then compare each pixel with its local mean, so shadows don't count as ink.
    2. Find the square blobs, then try sets of 4 in every orientation.
    3. Decode the code strip (the CRC must pass) and score how well the printed box outlines line up. The best mapping wins.
    4. Measure the ink inside each box with a looser test, so light pencil still counts: ≥ 0.10 is absent, ≤ 0.035 present, anything between unclear.
  - Reads straight scans and photos that are tilted, upside down or sideways, small/dark/noisy (JPEG 60), blurred, or 700 px wide, in about 30–60 ms.
- **Prefill rules:**
  - crossed → absent; blank → present.
  - An unclear box keeps the current mark and is flagged.
  - A student on approved leave keeps leave/on-duty; a cross there is flagged.
  - Students added after printing are flagged "not on the sheet"; students on unscanned pages are flagged "page missing".
  - A later scan of a page replaces an earlier one.
- **Service** `src/lib/attendance-sheets.ts`:
  - print or reuse a sheet (same class, date, roster and heading);
  - process an upload: read the photo, check the person may take that class (`canTakeAttendanceFor`) or correct it (`canEditLockedAttendance`), store the JPEG under `UPLOAD_DIR/attendance-sheets`, and audit (`attendance.sheet.print`, `.scan`, `.apply`);
  - build the review for the take page, check that scans match the register, and link scans when the register is saved.
- **UI:**
  - **Take page:** a "Paper register" panel with Print sheet and Scan sheet photo (phone camera, or several photos/scans).
  - **After a scan:** the register is pre-filled. A teal panel shows the counts and the photo, with every box outlined: red crossed, amber unclear, green blank. Tapping a box jumps to the student. Rows to check are outlined amber with a reason badge, and a "show only students to check" filter is available. If pages are missing, the panel asks for the next page.
  - **Class list:** a "Marked a paper sheet?" scan card. The sheet's code finds the class by itself.
  - **Print page** `/attendance/sheets/[id]/print`: A4 portrait, zero margin, with how-to steps.
  - **Photos:** served by `/api/attendance/sheet-scans/[id]/image` (same access rule; a refusal returns 404). A saved register lists its sheet photos.
- **Browser:** shrinks photos to ≤ 2400 px JPEG before upload (the server limit is 5 MB).
- **Save:** `saveAttendanceAction` takes `sheetScanIds`, checks they are of this class and date, saves with `attendance_mode = 'sheet'`, and marks the scans applied.
- **Verification:**
  - Unit tests: `src/lib/__tests__/attendance-sheet.test.ts` has 23 tests:
    - code round-trip and every single-bit error rejected;
    - layout, homography, prefill and leave handling, multi-page prefill and re-scans;
    - 7 simulated photos, including blur;
    - a small stray dot comes out "unclear", not absent;
    - page 2 identified;
    - errors for an unknown sheet, no corners, a tiny image and a non-image.
  - Helper: `__tests__/sheet-photo-sim.ts` makes a perspective-warped, shadowed, noisy JPEG from the SVG.
  - `npm test` 552/552; tsc, lint and build pass.
  - **Live DB: NOT YET APPLIED** (needs 55). Then run `npx tsx src/scripts/verify-attendance-sheets.ts`. In one rolled-back transaction it:
    - prints a sheet for a real class today, and re-printing reuses it;
    - uploads a simulated photo with students 1 and 3 crossed;
    - checks that the review marks exactly those two absent and refuses another date;
    - saves the register in mode `sheet` and links the scan.
    It deletes its test photo.
- **Known limits:**
  - Only ERP-printed sheets can be read. A cross must be clearly inside the box; a pen works best.
  - A very faint hairline pencil cross in a badly blurred photo reads as blank, so the photo should be in focus. The review shows the photo for that reason.
  - One class per sheet; at most 896 students (16 pages).
  - A sheet printed before a student joined the class does not list them; they are flagged to mark by hand.

## Programmes: intake removed; semesters 0 = year-wise (2026-12-22)

- **Decision:** the ERP no longer tracks intake seats. The college knows its sanctioned intake and manages it by hand. No seat limit, seats-left figure or intake override anywhere.
- **Tables:** none changed. `programme.intake_seats`, `merit_list.seats_available`, `merit_list.intake_override_reason` and `admission_application.intake_override_reason` stay in the schema (never drop columns) but are no longer read or written.
- **Removed from pages:** intake field, column and "Total approved intake" on `/core` (Programmes tab) and `/core/programmes`; intake in `/core/structure`; intake and seats-left tiles on `/admissions/merit` and `/admissions/merit/[id]`; the Principal's intake override box; the intake badge, override box and disabled-when-full admit button on `/admissions/applications/[id]` (now a plain "N admitted in <year>" count).
- **Removed from rules:** the admit seat check (`ADMIT_INTAKE_FULL`) and the merit approval seat check (`validateMeritApproval`, `seatsLeft` in `admission-rules.ts` and their tests). The programme row lock in `admitStudent` and `decideMeritList` stays: it still serialises section capacity, admission numbers and merit decisions.
- **Renamed:** `countIntakeUsed` → `countFreshAdmissions` (`lib/admissions.ts`); `getIntakeSummary` → `getAdmissionCounts` returning `{ admitted, approvedAwaiting }` (`lib/merit.ts`).
- **"Shortlist top N"** now defaults to all applied/waitlisted applicants not on a pending list.
- **Permission removed:** `student.admit.override_intake` (from `permissions.ts` and the live DB: permission 1455 and its grants to roles 1, 2, 37; audit log 1203).
- **Semesters:** the programme forms say "Year-wise programme? Keep it 0." (add form now defaults to 0). Lists, structure and the curriculum builder show "Year-wise" instead of "0 semesters". Behaviour is unchanged: 0 already meant year-wise.
- **Verification:** `tsc`, eslint on changed files, `npm test` 550/550 and `next build` pass.

## Rooms & Labs removed (2026-12-22)

- **Decision:** the ERP no longer manages rooms or labs. Timetable classes and exam papers have no room.
- **Tables:** none dropped. `room`, `timetable_slot.room_id` and `exam_schedule.room_id` stay but are no longer read or written (no rooms existed; no slot or paper had one).
- **Removed pages and links:** `/core/rooms` (page and `createRoom` / `updateRoom` / `toggleRoomActive`), sidebar "Rooms & Labs", the Rooms link on `/core`, "Active Rooms" on `/core/structure`, `listRoomsWithTypes` and `rooms` in `getCollegeStructureTree` (`lib/structure.ts`).
- **Timetable:** a room is no longer required for theory classes (`slotRequirementError` checks the teacher only); room clashes are gone (`detectSlotClashes` checks batch/section and faculty); the "By Room" view and the room pickers are removed; a room change no longer splits a slot (`planSlotEdit`). Room no longer shown on my classes, student timetable, substitutions, take attendance or the dashboard.
- **Exams:** papers are scheduled by date, time and duration only; the hall capacity checks and the per-paper student count are gone (`paperScheduleProblems`, `timetabledPapers`, `updatePaperSchedule`). The Room column is removed from the hall ticket, student exam page and invigilation duties.
- **Permissions removed:** `core.room.view/add/edit/deactivate` and the `structure.room.*` aliases (live DB: permissions 427–430 and their grants to roles 1 and 2).
- **Masters and templates:** the `room_type` master (5 values) removed from the defaults and the live DB; "Room: {{room_name}}" removed from the `substitute_assigned` email in the defaults and the live template. Audit log 1204 keeps the removed rows.
- **Verification:** `tsc`, eslint, `npm test` 548/548 and `next build` pass; `/core/rooms` returns 404 on the dev server.

## Masters review: new values, blood group list, locked system values (2026-12-22)

- **New values** (`c1-defaults.ts` and the live DB, audited as `master_value.seed`). These are suggested defaults, not INC rules; all are editable.
  - `document_type`: domicile_cert, entrance_allotment, anti_ragging_affidavit, gap_affidavit, income_cert.
  - `relation`: grandparent, uncle_aunt, other.
  - `level`: pg, other.
  - `cert_type`: fee_loan ("Fee Certificate (for bank loan)"), with default wording in `lib/certificates.ts` and an editable `cert_template_fee_loan` template. It says the fee schedule is enclosed; it does not print fee amounts.
  - `disciplinary_action_type`: debarred_exam, rustication. These are records only; neither blocks hall tickets or logins.
- **New master `blood_group`** (A+ … O−). Blood group is now a dropdown on the application wizard, application edit and admit forms, and the student profile edit. Saves check the value against the list (`resolveBloodGroup`, `getBloodGroupOptions` in `lib/masters.ts`) and set `student.blood_group_id`. Labels are limited to 5 characters (the column width). No existing data needed converting.
- **Locked system values** (`lib/master-locks.ts`, tested): values the code depends on can be renamed but not hidden. Covers all application and enrollment statuses; attendance statuses present/absent/leave/on_duty/late; session types and hour components theory/practical/clinical (+ internship); slot types theory/lab/clinical/free; staff types teaching and clinical_instructor; leave_applies_to; payment mode cash. `toggleMasterValueActive` refuses to hide them; the Masters page tags them "Used by system" and hides the Hide button.
- **Decided against:** an admission quota master. The college has no quotas.
- **Verification:** `tsc`, eslint, `npm test` 551/551 and `next build` pass.

## System Settings review: page rebuilt, missing settings added, number formats (2026-12-22)

- **Settings page rebuilt** (`/core/settings`). Settings are grouped by module (Attendance, Admissions, Exams, Clinical, Fees, Leave, Library, Grievances, Feedback, Discipline, Training, Number formats, System), with plain names, help text and a control suited to each one:
  - on/off buttons and number boxes with limits and units;
  - dropdowns for fixed choices and for fee heads (active heads only, with a warning when the stored head doesn't exist);
  - time and web-address boxes;
  - number formats with an example of the next number;
  - a student/staff grid for library loan rules and tick boxes for who pays library fines;
  - required documents as a Not needed / Required / Any one of dropdown per document type, for all programmes and per programme (with "use the list for all programmes").
  - Fee due dates and clinical marks link to their own pages.
- **Code:** the list of editable settings lives in `lib/settings-registry.ts` (pure, tested in `settings-registry.test.ts`). `saveSystemSetting` (free-form JSON) is replaced by `saveSetting` and `saveRequiredDocuments` in `core/actions.ts`, which:
  - accept only listed keys and check every value against its limits;
  - check fee heads against active fee heads;
  - store the module from the registry;
  - audit through `setSetting`.
  The "add a new setting" form is removed. A stored key not in the registry would show in a read-only "Other" list; there is none today, because `fees.due_day_of_month` is edited on Fee rules.
- **Attendance recompute:** saving the theory or practical minimum, or "count leave as present", re-checks exam eligibility for all enrolments.
- **Redirect fix:** `err`/`ok` in `core/actions.ts` now put `?error=`/`?notice=` before any `#anchor`, so the banner shows after saving a setting.
- **Missing settings added** (defaults and live DB, audited `setting.create`):
  - `attendance.lock_after_hours` = 24;
  - `library.membership_validity` = academic_year_end;
  - `library.membership_warn_days` = 30.
  The code read all three already but fell back to built-in values.
- **Changed values** (defaults and live DB, audited `setting.update`):
  - `attendance.min_percentage_theory` 75 → 80 (INC), with the code fallbacks in `lib/attendance.ts` also changed to 80; attendance summaries were recomputed.
  - Admission number `KNC-{YEAR}-{SEQ4}`: the prefix comes from the institution name and is editable.
  - Roll number `{PROG}-{YEAR}-{SEC}-{SEQ3}`: it now includes the programme, because roll numbers are unique per batch and two programmes starting the same year would otherwise clash.
  - Existing admission and roll numbers are unchanged.
- **`{PROG}`** now uses `programmeShortCode` (`lib/student-utils.ts`), which drops "Nursing" (B.Sc Nursing → BSC, GNM → GNM, Post Basic B.Sc Nursing → PBBSC).
- **Fee heads added** (seed and live DB, audited `fee_head.create`): Disciplinary Fine and Training Fee. The discipline and training settings already pointed to these names, but the heads did not exist.
- **Go-live reminder:** `auth.app_base_url` is still `http://localhost:3000`, and the page warns about it. Set it to the real address before go-live, or links in emails won't open.
- **Verification:**
  - `tsc`, eslint, `npm test` 569/569 and `next build` pass.
  - `/core/settings` renders for admin on the dev server; the stored required-documents choices preset correctly.
  - All 60 live keys are covered.

## Message Templates review: page rebuilt, turning a template off no longer breaks actions (2026-12-22)

- **Template list** (`lib/template-registry.ts`, tested in `template-registry.test.ts`). Every template the ERP uses is listed with:
  - a plain name, its group, when it's sent and who gets it;
  - the placeholders the code fills in, and the ones that must stay (login details: `{{username}}`, `{{temp_password}}`; password reset: `{{reset_url}}`).
  - A test checks that the defaults and the list match and that every certificate type has wording.
- **Templates page rebuilt** (`/core/templates`).
  - Templates are grouped (Login, Admissions, Classes, Attendance, Clinical, Exams, Fees, Leave, Certificates/grievances/discipline/scholarships, Certificate wording), each a collapsible card with tags: Email / Text message / Certificate, On / Off, Edited.
  - New editor (`components/core/template-editor.tsx`):
    - placeholder buttons that insert at the cursor;
    - a red note when a required placeholder is missing (saving is refused on the server too) and an amber note for placeholders the ERP doesn't fill in;
    - a preview per template with sample values and the real college name;
    - an SMS length counter;
    - "Discard changes" and "Reset to default" (`resetMessageTemplate`, audited `template.reset`).
  - Removed: the email/SMS dropdown (the code decides the channel; saving no longer changes it) and the single preview box (`components/template-preview.tsx` deleted).
  - After saving, the page reopens the same card (`?open=<code>#tpl-<code>`).
  - Templates in the database that the ERP no longer uses are listed read-only under "Not used by the ERP".
- **Turning templates off:**
  - Login details and password reset can't be turned off. Turning off login details used to make every admission and new user fail.
  - A fee reminder template used by an active reminder rule can't be turned off until the rule changes.
  - Substitute assigned, staff leave decision and student leave decision now just stop the email when off (`queueMessageIfActive` / `isTemplateActive` in `lib/messaging/outbox.ts`); before, the action itself failed.
- **Fee reminders:**
  - SMS reminders now use "Fee reminder by text message" (`reminderTemplateFor` in `lib/reminder-rules.ts`) instead of sending the full email text as SMS. If that template is off, SMS reminders are skipped.
  - Rule and manual-reminder pickers list only fee reminder email templates (`listActiveReminderTemplates`, checked in `reminder-actions.ts` via `isFeeReminderEmailTemplate`), shown by plain name.
  - SMS still needs a provider; none is set up.
- **Certificate issued email:**
  - It used `generic_notice` with wording fixed in code ("Certificate Issued (BONAFIDE)").
  - It now has its own editable template `certificate_issued`, which uses the certificate's name and links to Certificates.
  - `generic_notice` is no longer used. It was removed from the defaults; the live row is kept and listed as not used.
- **Certificate wording:**
  - Added Course Completion wording (`cert_template_course_completion`, also in `DEFAULT_CERT_TEMPLATES`). It had been printing a generic text.
  - The Certificates page link now opens the wording section.
- **Wording changes:**
  - Overdue fee reminder subject "URGENT: Overdue Fee Payment Warning…" → "{{institution_name}} — Fee overdue: Installment #… for …", with a calmer last paragraph.
  - The live "re-submit a document" email still told applicants to upload at `{{portal_url}}` and sign in. Applicants have no portal (admissions are office-only) and the link was never filled in, so it was reset to the default ("submit a fresh copy to the admissions office").
- **Live DB** (all audited): created `cert_template_course_completion` (297) and `certificate_issued` (298); updated `fee_reminder_overdue`; reset `application_document_reupload` (185).
- **Verification:**
  - `tsc`, eslint, `npm test` 579/579 and `next build` pass.
  - `/core/templates`, `/fees/reminders/rules`, `/fees/reminders/send` and `/students/certificates` render for admin on the dev server.

## Users & Logins review: access follows the person, new passwords sign out everywhere (2026-12-22)

- **Logins follow their record** (`lib/users/account-sync.ts`; pure rules in `account-sync-rules.ts`, tested in `account-sync.test.ts`):
  - **Staff:** marking a staff record inactive on the staff profile switches its login off; marking it active switches it on again (`updateStaffProfile`).
  - **Students:** setting a student's status to Dropped switches the login off; any other status switches it on. Passed-out students and alumni keep access for results and certificates (`updateStudentBasics`).
  - **Last Super Admin:** that login is never switched off this way.
  - **Email:** a changed email on the staff or student record becomes the login email, unless another login already uses it (then the save says so). A cleared email leaves the login email alone.
  - Each change is audited (`user.set_status` with a reason, `user.email_update`) and mentioned in the save message.
- **Sessions:**
  - The login cookie now carries a keyed fingerprint of the password hash (`passwordFingerprint` in `lib/auth/session.ts`), checked on every request in `getSessionUser`.
  - Changing a password, resetting it by email link, or an admin setting a new one signs the user out on every other device. Changing your own password keeps the current device signed in with the same "remember me" choice (`renewSessionAfterPasswordChange`).
  - No schema change was needed; switching a login off already ended its sessions on the next request.
  - Cookies from before this change are refused once, so everyone signs in again once.
- **Role safety on the Users page:**
  - `createUser` and `updateUserRoles` now use `checkRoleGrant`, like the Staff page (active roles only; only a Super Admin can give Super Admin).
  - The Student role can't be given here, and a student's login roles can't be changed here; students get logins on admission.
- **New actions:**
  - `updateUserContact`: a login's email and phone; a linked staff or student record gets the same; email must be unique; audited `user.contact_update`.
  - `linkUserToStaff`: links a login that belongs to nobody to a staff member without a login; audited `staff.link_login`. The login takes the staff email if it has none, and is switched off if the staff record is inactive.
- **Users page** (`/core/users`, now "Users & Logins"):
  - Each login shows who it belongs to: the staff name and designation, or the student name and admission number (both link to the record), or "Not linked".
  - A warning shows when a left staff member or dropped student still has a login switched on.
  - Search also covers name, employee code and admission number. There are filters for role, staff/student/not linked, and on/off.
  - Last sign-in shows as dd/mm/yyyy, hh:mm IST, alongside "must change password".
  - A "No email: can't use Forgot password" note shows where it applies.
  - The add form is folded away and points to Staff for staff and admission for students. Wording is plain, and Outbox numbers appear only when an email didn't go.
- **Live data, unchanged:** `mir` (HOD) and `principal` still belong to no staff record. Add them on the Staff page, then use "Link to a staff member".
- **Verification:**
  - `tsc`, eslint, `npm test` 585/585 and `next build` pass.
  - The sync helpers were run against the live DB in a rolled-back transaction: switch off/on, unchanged, last-Super-Admin kept, email taken/updated/cleared.
  - On the dev server, old-format and wrong-password cookies redirect to /login and the new cookie is accepted.
  - `/core/users` renders with every filter.

## Roles & Permissions review: safer role editing, payroll removed, Warden off (2026-12-22)

- **Rules** (`lib/role-rules.ts`, tested in `role-rules.test.ts`): plain module titles, permission labels without internal names, built-in role detection, default permissions per role, and `roleChangeProblem`.
- **Who may change what** (enforced in `applyRolePermissions` in `core/actions.ts`, used by save, reset and copy):
  - A Super Admin may do anything.
  - Anyone else can't change a role they hold.
  - They can't give login or role management (`core.user.*`, `core.role.*`).
  - They can give only permissions they have themselves.
  - The Super Admin role can't be limited or switched off.
- **Student role:** can't be switched off, because every student would lose access. Its card warns that anything ticked goes to every student.
- **New actions:**
  - `updateRoleDetails`: rename a custom role, or edit any role's description. Built-in role names (`ROLE_NAMES`) stay because the code looks roles up by name (Student, HOD).
  - `resetRolePermissions`: back to the built-in defaults.
  - `createRole` can start from a copy of another role's permissions (not Super Admin).
  - All audited (`role.update`, `role.permissions_reset`, `role.permissions_copy`).
- **Switching a role off** shows how many people hold it and that they lose its permissions straight away; switching it off happens in a second step.
- **Page** (`/core/roles`):
  - Each role is a card with these tags: Everything always / Built-in / Custom / Off / Edited from default. It also shows how many of the 247 permissions it has and how many people hold it (linking to Users filtered by role).
  - New permission editor (`components/core/role-permission-editor.tsx`):
    - plain labels with the code in small type, grouped into plain-language modules with "n of m" counts;
    - a search box and "Tick all / Clear all" per module (for the permissions shown);
    - the Save button shows how many changes are pending, with "Discard changes".
  - After saving, the same role card reopens.
- **Dropped from the plan (item 4, automatic "view"):** many actions are deliberately given without the matching view, because they cover only the person's own items. Examples: applying for your own leave without seeing everyone's leave, verifying log books of rotations you supervise, students submitting assignments. The pages accept the action permission, so an automatic view would have widened access.
- **Payroll removed** (out of scope; see the memory decisions):
  - Removed in code: the `/staff/payroll` page, `savePayroll`, the Staff home card and sidebar entries, the pay history on the staff profile and My Profile, `PAYROLL_VIEW_DEPARTMENT`, and the permissions `staff.payroll.view`, `.view.department` and `.edit` (definitions, descriptions, role defaults).
  - The `payroll` table stays (empty).
  - Live DB: the 3 permissions and their 10 grants were deleted, audited `permission.remove` with the old rows.
- **Warden:** removed from the built-in roles (no hostel module). The live role is switched off, not deleted (audited `role.set_active`), and its 3 grants are kept.
- **Accountant description:** now "Fees, billing, receipts and refunds" (code and live DB).
- **Verification:**
  - `tsc`, eslint, `npm test` 595/595 and `next build` pass.
  - The live DB has 247 permissions matching the code, and every built-in role matches its defaults.
  - On the dev server, `/core/roles` renders, `/staff/payroll` returns 404, and `/staff` and My Profile render.

## Core completeness: overview and setup checklist, Principal and letterhead, test email, data import (2026-12-22)

- **`/core` is now an overview** (`core/page.tsx` rewritten):
  - The old tabbed "Core & Access" page and its duplicate forms are gone, and `core.module.css` is deleted.
  - Cards per area (College, Configuration, People & access, Monitoring), with live counts, link to the dedicated pages and are filtered by permission.
  - Old `/core?tab=…` links redirect to the dedicated pages.
  - The sidebar gains "Overview & Setup" (shown to anyone with a Core page) and "Data Import".
  - In `core/actions.ts`, `back()` no longer defaults to `/core`; every action names its own page.
- **Setup checklist** on the overview, for holders of `core.setting.view`:
  - The pure rules are in `lib/setup-checklist-rules.ts`, tested in `setup-checklist-rules.test.ts`. The facts loader is `lib/setup-checklist.ts`.
  - 15 checks:
    - College details: details complete, with too-short values such as affiliation "A" counted as missing; logo; Principal's name.
    - Academic set-up: the current academic year covers today; departments; programmes; an active batch, a curriculum and this year's fee structure for each programme; holidays in the current year.
    - Clinical: hospitals.
    - People & access: staff-role logins not linked to a staff record; at least 2 Super Admins.
    - Email & go-live: email working (driver, SMTP host, last email status); `auth.app_base_url` not localhost.
  - Each open item links to the page that fixes it.
- **Principal's name:**
  - Stored as system setting `institution.principal_name` (no schema change), edited on Core → Institution and saved by `saveInstitution` through `setSetting`, which audits it.
  - It is hidden from the Settings page's "Other" list.
  - The planned "short code" was dropped: the numbering patterns already hold "KNC".
- **Letterhead** (`lib/letterhead-rules.ts` pure + `lib/letterhead.ts`):
  - The letterhead has: name; address; a contact line (Tel, email, website); a registration line (Council Reg. No., Affiliated to); and the logo, converted to a small JPEG with `sharp` and cached. Only files in `/uploads/` are read.
  - `lib/pdf.ts` gained `buildPdf(pages)` with lines and JPEG images; the old builders wrap it.
  - Typographic characters (—, ·, ₹, curly quotes, accents) now print as ASCII stand-ins instead of "?".
  - Certificate PDF: letterhead, plus a signature rule with the Principal's name and "Principal" (falls back to "Principal / Authorized Signatory").
  - Fee receipt PDF: letterhead, plus an "Authorized Signatory / Cashier" line.
  - The on-screen receipt uses the same letterhead with the logo; `getReceiptPrintData` now also returns the website and affiliation.
- **Test email** on `/core/outbox` (`sendTestEmailAction`, needs `core.outbox.manage`):
  - It sends one plain email straight away, to the current user's email by default, logged in the Outbox and audited (`outbox.test_email`).
  - It reports "sent", or the SMTP error.
- **Data Import** (`/core/import`, new permission `core.import.manage`, Super Admin only by default):
  - `lib/import/spreadsheet.ts` reads CSV (quotes, `;` or tab, BOM) and Excel .xlsx (first sheet) with Node's zlib, so no new package. Rejects .xls and other formats; 2 MB cap.
  - `lib/import/import-rules.ts` (pure, tested in `import-rules.test.ts`):
    - Column lists for students (26) and staff (15), with loose header matching and aliases.
    - Cell readers: dd/mm/yyyy, yyyy-mm-dd and Excel date numbers; Indian mobile; gender; yes/no; blood group spellings.
    - Per-row checks: names are matched to programmes, batches (by name or start year, only open ones), sections, masters, departments, designations, staff types and roles. Existing admission numbers and employee codes are skipped, so re-uploading is safe. Duplicates within the file and taken roll numbers are caught.
    - Login rules: email needed; email not already used; the role must be grantable (never Student or Super Admin).
  - `lib/import/import.ts` saves each row in its own transaction, as admission and staff creation do:
    - Students: student, guardian, permanent address, enrollment in the current year at the given year of study, roll number (given, or the next one), leave balances, an optional fee invoice from the fee structure, and an optional login with the credentials emailed.
    - Staff: staff, faculty profile for teaching staff and clinical instructors, this year's leave balances, and an optional login with the given role.
    - Audited per row (`student.import`, `staff.import`) and per run (`import.students`, `import.staff`).
  - Page and UI (`components/core/import-wizard.tsx`):
    - Upload, then check: a preview with Ready / Skip / Fix per row and the reason. Nothing is saved until "Import".
    - On Import, every row is checked again against the live DB.
    - The page also has a column guide, the live lists of allowed values, and a blank CSV template download (`/core/import/template`).
- **Live DB:** `core.import.manage` was added through the permission sync and granted to Super Admin (audited `permission.add`), giving 248 permissions.
- **Verification:**
  - `tsc`, eslint, `npm test` 631/631 and `next build` pass.
  - The import was run end-to-end against the live DB inside a rolled-back transaction, with 3 student rows and 2 staff rows:
    - Student logins, roll numbers, guardian, address, enrollment, fee invoices, staff faculty profile, roles, queued credential emails and audit rows were all correct.
    - The bad row got 3 clear reasons.
    - Nothing was left behind.
  - On the dev server:
    - `/core` shows the checklist (7 of 15 done on the live data); `?tab=` links redirect.
    - Institution, Outbox, Import, the template download, and the certificate and receipt PDFs all render; the PDFs were checked visually.

## Academic Years: get-ready list, safe switching, copy leave rules (2026-12-22)

- **Rules** (`lib/academic-year-rules.ts`, pure, tested in `academic-year-rules.test.ts`):
  - Suggested name from the dates (2027-28, or 2027 within one calendar year).
  - Next year's suggested dates (the day after the latest year ends, for one year less a day).
  - Date and name checks: both dates required; end after start; at most one year and at least about ten months; the name must match the dates.
  - Year order: newest first; the previous year; current, upcoming or past.
  - `yearReadiness` gives the "Get ready" list. `switchWarnings` gives the warnings shown before switching. `planLeaveRuleCopy` decides which leave rules to copy: staff rules by designation, student rules by programme and year of study; rules already in the year are skipped.
- **Loader** (`lib/academic-years.ts`), per year:
  - active students; active class offerings; staff and student leave rules; holidays;
  - programmes with no fee structure; programmes with no batch starting in the year's first calendar year;
  - batches still active in the previous year, i.e. not promoted yet.
- **Actions** (`core/actions.ts`):
  - `createAcademicYear`:
    - Dates are now required and the name is filled from the dates if left blank.
    - The institution is taken automatically.
    - The "Set current" tick on creation is gone, so a new year is never made current by accident.
  - `updateAcademicYear`: the same checks, audited with old and new values.
  - `setCurrentAcademicYear`:
    - It needs `confirm=1`; without it, it sends the user to the confirmation view.
    - It switches in one transaction, audited with the previous and new year.
    - It then creates staff leave balances for the new year (`ensureStaffLeaveBalancesForAcademicYear`, carrying forward from the year before).
  - New `copyLeaveRulesToYear` (needs `staff.leave_rule.add` and/or `student.leave_rule.add`; copies only the kinds the user may add). It is audited `leave_rule.copy_year` with the source rule ids.
- **Page** (`/core/academic-years`, rewritten):
  - A collapsible "How the year changes, step by step" guide.
  - The add form is pre-filled with the next year's dates; the Institution dropdown is gone.
  - Each year is a card: name, dates as dd/mm/yyyy, and a Current / Upcoming / Past badge. Its numbers: students, classes, fee structures, leave rules, holidays.
  - Upcoming years get a "Get ready" list with links (fee structures, leave rules, holidays, intake batch, promotions from the previous year, classes and timetable), plus a "Copy leave rules from …" button.
  - "Make current…" opens a confirmation: what changes, what doesn't (no student is moved), and warnings. The warnings cover: not started or already ended; going back to an earlier year; students not promoted; no students; missing leave rules, fees, classes or holidays. Switching is still allowed after the warnings.
  - "Change dates or name" is folded away; past and current years carry a caution note.
- **Verification:**
  - `tsc`, eslint, `npm test` 644/644 and `next build` pass.
  - `/core/academic-years` renders on the dev server with live numbers (2026-27: 2 students, 1 class, GNM fees missing, 28 staff and 21 student leave rules, 0 holidays). The add form is pre-filled with 04/08/2027 to 03/08/2028 (2027-28).
  - The upcoming-year card and the confirmation view were not seen live, because no second year exists. Their logic is covered by the unit tests.

## Structure Tree review: programmes first, real numbers, no duplicate batches (2026-12-22)

- **Batch rules** (`lib/batch-rules.ts`, pure, tested in `batch-rules.test.ts`):
  - `duplicateBatchProblem`: a programme has one batch per starting year. Creating or editing is refused if any other batch (open or closed) has that programme and start year; a closed one gets "reopen it instead". Reopening is refused while another open batch has that year.
  - `batchYearOfStudy`: the batch's year of the course in a given academic year (or not started / finished).
  - `ordinalYear` and `batchDisplayName`: the years are added to the name only if the name doesn't already show them.
- **Admissions → Batches actions:** the duplicate check was added to `createBatch`, `updateBatch` and `toggleBatchActive` (reopen). `createBatch` now also refreshes `/core/structure`. The existing closed duplicate (batch 36, no students) is left as is.
- **`getCollegeStructureTree`** (`lib/structure.ts`), additive: each department also gets the head's staff name (`headStaffName`) and its active staff count; the tree gets `currentEnrollments`, the current year's active enrollments by batch, section and year of study.
- **Page** (`/core/structure`, rewritten):
  - The description no longer mentions "facilities"; the header uses the letterhead's "Council Reg. No. … | Affiliated to …".
  - The header shows counts of programmes, students this year and departments.
  - Programmes come first, showing length, year-wise or semesters, department and students this year. An amber note appears when a programme has no open batch.
  - Open batch cards show:
    - the year of study (from actual enrollments, else from the start year) "in 2026-27";
    - the student count;
    - the coordinator, or "not assigned" in amber;
    - section fill (students / capacity, amber when full) and students without a section;
    - a "Students →" link to the student directory filtered by batch.
  - Closed batches are folded under "n closed batch(es)".
  - Departments are a compact table: HOD by staff name, or the login name with "(login has no staff record)"; active staff count; linked programmes.
- **Verification:**
  - `tsc`, eslint, `npm test` 649/649 and `next build` pass.
  - `/core/structure` renders on the dev server with live data: BSC Nursing 2026-2030 is in 1st year in 2026-27 with 2 students and no coordinator; 1 closed batch is folded; GNM shows "No open batch"; mir is shown as having no staff record.

## Masters review: labelled settings, more locks, auto codes, plain descriptions (2026-12-22)

- **Catalogue** (`lib/master-catalog.ts`, pure, tested in `master-catalog.test.ts`):
  - Every list has an area and a plain-English description. The areas are Admissions & student records, Attendance & timetable, Courses & exams, Clinical training, Student welfare, Staff, Fees, Calendar & notices, and Other.
  - Lists whose values carry settings (`master_value.extra`) describe them as labelled fields:
    - attendance status: counts as present / approved leave / on duty;
    - attendance session type: counts towards theory or practical;
    - re-evaluation type: fee in ₹, blank means free;
    - clinical shift: shift length in hours;
    - clinical work type: needs a file upload, maximum marks;
    - procedure level: counts towards the required number;
    - checkup type: needed before clinical postings, doses needed, valid for (months);
    - disciplinary action: asks for a fine / suspension dates;
    - grievance category: restricted.
  - `buildMasterExtra` reads the fields back. It keeps settings the page doesn't know, removes a setting whose number box is left empty, and checks ranges.
  - `codeFromLabel` makes a unique code from the label.
  - The Aadhaar `sensitive` flag is not read anywhere (all document numbers are masked), so it gets no field and is left as stored.
- **Locks** (`lib/master-locks.ts`):
  - Added address type `permanent`, levels `10th` and `12th`, document `aadhaar`, and both re-evaluation types.
  - Document types that Settings → Admissions requires (`docCodesNeededForAdmission` in `admission-rules.ts`, `documentTypesNeededForAdmission` in `lib/masters.ts`) can't be hidden. This also covers the last active option of a "one of these" group.
- **Actions** (`core/actions.ts`):
  - `createMasterValue` and `updateMasterValue` no longer take raw JSON; they use the labelled fields.
  - The code is optional on create and is made from the label.
  - `toggleMasterValueActive` refuses to hide documents that admission needs.
- **Page** (`/core/masters`, workspace rewritten):
  - Lists are grouped by area and searchable, with a "settings" tag on lists that have them.
  - The header shows the area, description and what each setting means.
  - Add form: label, code auto-filled (editable, "can't be changed after saving") and the list's settings.
  - Each row has label, position and settings inline. The code appears as small grey text. Badges show "Used by system" or "Needed for admission". Read-only viewers see a short settings summary.
- **Live data** (audited as user 1):
  - The `category` list was renamed "Social Category (Caste)".
  - All list descriptions were replaced with the catalogue text, so no "extra.*" wording remains.
  - The re-evaluation and re-totalling fees (placeholder ₹500 and ₹200) were cleared to blank, i.e. free until the college sets them.
  - Seed defaults in `c1-defaults.ts` were changed to match.
- **Clinical rotations:**
  - New `components/clinical/shift-hours-fields.tsx`: picking a shift fills "Duty hours per day" with the shift's length. The box stays editable, and a note shows if it differs.
  - It is used on the New rotation form and the rotation edit form; the edit form now also shows each shift's hours.
- **Core overview:** the Masters card no longer mentions "leave types", which are not a master list.
- **Verification:**
  - `tsc`, eslint, `npm test` 660/660 and `next build` pass.
  - `/core/masters` renders for re-evaluation, shifts, attendance, documents and category with live values: shift hours 6/6/12/8, fees blank, and "Needed for admission" on the 10th and 12th marksheets.
  - The rotation form could not be seen live, because no hospital/area with an MoU exists yet.

## Outbox review: secrets hidden, receipts sent, correct times, retry all, plainer page (2026-12-22)

- **Secrets** (`lib/messaging/outbox-rules.ts`, pure, tested in `outbox-rules.test.ts`):
  - `redactSecrets` hides "Temporary password: …" / OTP lines and `token=` / `code=` / `otp=` / `key=` values in links.
  - The Outbox page always shows the masked text.
  - `deliverClaimedRows` saves a masked copy of the body once a message is sent, because the one-time password or link is no longer needed.
- **Fee receipts:**
  - `recordFeePayment` now returns `outboxIds` (the queued `fee_receipt_issued` email).
  - The counter payment action, `finalizeOnlineGatewayOrder` and the refund credit-transfer path dispatch them after the transaction commits. Before, receipt emails waited in the queue until someone pressed "Send Queued Now".
- **Times:**
  - `sent_at` is now written with the database clock (`CURRENT_TIMESTAMP`), like `created_at`. It used to be written in UTC on a database running in IST, so "Sent" showed 5½ hours before "Created".
  - The page shows both as dd/mm/yyyy, hh:mm in India time. `dbClockOffsetMinutes()` reads the database's offset from UTC, so this stays right on a server set to UTC.
- **Retry all failed:** `retryAllFailed` (up to 200, audited `outbox.retry_all`) and `retryAllFailedOutboxAction`.
- **Page** (`/core/outbox`, rewritten):
  - Status line for email: the server and From address, a warning in test (mock) mode or when no server is set, and a note on Gmail's ~500/day limit.
  - "SMS not connected" card.
  - Status tabs with counts (Waiting / Sent / Failed / Cancelled) and search by email address or subject.
  - Rows show:
    - the template's plain name;
    - what the message was about (`relatedLabel`, with links for receipts, clinical rotations and grievances);
    - plain error text (`friendlyOutboxError`);
    - "Tried N times" only when more than once.
  - The "Send waiting now (n)" and "Retry all failed (n)" buttons appear only when there is something to send or retry.
- **Live data** (audited as user 1):
  - The 7 stored `sent_at` values moved +330 minutes onto the database clock (`outbox.fix_sent_time`).
  - The 6 sent password-reset and login-details emails were masked (`outbox.redact_secrets`).
  - The 3 stale failed emails (24, 42, 43: two expired reset links and one login-details email from before SMTP was set up) were cancelled.
- **Not changed:** the database server's own time zone (SYSTEM = IST on this machine). Other tables' `created_at` follow it. Choosing the server time zone at go-live is listed with the go-live items.
- **Verification:**
  - `tsc`, eslint, `npm test` 667/667 and `next build` pass.
  - `/core/outbox` renders with live data: tabs All 10 / Sent 7 / Cancelled 3, times such as 16/12/2026, 09:22 → Sent 09:23, and every password and reset token shown as ••••••.
  - Search for "gmail" in Sent works.

## Audit Log review: readable entries, filters, CSV, India time, Exam Cell access removed (2026-12-22)

- **Rules** (`lib/audit-view-rules.ts`, pure, tested in `audit-view-rules.test.ts`):
  - `AUDIT_AREAS` holds 11 areas: Sign-ins, Users & roles, Setup, Admissions & students, Curriculum & attendance, Exams, Fees, Clinical, Staff & leave, Discipline & grievances, and Library/training/notices. Each matches by action prefix or record kind.
  - `describeAuditAction` names about 30 actions by hand (sign-ins, payments, marks, results, role changes…) and builds the rest from verb plus record, e.g. "Switched off department".
  - `entityLabel` names record kinds in words; `auditEntityHref` links students, receipts, grievances, clinical rotations and exams.
  - `auditChanges` lists changes field by field: only changed fields when there is a before and after, every field for a new record. Values are readable (Yes/No, lists).
  - `changesAsText` gives the CSV form.
  - `istDateToDbTime` converts the From/To dates onto the database clock.
- **Shared time helpers:** `lib/db-clock.ts` (`dbClockOffsetMinutes`) and `lib/db-time.ts` (`formatDbTimeIst`) were moved out of the Outbox code. Both pages use them; the Outbox modules re-export them.
- **Queries** (`lib/audit-view.ts`):
  - `readAuditFilters` covers search, person (including "system"), area and From/To dates.
  - The search also looks inside the before/after values, so a receipt number or a student's name finds entries.
  - Also added `loadAuditEntries` and `listAuditPeople`.
- **Page** (`/core/audit-log`, rewritten):
  - The filter bar has search, Person, Area and From/To, with a count of matching entries.
  - Rows show:
    - When: dd/mm/yyyy, hh:mm in India time. The old "Time (UTC)" label was wrong, because the database clock runs in IST.
    - Who, with the network address (local shown as "this computer").
    - What happened, in words, with the record (linked where a page exists).
    - The changes field by field with before → after; the raw JSON is under "Technical details".
- **CSV download** (`/core/audit-log/export`):
  - It uses the same filters, up to 10,000 rows, and is audited as `audit.export`.
  - Cells starting with = + - @ are prefixed so Excel won't treat them as formulas.
- **Access:** `core.audit.view` was removed from the Exam Cell defaults (`permissions.ts`) and from the live Exam Cell role (audited `role.permissions_change`). Super Admin, Principal and Vice-Principal keep it.
- **Go-live (not done; needs root):** remove UPDATE/DELETE on `audit_log` from the app's database account so the log can't be altered. The `verify-c*` dev scripts that clean up their own audit rows would then need the root account.
- **Verification:**
  - `tsc`, eslint, `npm test` 675/675 and `next build` pass.
  - On the dev server:
    - the page shows 324 entries;
    - Area "Sign-ins" with 01/12–22/12 gives 47 entries (Signed in / Signed out / Failed sign-in);
    - searching "RCP-2096" finds the 3 payments and 1 reprint;
    - System + Fees gives 9.
  - The CSV download for sign-ins has 47 rows with India times.

## Dashboard rebuild for staff and admins: to-dos first, today, correct attendance rule (2026-12-22)

- **New order (staff view):**
  1. Alert strip
  2. Needs your attention
  3. Today
  4. Fees
  5. Academics
  6. Notices and recent activity
  7. College at a glance
  8. Quick actions

  The student view is unchanged apart from the greeting.
- **Header:** the greeting uses the person's name (staff or student record, else the username). The date is shown on top. The disabled "Export overview" button was removed.
- **Alerts** (`loadDashboardAlerts`, shown only when something is wrong):
  - no current academic year, or the current year has ended;
  - active hospitals with an expired MoU;
  - Core setup checklist incomplete ("College setup is 7 of 15 done").
- **Needs your attention:** clickable tiles, each opening its list. Tiles with zero are hidden, and "All clear" lists what is being watched. The tiles are:
  - admission applications still open (applied/shortlisted/waitlisted/approved);
  - staff leave;
  - student leave waiting for this user (all for the Principal level; otherwise batches they coordinate, or batches without a coordinator in departments they head);
  - certificate requests pending;
  - re-evaluations pending;
  - clinical log entries to verify;
  - open grievances;
  - scholarship applications;
  - fee defaulters;
  - MoUs ending within 30 days;
  - failed emails.
- **Today:**
  - timetabled classes today across the college and how many have attendance taken (holidays and free periods excluded; current year only);
  - students on clinical duty (active postings covering today);
  - staff on approved leave today, with names;
  - fees collected today, excluding reversals.
- **Fees:** the same panels, with recent payment dates as dd/mm/yyyy and the "All payments" link pointing to Fee reports instead of /core.
- **Academics:**
  - **Fix:** the attendance watch now uses each course's exam eligibility from the attendance summary, which follows the college's theory and practical minimums (80%/80%). It used to use a fixed 75%.
  - The header shows the rule in use. Each student appears once, with their lowest percentage and how many courses they are short in.
  - Messages are now accurate: "No attendance has been taken this year yet" or "Everyone meets the attendance rule".
- **Recent activity:** plain-English action names and India times, reusing the Audit Log helpers.
- **College at a glance:** students on roll by programme × year of study, plus staff (teaching / other). The old six head-count tiles (departments, programmes, active users…) and the always-true "All departments active" text were removed.
- **Quick actions** (`QUICK_ACTIONS`):
  - Now: New admission, Record a payment, Find a student, Take attendance, Certificates, Post a notice, Enter marks, Add staff, Staff leave, Staff attendance, Issue & return.
  - Dropped: Departments, Programmes, Issue disciplinary action, Internships, Audit log.
- **Footer:** the hard-coded "● Data services healthy" line was removed.
- **Code:**
  - `lib/dashboard-staff.ts` holds the new loaders.
  - `lib/dashboard-access.ts` gained the sections `admissions`, `studentLeave`, `certificates`, `reevaluations`, `outbox`, `clinicalToday`, `staffOnLeave` and `setup`, each with its permissions.
  - New styles were added to `page.module.css`.
- **Verification:**
  - `tsc`, eslint, `npm test` 677/677 and `next build` pass.
  - Rendered on the dev server:
    - as admin: setup alert 7/15, "All clear", Today tiles, fees with 16/12/2026 dates, attendance rule 80%/80%, plain-English activity, the BSc Nursing year-1 table and the new shortcuts;
    - as Faculty (kalvin): only their to-dos (student leave, clinical logs, MoUs), Today classes and clinical duty, and their shortcuts.
  - The Principal, HOD and student logins could not be rendered, because each must change its password first.

## 2026-12-23 — Header bar rebuilt

The top bar was a placeholder: a hard-coded "Academic year 2026–27", a developer "DB online · N tables" badge, the login name, and only a Logout button. Phones and tablets had no way to open the menu.

- **Header (`components/app-topbar.tsx`):** sticky at the top of every page. It now shows:
  - **Search:** "Find a student" (opens the student directory filtered by `q`) for anyone with `student.profile.view`. Without that permission, people with `staff.profile.view` get "Find a staff member". People with neither get no search box.
  - **Academic year:** the real current year (`academic_year.is_current`). It links to Academic Years for people who can view them, and says "No current academic year" if none is set.
  - **Notices bell:** shows the unread count and links to `/communication`.
  - **User menu:** the person's name (from their staff or student record), roles, username and email, plus links to My profile (staff or student, whichever applies; not shown for Super Admin), Change password and Sign out.
- **Phones and tablets:** the new `components/mobile-nav.tsx` adds a menu button that opens the sidebar as a slide-in drawer (`AppSidebar variant="drawer"`). The drawer closes when you navigate, tap the backdrop or press Escape. The college logo and name show in the header at those sizes.
- **Sidebar:** sticky on desktop, so the menu stays in place while the page scrolls. The "Platform C1" developer footer was removed.
- **Change password:** `/change-password` now also works when the password change is voluntary; before, it redirected anyone who wasn't forced to change. A voluntary change returns to the page with a "Your password has been changed" message and a link back to the dashboard. Other devices are signed out, as before.
- **Removed:** `components/health-badge.tsx`. The `/api/health` route itself is kept.
- **Code:** `lib/user-display.ts` (`displayNameFor`, `initialsOf`). The layout now loads the current year and the display name.
- **Verification:**
  - `tsc`, eslint, `npm test` and `next build` pass.
  - On the dev server:
    - Admin sees the student search, the 2026-27 chip linking to Academic Years, the bell, and the menu with Change password and Sign out.
    - Faculty (kalvin) sees "Kalvin Clarke · Faculty", the 2026-27 chip with no link, and My profile.
    - Searching "kalvin" finds the student.
    - `/change-password` opens as a voluntary change.

## 2026-12-23 — Main menu (sidebar) redesigned

**Problems fixed**
- The menu scrolled away with the page, leaving an empty column.
- It was a plain white list with no grouping.
- It always took up 256px of the screen.

**Desktop**
- **Position:** the menu is now `position: fixed`, so it never scrolls with the page. A spacer in the page layout keeps content clear of it.
- **Folded by default:** a 72px icon rail.
  - Hovering opens it to full width over the page, after a short delay so it doesn't flicker; moving away folds it again.
  - Keyboard focus also opens it.
  - "Keep menu open" (at the bottom) pins it open and pushes the page over. This choice is remembered in the `erp_sidebar` cookie (`lib/sidebar-pref.ts`), read by the `(app)` layout so there is no flash on load.
- **Look:**
  - Dark navy panel (#13232f) in the dashboard palette.
  - The current section has a sky-blue edge bar and highlight; the current page within it is a solid blue pill.
  - Sub-items hang off a thin guide line.
  - Unread notices show as a count when open and as a dot when folded.
  - Thin, quiet scrollbar (`.sidebar-scroll` in globals.css).
- **Groups** (`NAV_GROUPS`): sections are grouped under headings; anything not listed falls under "More". Folded, the headings show as short dividers.
  - Top: Dashboard, Notices.
  - Students: Admissions, Students, Attendance, Hours.
  - Teaching: Curriculum, Academics, Assignments, Clinical, Exams, Training & Internship.
  - Finance: Fees.
  - Campus: Library, Feedback, Grievances, Discipline.
  - Administration: Staff & Faculty, Core & Access.
- **Current page kept in view:** the menu scrolls itself so the current page's entry is visible.

**Phones and tablets**
- The menu drawer uses the same dark design.
- It is now rendered through a portal on `document.body`: the header's `backdrop-blur` had been trapping the fixed overlay inside the 64px header.

**Verification**
- `tsc`, eslint, `npm test` 677/677 and `next build` pass.
- Headless Brave screenshots against the dev server:
  - folded, hover-open and pinned, as admin and as Faculty;
  - on a long page scrolled 1,500px, the menu stays in place;
  - at 400px wide, the menu button opens the full-height drawer.

## 2026-12-23 — Core & Access overview: less to read

The page had too much text, about 2,100px of it on a laptop: 15 checklist lines, each with a sentence, then 13 cards, each with a description. It is now about 1,000px, and every line can be read at a glance.

**Setup panel**
- A progress ring (7/15) with the heading "Finish setting up · N steps left".
- Only the steps that are not done are listed, one line each: the task ("Upload the college logo"), a short fact ("No active batch for GNM.") and a button named after where it goes ("Batches →"). The `CHECKLIST_GROUPS` headings are no longer shown.
- The reason a step matters ("These print on certificates and receipts.") moved behind an ⓘ that shows on hover or keyboard focus.
- Finished steps shrink to one "Done ✓ College logo ✓ Academic year …" row.
- When everything is done, the whole panel becomes a single green "Setup complete" line.

**Area cards**
- The 13 description cards became four compact lists: College, Configuration, People & access, Monitoring. They sit four across on wide screens and two across on tablets.
- Each row has an icon, a name, one short figure and a chevron. The figures:
  - Institution: "Incomplete" (amber).
  - Departments, Programmes, Users: "6 active", "2 active", "8 active".
  - Academic Years: "2026-27", or "None current" (amber).
  - Masters: "33 lists". Templates: "41 on". Roles & Permissions: "11 roles".
  - Outbox: "N failed" (red), "N waiting" or "All sent".
  - Audit Log: "70 in 24 h".
- The old descriptions are kept as each link's hover text.

**Code**
- `ChecklistItem` (`lib/setup-checklist-rules.ts`) gained three fields:
  - `task`: the to-do wording;
  - `label`: a short name for the Done row;
  - `why`: the reason, split out of `detail`, so `detail` is now just the fact.
- A test covers the new fields.

**Verification**
- `tsc`, eslint, `npm test` 678/678 and `next build` pass.
- Screenshots at 1440px and 400px wide checked on the dev server.

## 2026-12-23 — Departments page: a plain list like the other Core pages

**Before:** the page looked like its own dashboard. It had three stat boxes (total, heads assigned, unassigned), a search bar and an inline "composer", then one large profile-style card per department with a monogram, the institution name, a metrics strip, a head card and a footer.

**Now:** it follows the same pattern as Programmes and Users.
- **Add a department:** a labelled field and button at the top. The institution choice appears only if there is more than one institution.
- **Summary line:** "6 active departments · 4 without a head", with the "without a head" part in amber. This replaces the three stat boxes.
- **Table:** Department | Head of department | Programmes | Staff | Status | Action.
  - Heads show as a small avatar, the name and their designation, with "Change". Departments without a head get a small "Assign head" button (new `compact` option on `HeadPicker`); the picker dialog itself is unchanged.
  - Programme and staff counts link to the Programmes list (searched by department) and to the staff directory filtered by department. A zero shows as "—".
  - Rename still works: the pencil appears on hover, for people allowed to rename.
  - Inactive departments sort last and are greyed out.
- **Removed:**
  - The search box shows only when there are more than 10 departments, or a search is already active.
  - The unused `.ui-dept` and `.ui-composer` card styles were removed from globals.css.

**Verification**
- `tsc`, eslint, `npm test` and `next build` pass.
- Screenshots checked on the dev server: the table, and the head picker opening from "Assign head".

## 2026-12-23 — Public landing page at `/`; dashboard moved to `/dashboard`

**Routes**
- `/` is now a public website for the college: no sign-in needed. It is server-rendered from live records.
- The staff and student dashboard moved from `(app)/page.tsx` to `(app)/dashboard/page.tsx` (its CSS module went with it).
- Every link and redirect that meant "the dashboard" now points to `/dashboard`:
  - redirects: login success, signed-in visits to `/login`, after a forced password change, the Core fallback;
  - links: sidebar Dashboard and logo, topbar logo, the 403 and error pages, the profile-check page, the change-password back link;
  - `revalidatePath("/")` calls became `/dashboard`.
- Cookie paths (`path: "/"`) and `revalidatePath("/", "layout")` are unchanged.

**Design**
The layout and styling follow the reference school site the user supplied: a sticky header that turns into a frosted floating pill on scroll, a big rounded hero card with a green stats band, centred section headings, a dark green admissions band with a desk card and "Now enrolling" chips, an FAQ accordion and a dark footer. Fonts are Plus Jakarta Sans via `next/font`. The code, wording and images are our own; none of the reference site's assets or text are used.

**Sections**
- **Header:** contact strip (only when phone, email or hours exist), logo and name with the address, section links with scroll-spy, "Admissions", and "Login Portal" (or "Go to dashboard" when signed in). Phones get a slide-in menu.
- **Hero:** badge, headline, subtitle naming the live programmes, and buttons.
- **Hero panel:** until a photo is set, a designed panel shows the logo with floating programme and session cards. A photo can be set in `heroImage`.
- **Stats band:** active departments, programmes and the current session. All three are real numbers, nothing invented.
- **Our Programmes:** live programmes with their full name (for known abbreviations) and duration.
- **Our Departments:** live departments, each with a one-line description of what that nursing discipline covers.
- **Admissions:**
  - The wording follows the real process (in person at the office; there is no online application).
  - The desk card shows phone, email, hours, address, and the documents admission needs (from the admission-rules setting and the document types list).
- **FAQ:** answered from live data (programmes, how to apply, documents, clinical training, location).
- **Footer:** about text, quick links, programmes, contact details, copyright and back-to-top.
- **Testimonials and Latest News:** these exist but stay hidden until real entries are added. Nothing is made up.

**Data and editing**
- `lib/landing.ts` loads the live data. A field counts as filled only if it has at least 3 characters, so placeholder values like "A" are ignored.
- `lib/landing-content.ts` holds the editable words and switches:
  - headline, subtitle and about text;
  - `admissionsOpen`, `officeHours`, `whatsapp`, `socials`;
  - testimonials and news.
- Phone, email and website appear automatically once they are filled in on Core → Institution.

**Verification**
- `tsc`, eslint, `npm test` 678/678 and `next build` pass.
- Headless screenshots of the top of the page, the scrolled header pill, the departments, the footer, and a 390px phone.
- `/dashboard` renders for admin and redirects to `/login` when signed out. `/login` redirects signed-in users to `/dashboard`, and `/` shows "Go to dashboard" to them.

## 2026-12-23 — Dashboard restyled to the website look, in light blue

**What changed**
`/dashboard` now uses the public website's design: big rounded cards, pill buttons, a stats band and Plus Jakarta Sans. It is in nursing light blue instead of the website's green. The content and data are unchanged from the earlier dashboard rebuild.

**Details**
- **Welcome card:**
  - "Today · date" badge.
  - Large greeting with the person's name in blue.
  - Soft gradient with a faint glow. (Decorative rings were tried, then removed: with no picture they looked like empty circles.)
  - The year picker and Refresh are now pills.
- **Blue stats band** under the welcome card, showing up to four live figures:
  - **Staff:** items waiting, classes marked today, students on roll, collected today, staff on leave, on clinical duty (only the ones the user can see).
  - **Students:** attendance %, classes today, fees due, unread notices.
- **Sections:** card, tile, finance box, bar and quick-action styles were all restyled; the type is larger.
- **Colours:** all in `--sky*` variables at the top of `dashboard/page.module.css`. Change those to re-brand.
- **Phones:** the stats band wraps to two columns, and an odd last figure takes the full row.

**Verification**
- `tsc`, eslint, `npm test` 678/678 and `next build` pass.
- Headless screenshots for admin and faculty at 1440px, and for faculty at 390px.

## 2026-12-23 — Notices pages rebuilt in the new design, with fixes

**Design: a shared page kit for the rest of the app**
- The user's direction: every page should follow the dashboard / public website design, not the older plain style.
- New `src/components/sky/`:
  - `sky.module.css`: colour tokens and shared classes for buttons, chips, cards, pills, banners, the empty state, tables, form fields, option cards, toggle chips and the dialog. Tables turn into stacked cards on phones.
  - `kit.tsx`: `SkyPage`, `SkyHero` (light-blue header card), `SkyBand` (the blue figures band, which can act as tabs), `SkyCard`, `SkyBanner` and `SkyEmpty`.
  - `confirm-submit.tsx`: a submit button that asks first, in a styled dialog.
- Notice-only styles are in `components/notices/notices.module.css`.

**My Notices (`/communication`)**
- Header card shows the unread count, "Mark all as read" and "Manage notices".
- Filter chips show only the kinds that have notices, with counts, plus "Unread". They are hidden when there is nothing to filter.
- Each notice is a card with a date tile (blue when unread), a "New" tag, kind, priority, pinned and attachment pills, a two-line preview, and the date and author.

**One notice (`/communication/[id]`)**
- Header card with the kind and publish time.
- The body is in a reading-width card. The attachment is a proper button.
- Managers also see who it is for and when it ends.
- "Back" goes to Manage notices when opened from there (`?from=manage`).

**Manage notices (`/communication/manage`)**
- The status tabs are now the blue band with counts (All, Live, Scheduled, Drafts, Ended).
- Removed the "← Back" link: My Notices and Manage are side-by-side menu items.
- "Read" now shows "N of M" with a bar for live and ended notices, and "Will reach M people" for drafts and scheduled ones.
  - M counts active logins the notice targets: `getAllNoticeAudiences()` plus `countAudience()`, using the same rules as the reader's list.
- "Withdraw" now asks for confirmation first.

**New / Edit notice form**
- Three numbered cards: What's the notice? / Who is it for? / When should it show?
- **Audience:**
  - It is now one choice: "Everyone" or "Choose groups".
  - The groups (Whole college: all staff / all students, Programmes, Batches, Sections, Roles) appear only for "Choose groups", as toggle chips. Empty groups are hidden.
  - Batch labels no longer repeat the programme.
  - Server: a new `audience` form field, read by `targetsFromForm()`.
    - "everyone" ignores any groups left ticked while hidden.
    - "groups" needs at least one group and never means everyone.
- **Scheduling:** "Go live at" appears only when "Schedule" is picked (CSS `:has()`, no client JS).
- **Attachment:** the file picker is styled.

**Verification**
- `tsc`, eslint, `npm test` 684/684 (6 new tests in `notice-rules.test.ts`) and `next build` pass.
- Headless screenshots, using 5 temporary `[TEST]` notices that were deleted afterwards:
  - admin and faculty lists;
  - the manage table and its phone layout;
  - the New form, including Choose groups and Schedule;
  - one notice;
  - the Withdraw dialog.

## 2026-12-23 — Automatic circular numbers; smaller, plainer page headers

**Circular numbers** (the user confirmed the college numbers its circulars; emailing notices is deferred)
- **Two new settings** under Core → Settings → Number formats, seeded in `c1-defaults` and added to the local database:
  - `notices.auto_number`: which notices get a number automatically. Choices: Circulars only (default), Every notice, or None.
  - `numbering.notice_no_pattern`: the number pattern, default `CIR/{AY}/{SEQ3}` → `CIR/2026-27/001`. The count restarts each academic year.
- **When a number is given:** the first time the notice is published or scheduled (by saving the form or by "Publish now").
  - Drafts don't use up numbers.
  - A number typed in by hand is kept.
  - Leaving the field empty on an already-numbered notice keeps its number.
- **How it is allocated:** `allocateNoticeNumberIfDue()` in `lib/notices.ts`, inside the save transaction.
  - It locks a row in the shared `billing_sequence` table (key `notice_no:<ayId>`), so there are no duplicates or reused numbers.
  - It skips any number already typed in by hand.
- **Form:** the Notice no. box shows "Automatic" and "Circulars get CIR/2026-27/00N when published." The success message names the number given.
- **Manage table:** the number sits above the title.
- **Tests:** `noticeNumbering()` and `kindGetsAutoNumber()`.
- **Checked against the database:** two published circulars got 001 and 002; a draft, a holiday and an event got none. The test rows and the sequence row were deleted afterwards.

**Headers**
- The user found the big light-blue header card and the blue tab band too large and a bit unprofessional.
- `SkyHero` now has two looks, picked by `HEADER_STYLE` in `components/sky/kit.tsx`:
  - **"plain"** (now on): a small blue eyebrow with a status after a dot, a 26px title, a short line of text, actions on the right, and underlined tabs with count pills (`SkyTabs`).
  - **"banner"**: the first version, kept so it can be switched back in one line.
- Manage notices uses the tabs for status. My Notices uses them for All / Unread / kinds (they replaced the filter chips).

**Verification**
- `tsc`, eslint, `npm test` 686/686 and `next build` pass.
- Screenshots: manage, the faculty list, the new form with the number hint, one notice, and the phone layout.

## 2026-12-23 — Circular numbers can be edited

- The Notice no. box is always editable. A number typed in always wins, on new and on existing notices, so a wrong number can be corrected.
- **Clearing the box:**
  - On a kind that is numbered automatically (circulars by default), it keeps the current number, so it isn't silently renumbered.
  - On any other kind, it removes the number.
  - Rule: `chooseNoticeNumber()` in `notice-rules.ts`, with tests.
- **Form hints:**
  - New notice: "Circulars get CIR/… when published. Or type your own."
  - Numbered notice: "You can change it. Cleared, it keeps the current number." or "You can change or clear it."
- A number already used by another notice is refused ("That notice number is already used."). The automatic count skips numbers typed in by hand.
- Changing a number on a published notice needs publish permission, as with any edit to a published notice. The change is recorded in the audit log.
- **Verification:** `npm test` 688/688, `next build`, and a screenshot of the Edit form on a temporary test circular (deleted afterwards).

## 2026-12-23 — Pages use the full width

- The user asked why pages weren't taking the full width. My Notices, a single notice and the New/Edit form had been capped at a 980px column, and Manage at 1320px.
- `SkyPage` no longer has narrow or wide sizes. Every page fills the content area, capped at 1600px on very wide screens, the same as the dashboard.
- Only the text of an open notice keeps a comfortable 900px line length inside its full-width card.
- **Verification:** `next build` passes; screenshots at 1710px of My Notices and the New Notice form.

## 2026-12-23 — Notices: no descriptions under page titles

- The user asked to avoid the long lines of text under page titles.
- **Removed** from Manage notices, New notice and My Notices: the description under the title. My Notices' unread count already shows in the small label above the title.
- **Removed** from the New/Edit form: the line under "What's the notice?" and "Who is it for?".
- **Edit notice:** the label above reads "EDIT NOTICE · Live" (or another status), and the notice's own title is the heading.
- **Kept:** lines that carry facts, such as a notice's number and author on the notice page, and the short hints under form fields.

## 2026-12-23 — Light animations in the page kit (tried on Notices)

**Decision:** no Lenis, GSAP or Framer Motion.
- The user wants it professional and smooth on low-end phones and PCs.
- Lenis takes over scrolling and breaks scrolling inside the menu, tables and dialogs. GSAP and Framer Motion add JavaScript to every page.
- Everything below uses the browser's built-in CSS, or React's `<ViewTransition>`, which ships with Next 16 and needs no setup or library.

**Added to `components/sky/`**
- **Page fade-in:** `.page` fades in over 0.2s.
- **Rows and cards rise in:** table rows and `.rise` lists rise 8px into place, one after another. Only the first eight are staggered (30ms apart), so long lists never wait.
  - The manage card and the reader's list are keyed by tab, so they replay when the tab changes.
- **Sliding tab underline:** `SkyTabs` draws the underline as one `<ViewTransition name share="sky-tab-slide">`, so it slides to the new tab.
  - The root crossfade is turned off in `globals.css`, and clicks pass through `::view-transition`.
  - Browsers without support just move it.
- **Buttons:** press in slightly (scale 0.97) when clicked. Disabled buttons look dimmed and busy.
- **Confirmation box:** fades and grows on open and fades on close, using `@starting-style` and `allow-discrete`. Older browsers just show it.
- **`.reveal`:** "Choose groups" and "Go live at" slide open when shown. A CSS animation replays when an element goes from hidden to shown.
- **`SkySubmit`** (`submit.tsx`, `useFormStatus`): a spinner and "Saving…", "Publishing…" or "Marking…", and no double clicks. Used for Save notice, Publish now, Pin/Unpin and Mark all as read, and in the Withdraw dialog's button.
- **`communication/loading.tsx`:** a thin loading bar at the top and a soft outline of the page, shown at once while a notices page loads.

**Performance rules**
- Only opacity and transform are animated, never layout.
- Durations are 0.16–0.26s.
- No scroll listeners. Nothing loops except the loading bar and spinner while loading.
- Fill mode is `backwards`, never `both`: a leftover transform would change how fixed-position children are placed.
- "Reduce motion" turns everything off, including view transitions.

**Bug fixed:** Publish now, Pin/Unpin and Withdraw on a Manage tab (for example Live) used to return to "All". They now return to the same tab (a hidden `returnTab` field, read by `manageReturnPath()`).

**Verification**
- `npm test` 688/688 and `next build` pass.
- In a real browser:
  - Switching tabs started one view transition and showed no loading screen.
  - Pin updated the row with no loading flash.
  - Coming from the dashboard showed the loading bar for about 0.5s.
  - The confirmation box opens centred.
- Four temporary `[TEST]` notices were deleted afterwards. The Pin test left one real `audit_log` entry (`notice.pin` on deleted notice 16). It was left in place, because the audit log is append-only.

## 2026-12-23 — Dashboard: only the text that matters

The user asked for no extra text or subheadings on the dashboard: only what is needed to understand each item.

**Removed**
- **Welcome card:** the line under the greeting ("What needs you first…" / "Here's your day.").
- **Section headings:** the description under every one (Needs your attention, Today, Fees, Academics, Notices, College at a glance, Quick actions). The repeated date under "Today" is gone too.
- **Card headings:** "Bills for the selected year", "Latest receipts", "Next scheduled assessments", "Examination workflow status", "The latest changes, from the audit log", and "You're all caught up". The unread count shows only when there is something unread.
- **To-do items:** the "Waiting for …" captions. Only the two that add information stay: "Within 30 days" for hospital MoUs, and "Retry from the Outbox" for failed emails.
- **"All clear":**
  - the "(Watching: …)" list;
  - the green "0 waiting" pill. The amber "N waiting" pill stays when something is waiting.
- **Today tiles:** "Posted to hospital wards today", "No one is posted today", "Everyone is in", and "0 receipts". Names on leave and the receipt count still show when there are any.
- **Fees:** the captions under the three figures, the "₹ values · monthly trend" note, and the programme name under each recent payment.
- **Attendance watch:** "Everyone meets the attendance rule", and the explanation box before the shortage-list link.
- **Results & marks:**
  - the captions under the three lines;
  - the marks-completion box when there are no papers.
- **Recent activity:** now two lines per entry (action, then user · time). The entity ID line is gone.
- **Glance:** "On roll this year" became "N students on roll".
- **Quick actions:** the module captions under each tile.
- **Bottom of the page:** the footer ("Figures are live… / Shown …").
- **Faculty:** the "Notices & activity" heading is hidden when there is no activity card, because the Notices card already has its own title.

**Shortened (student view)**
- Card subheadings like "Feedback to give, scholarship applications…", "substitutions included", the programme · batch · section line, "Obtained vs Recommended Hours" and "Current status: …".
- "Please read and acknowledge" and "From the grievance cell".
- Rule lines now read "Required: 80% theory · 80% practical".
- Overdue fees read "₹X overdue". The hours note reads "Xh still to complete".

**Verification:** `tsc`, eslint, `npm test` 688/688 and `next build` pass. Screenshots for admin and faculty.

## 2026-12-23 — Notification bell (step 1)

The bell in the top bar now opens a small window instead of jumping to the notice board.

**What it shows**
- **Notices:** the 8 newest notices meant for the person, newest first. Each row shows an icon for the kind, the title, Urgent/Important tags, the time ("10 min ago", "Yesterday", or dd/mm/yyyy), the kind, the circular number, and a blue dot when unread. Opening one marks it read.
- **Waiting for you (to-dos):** live counts, so a line disappears once the work is done.
  - **Staff:** admission applications, staff and student leave requests, certificate and re-evaluation requests, clinical log entries, open grievances, scholarship applications, fee defaulters (current year), hospital MoUs ending within 30 days, and emails not sent. Each shows only with its permission and only when something is waiting. These are the same lines as the dashboard's "Needs your attention".
  - **Students:** fees overdue (amount), attendance below the limit, disciplinary actions to acknowledge, grievance replies, returned scholarship applications, open feedback forms, overdue library books, reserved books ready, and profile details to complete.
- **Tabs:** All / Unread / To-do (To-do only when something is waiting). "Mark all read" stays in the window. "See all notices" goes to the board.
- **Badge:** unread notices plus the number of to-do lines with something waiting.
- **Phones:** opens as a sheet from the bottom with a dimmed backdrop and a close button.

**How it loads**
- The window fetches `GET /api/notifications` (signed-in users only; blocked while a password change is due). It loads shortly after a page loads, again on opening, and again after navigation or returning to the tab when the data is over 30 seconds old.
- The page's first render shows the unread-notice count, as before, so pages stay as fast as before.

**Code**
- New `src/lib/notification-center.ts`: `loadStaffTodos`, `loadStudentTodos`, `loadBell`, plus the staff counts and student loaders moved out of the dashboard page. New `countFeeDefaulters` (SQL, same rule as the finance card; checked against the old calculation).
- The dashboard's "Needs your attention" now uses `loadStaffTodos`, so the bell and the dashboard always agree.
- Other changes:
  - new `markAllNoticesReadFor` in lib/notices.ts, used by the notice board and the bell;
  - new `src/components/notifications/` (`notification-bell.tsx`, its CSS, and the `markAllReadFromBell` action);
  - the top bar uses `NotificationBell`.

**Not yet (step 2):** personal one-off updates (results, hall tickets, fee receipts, leave decisions, clinical postings, assignments…). These need an additive change to the `notification` table, filled where those emails are already sent. They will be wired in module by module during the walkthrough.

**Verification:**
- `tsc`, eslint, `npm test` 688/688 and `next build` pass.
- Screenshots for admin (desktop, phone, To-do tab) and faculty.
- Mark all read checked in the browser.
- Student to-dos checked against the database.
- Test notices and the test outbox row were removed.

## 2026-12-23 — Sidebar unread count stays live; Step 0: the light-blue look on every page

**Sidebar badge fix**
- The Notices badge in the left bar was worked out only on a full page load, so it went stale while moving between pages. It showed "4" after test notices were deleted.
- It now takes the bell's live count (`components/notifications/unread-store.ts`).
- The bell always reloads after a visit to a notice page.

**Step 0: one change across the app, before the module-by-module rebuild**
- **Skin:** the old "ledger" skin (setup pages only) became the app-wide `.skin` (globals.css, `components/skin-scope.tsx`, which replaces `ledger-scope.tsx`). It now covers every page except:
  - pages already rebuilt with the sky kit (dashboard, notices);
  - paper documents (receipts, hall tickets, marksheets, certificates, print sheets).

  It re-points Tailwind's teal and slate to the sky blue and ink, rounds cards (18–22px), turns buttons into pills (filled ones blue), uses the light-blue table headers and inputs, sets Plus Jakarta Sans, and makes pages full width (up to 1600px).
- **Motion:** shortened to the house rule: 0.24s rise, fill-mode `backwards`, 30ms stagger.
- **`PageHeader` (152 pages):** now the sky compact header, with a small blue module label from the URL (`components/module-eyebrow.tsx`), a bold 26px title and a "← Back" link. Descriptions still show; they are trimmed during each module's pass.
- **`SuccessBanner` / `ErrorBanner`:** now the sky banners with an icon.
- **`.sky-tokens`:** the sky colour tokens, shared by the skin and the header.
- **Required fields:** the skin adds a red asterisk. The 26 labels that wrote their own now use `<span className="req">*</span>`, so there's no double asterisk.
- **Known leftovers, for the module passes:** long descriptions, a few cramped rows (e.g. Take Attendance's ad-hoc row), and wide tables that scroll sideways on phones.

**Verification:**
- `tsc`, eslint, `npm test` 688/688 and `next build` pass.
- Screenshots: Core, Users, Fees counter, New admission, Exams, Staff leave, Library catalog, Take attendance, and Student directory on a phone.

## 2026-12-23 — Core → Institution: live letterhead

The first Core page rebuilt with the sky kit. It now leaves the skin (`SKY_NATIVE` in skin-scope.tsx).

- **Header:** compact sky header. The eyebrow reads "Setup · N details missing", counting what the Overview checklist expects: name, Principal, council reg. no., affiliation, phone, email, address and logo. No description.
- **Letterhead preview:** the college as it prints on receipts and certificates. It uses the dashboard's welcome-card style (light-blue gradient, orb, "Letterhead" pill): logo, name, address, phone · email · website. Below it is the blue band of facts: council reg. no., affiliation, Principal, logo.
  - It updates live while typing or changing the logo.
  - Empty items show in amber ("Phone missing"; "Missing" in the band).
- **Three numbered cards:** 1 The college, 2 Contact, 3 Logo. They have sentence-case labels and white inputs, and an amber "Missing" tag on empty expected fields. Layout is three columns on wide screens, two on tablets (logo full width), one on phones.
- **Logo:** uploads in place (same `/api/upload`) and shows straight away in the letterhead. Upload errors show under the button.
- **Save bar:** floats at the bottom right (full width on phones) only while there are unsaved changes, with Discard and Save (spinner while saving). After saving, the form takes the stored values.
- **Messages:** saved/error messages use the sky banners instead of the floating toast.
- **Same form fields and server action as before:** `saveInstitution`, required fields and the phone pattern are unchanged.
- **Removed:** the old dark identity panel and its CSS (grid, cross, heartbeat line), the icon-field CSS, and `components/logo-upload.tsx`. All were used only here.

**Verification:**
- `tsc`, `npm test` 688/688 and `next build` pass.
- Screenshots on desktop and phone, including the live preview while typing and the save bar.
- No real save was made, so the college's data is untouched.

## 2026-12-23 — Core → Overview: setup card and tiles

Rebuilt with the sky kit. It now leaves the skin (`/core` added to `SKY_NATIVE`).

- **Header:** the title is now "Setup", matching the label; it was "Core & Access". The label reads "Setup · N steps left". No description.
- **Setup checklist:** now a card in the dashboard welcome-card style (light-blue gradient and orb). It shows a big "7 of 15 done", the percentage, and a progress bar that grows in.
  - Each remaining step is one link row: status icon (amber for warnings), task, short reason, ›. The separate "Institution →" buttons and the hover-only ⓘ icons are gone; the "why" text is kept as the row's hover title.
  - On phones the reason sits under the task.
  - Finished checks are white ✓ chips in the blue band at the bottom.
  - When everything is done, the card becomes one green "Setup complete" line.
- **Area links:** now tiles in the dashboard Quick-actions style (icon square that fills blue on hover, name, figure), grouped under normal headings: College, Configuration, People & access, Monitoring.
  - Warnings are pills: amber "Incomplete" / "None current", red "N failed".
  - On phones they become compact two-per-row tiles (the page is about 25% shorter).
- **Wording:**
  - "Structure Tree" → "College Structure";
  - templates "41 on" → "41 active";
  - the audit figure is now "N changes today" (since midnight, by the database clock) instead of the last 24 hours.
- **Removed:** the old ring, the ⓘ tooltips, the link-button helper and the stat colour map.

**Verification:** eslint, `npm test` 688/688 and `next build` pass. Screenshots on desktop and phone.

## 2026-12-23 — Core → Departments: sky list with Edit window

- Page rebuilt on the sky kit (`/core/departments` added to `SKY_NATIVE`). Header shows "N departments · N without a head" and an **Add department** button that opens a window (name, plus institution picker only if there is more than one).
- One card of rows: initials square, name, "2 programmes · 2 staff" as links (or "No programmes or staff yet"), the head (avatar, name, designation, **Change**) or **Assign head**, and an **Edit** button. A head with no staff record shows an amber "No staff record" line.
- **Edit window** (`src/components/departments/department-dialogs.tsx`): rename (was a hidden hover pencil) and Switch off / Switch on, with a warning when the department still has programmes or staff. No "Active" pills: switched-off departments sit in a greyed "Switched off (n)" group below.
- Messages use `SkyBanner` instead of the toast. Search still appears only above 10 departments.
- `HeadPicker` now portals to `document.body` with `skin-palette sky-tokens`. New `.skin-palette` class in globals.css carries only the colour variables so older components match inside sky pages.
- Removed: `department-toggle-button.tsx`, `departments/rename-department.tsx` (no other users). Same actions and permissions as before.
- Note: the sky `.page` font reset is unlayered, so it beats Tailwind `text-*` utilities on buttons inside sky pages; size such buttons in the page's module CSS.

## 2026-12-23 — Core → Programmes: sky list with Edit window

- Page rebuilt on the sky kit (`/core/programmes` added to `SKY_NATIVE`). Header "Setup · N programmes" with **Add programme** (window: name, department, years, semesters with "0 = year-wise").
- One row per programme: code square, name, "4 years · Year-wise · Department", "N batches running" (link to College Structure) and **Edit**. The always-open inline edit forms, "active" pills, description and hint lines are gone. Switched-off programmes sit in a greyed group below. Search only above 10 programmes (or when a `?q=` link arrives, e.g. from Departments).
- **Edit window** (`src/components/programmes/programme-dialogs.tsx`): name, department, years, semesters, and an amber note when the programme has batches ("Changing the years changes which year counts as the final year"). Switch off/on below, with the running-batch warning that used to be a separate popup. A programme in a switched-off department keeps that department in the list so saving doesn't move it. Years now needs at least 1 in the form.
- Shared pieces for later pages: `src/components/sky/dialog-button.tsx` (`SkyDialogButton`, `closeDialog`), `src/components/sky/rows.module.css` (list rows, code square, middle column, groups, window fields/notes) and `shortCode()` in the sky kit. Departments now uses them too; `departments.module.css` keeps only the head column.
- Removed: `programme-toggle-button.tsx`. Same actions and permissions as before.

## 2026-12-23 — Core → Academic Years: year cards with windows

- Page rebuilt on the sky kit (`/core/academic-years` added to `SKY_NATIVE`). Header "Setup · Current: 2026-27" with **How the year changes** (the 5-step guide, now in a window) and **Add year** (window, dates pre-filled to follow on from the latest year).
- One card per year: name, Current/Upcoming/Past pill, dd/mm/yyyy dates, **Make current** and **Edit** buttons, then a strip of 5 facts (Students, Classes, Fee structures, Leave rules, Holidays). Each fact links to its page; for the current and upcoming years a missing one turns amber with "Fix →" (before, the current year's gaps had no links). Upcoming years keep the "Get … ready" checklist and the "Copy leave rules" button. Past years sit in a greyed group below.
- **Make current** is now a window with the same notes and `switchWarnings()` list (no more `?confirm=` page reload; the action still requires `confirm=1`). **Edit** window carries the "records keep their dates" note for current/past years. Description, form hint and the always-open Add card removed.
- Files: `src/components/academic-years/year-dialogs.tsx`, `years.module.css`. Same actions, rules and permissions.
- Checked the upcoming-year card and Make current window with a temporary `TEST-28` academic_year row inserted directly and deleted straight after (no other rows touched).
- Removed `src/components/toast.tsx`: Programmes and Academic Years were its last users (messages are `SkyBanner` now). A browser tab left open across the change showed "Could not find the module …toast.tsx#Toast in the React Client Manifest" — a stale page from before the rebuild; a hard reload clears it.
- Fix (Departments): "No staff record" never showed for a head who holds the HOD role but has no staff profile (e.g. mir), because the picker lists such logins too. It now keys off the candidate's designation, which only staff-linked candidates have — matching College Structure.

## 2026-12-23 — Core → College Structure: figures band and programme cards

- Page rebuilt on the sky kit (`/core/structure` added to `SKY_NATIVE`). Header "Setup · 2026-27", no description. Blue figures band (first page to use `SkyBand` outside a hero): Programmes, Batches running, Students this year, Departments (Programmes/Departments link to their pages).
- One card per programme: code square, name, "4 years · Year-wise · Department · N students", **Batches →**. Running batches as tiles (year of study, students, coordinator or amber "No coordinator", section chips with fill / capacity, **Students →**); closed batches behind a small toggle; no running batch shows one amber line with **Add batch**. Switched-off programmes come last, greyed.
- Removed: the college letterhead card (Institution page has it) and the departments table (Departments page has it).
- Sidebar label "Structure Tree" → "College Structure". Styles in `src/components/structure/structure.module.css`. Read-only page; no data or permission changes.

## 2026-12-23 — Core → Masters: clean list rows, Edit/Add windows, move up/down

- Page rebuilt on the sky kit (`/core/masters` added to `SKY_NATIVE`). Header "Setup · 33 lists", no description. Opens on the first list in the left column's order (was the first by database order).
- Left: "Find a list" search, lists grouped by area with a count and a small settings icon for lists whose values change how the app works. Phones get one dropdown.
- Right: list title, its one-paragraph description and **Add value**; one row per value with its settings in words ("Counts as present · Is on duty (OD)"), an amber "Used by system" / "Needed for admission" tag, ↑ ↓ move buttons and **Edit**. Hidden values sit in a greyed "Hidden (n)" group (the All/Shown/Hidden tabs, codes on rows, the always-open inline forms and the help box are gone).
- **Edit window**: name, settings with their help text under each, the code as a small note, then Hide / Show again (or the reason it can't be hidden). **Add window**: name and settings; the code is made from the name (shown as a note) and the value goes to the end of the list.
- New `moveMasterValue` action (`core.master.edit`): swaps a shown value with its neighbour, or renumbers the list 10, 20, 30… when positions tie (`planMasterMove` in master-catalog, 3 new tests). One `master_value.reorder` audit row per value whose position changes.
- `SkyDialogButton` now closes itself when the URL's query changes (every action redirects back with `?notice=`/`?error=`), so the banner shows instead of the window staying open; optional `onClose`. Departments, Programmes and Academic Years windows get this too.

## 2026-12-23 — Core → Settings: one group at a time, switches and a save bar

- Page rebuilt on the sky kit (`/core/settings` added to `SKY_NATIVE`), titled "Settings". Left: "Find a setting" search (matches group names, labels and help) and the 13 groups with counts; an amber dot marks a group with unsaved edits. Right: the chosen group only (`?group=` in the URL, kept after saving). Phones get a group dropdown. Group blurbs and the description are gone.
- **On/off settings are switches** that save the moment they're flipped (`saveSetting`, now returning to `?group=`).
- **Everything else has no per-row Save**: edits mark the row and pop up a bottom-right bar "N changes · Discard · Save". New `saveSettings` action (`core.setting.edit`) checks every value with `parseSettingInput` (and fee heads against active heads) before saving any; skips unchanged values; one audit row per changed setting via `setSetting`; re-checks exam eligibility when an attendance threshold changed. A rejected save returns `{ error }` through `useActionState` instead of redirecting — a redirect changes the search params, which remounts the page and would throw away the edits.
- **Number formats**: the token list shows once at the top of the group; each format's "Looks like …" preview updates as you type. To run in the browser, `formatAdmissionNumber`/`formatRollNumber`/`programmeShortCode`/`toShortCode` moved from `student-utils.ts` (which uses node:crypto) to new pure `src/lib/number-formats.ts` (re-exported, so imports are unchanged); preview helper in `src/lib/pattern-sample.ts`.
- **Documents for admission** (Admissions group): each document has a Not needed / Required / Any one of segmented choice; each programme is a "Same as all programmes · Customise" row that opens its own list. Same `saveRequiredDocuments` action (now returns to `?group=admissions`).
- Only the settings this page shows are sent to the browser; other stored keys appear read-only under System as before.
- Files: `src/components/settings/settings-workspace.tsx`, `settings.module.css` (group picker reuses `core/masters.module.css`). Checked a rejected save (150 books) end to end — nothing stored, edits kept, message shown.

## 2026-12-23 — Core → Templates: one group at a time, switches and a wide Edit window

- Page rebuilt on the sky kit (`/core/templates` added to `SKY_NATIVE`). Header "Setup · 40 templates", titled "Templates", no description. Left: "Find a template" search (group names, labels, when/to) and the 10 groups with counts; phones get a dropdown. Right: the chosen group only (`?group=`; save/reset/toggle now return there via `templateTarget`).
- One row per template: name, one line "when · To: who"; pills only for Missing / Off / Text message / Certificate / Edited. On/off is a switch that saves at once (`toggleMessageTemplate`, unchanged refusals); login emails show "Always on" instead.
- **Edit window** (wide `SkyDialogButton`, new `dialogClassName` prop): subject or certificate title, body, "Insert" chips with readable names (required ones marked), live preview beside it (SMS shows its character/part count), missing/unknown placeholder warnings, Reset to default, Discard/Close, Save. `saveMessageTemplate` now returns `{ error }` through `useActionState` instead of redirecting, so a refused save keeps the edits in the window.
- **Not sent notes**: if a Settings email switch is off (clinical, exams, grievances, discipline, scholarships), the group or row says so with a **Turn on →** link to that Settings group.
- "Not used by the ERP (n)" shows once under the page, collapsed.
- Files: `src/components/templates/templates-workspace.tsx`, `templates.module.css`, `src/components/core/template-editor.tsx` (rewritten).
- Testing note: a test save of **Fee receipt** went through (it has no required placeholders) and was put straight back with Reset to default — the wording matches the default again; the audit log keeps both entries. A refused save (Password reset link without `{{reset_url}}`) was checked end to end: nothing stored, edits kept, message shown.

## 2026-12-23 — Core → Users: one row per login and one Edit window

- Page rebuilt on the sky kit (`/core/users` added to `SKY_NATIVE`), titled "Users", header "Setup · N logins" ("found" when filtered), **Add login** in the header. Description, footer note and the five-column table are gone.
- Filter bar (`src/components/users/users-filter.tsx`, `next/form` so it navigates client-side): search (Enter), Belongs to (Everyone / Staff / Students / Not linked) and Role dropdowns that apply on change; Clear link. The On/Off filter is replaced by grouping.
- One row per login: initials, person's name (or username), "username · Staff/Student (links to the record) · roles" (students show the admission no.), a "You" pill on your own row; right side: amber pills only when something needs attention (Must change password — only once they've signed in before; No email; staff/student record out of step with the login), last sign-in or "Never signed in", **Edit**. Switched-off logins come last in a greyed "Switched off" group (ordered by status, so this holds across pages); sky Previous/Next pager past 20.
- **Edit window** (`src/components/users/user-dialogs.tsx`): Contact (email, phone; "Also changes their staff/student record"), Roles (chips; students: "Student, from admission"), Password (email a new one, or set one when there's no email; the sign-out note once), Staff record link (only for unlinked logins when staff without a login exist), Access (switch off/on; your own login can't be). **Add login window**: same fields as before plus the one-line "staff get their login on the Staff page" note.
- Same actions, permissions and rules (`createUser`, `updateUserContact`, `updateUserRoles`, `adminResetUserPassword`, `linkUserToStaff`, `setUserStatus`, all with `returnTo`). Checked a refused save (another login's email on mir): banner shown, record unchanged.

## 2026-12-23 — Core → Roles: one role at a time, folded permission areas, save bar

- Page rebuilt on the sky kit (`/core/roles` added to `SKY_NATIVE`), titled "Roles", header "Setup · 12 roles", **Add role** in the header (window: name, what it's for, start with the permissions of). Description and the fold-out form are gone.
- Left: the roles with "N people · N permissions"; switched-off roles (Warden) in a greyed "Switched off" group. Phones get a dropdown. Selected role in `?role=` (actions now return there; the old `?open=` still works).
- Right: name, pills only for Everything, always / Custom / Edited / Switched off, its purpose, "N people →" (Users filtered to the role) and "N of 248 permissions", **Edit**. Student keeps its amber "given to all students at once" note; Super Admin and roles you hold show why they're read-only.
- Permissions grouped by the 18 areas, folded: "Students & admissions · 8 of 34" with a small fill bar; click to open (Tick all / Clear all, two-column checklist). "Find a permission" opens matching areas. Internal codes no longer show (hover a permission to see it).
- Changes go to a bottom save bar "N changes · Discard · Save" (same as Settings). Picking another role with unsaved ticks asks first. `saveRolePermissions` now returns `{ error }` through `useActionState`, so a refused save keeps the ticks; `applyRolePermissions` returns the refusal instead of redirecting (create/reset still redirect with it).
- **Edit window**: name (locked for built-in roles) and purpose; Reset to default permissions (only when edited, asks first); Switch off / on with how many people it affects.
- Removed `src/components/core/role-permission-editor.tsx` (no other users). Checked a refused save end to end (form pointed at Super Admin): message shown, ticks kept, nothing stored.

## 2026-12-23 — Core → Data Import: steps strip, drop box, column guide in a window

- Page rebuilt on the sky kit (`/core/import` added to `SKY_NATIVE`): header "Setup · Students & staff", titled "Data Import", no description.
- A slim **Upload → Check → Import** strip shows the current step (replaces the three grey instruction boxes).
- Upload card: Students / Staff segmented choice, **Download template**, a drop box for the file (shows the chosen file's name), the two options (create logins, create fee invoices) with one-line hints, **Check file** with "Nothing is saved until you import."
- The always-open column table and the four reference boxes moved into a **"What goes in each column? · 26 columns, 5 required"** window: required columns first, one row each (what to put, e.g.), allowed values as chips under programme / batch / category / guardian relation (staff: department / designation / staff type / login role), amber "None set up yet" when a list is empty. Reads properly on a phone.
- Check step: file name, three figures (Ready, Already in the ERP, To fix — red when not zero), missing/unrecognised column notes, one row per spreadsheet line with a Ready / Skip / Fix pill and its problems, **Import N students** / **Upload a different file**. Done step: green tick, "N students imported", follow-ups, **Open Students** / **Import another file**.
- Same `importAction` and checks; old `src/components/core/import-wizard.tsx` replaced by `src/components/import/import-wizard.tsx` + `import.module.css`. Checked with a made-up 3-row CSV up to the Check step only (1 ready, 1 already in the ERP, 1 bad programme, 1 unknown column); Import not pressed, no rows added.

## 2026-12-23 — Core → Outbox: one line per message, View window, slim email status

- Page rebuilt on the sky kit (`/core/outbox` added to `SKY_NATIVE`): header "Setup · N messages", titled "Outbox"; status tabs with counts in the header (All · Waiting · Sent · Failed · Cancelled). Header buttons: **Send test email** (window), and only when needed **Send waiting now (N)** / **Retry all failed (N)**.
- The two status boxes became one line: green dot "Email is working · from <address> via Gmail · about 500 a day", or amber with the problem. The SMS box is gone (Templates already says SMS needs a provider). Search applies on Enter (`next/form`).
- One row per message: the message's name (template label, "Test email", or the subject), "to <address> · <what it's about>" (still a link where it points somewhere; record numbers dropped), one time (sent, else queued), a status pill; failed/waiting rows show the reason in one short line. Cancelled rows are greyed and no longer show old red errors on the list.
- **View window**: to, queued/sent times, tries, the reason when it didn't go, subject, full text (passwords still hidden by `redactSecrets`), Cancel sending / Retry, Close (`<form method="dialog">`, as the page is a server component).
- The test email box is left empty when your login's email is an example.com / college.local address. Sky Previous/Next pager past 20.
- Same actions and permissions. Checked a refused test email (invalid address): banner shown, nothing queued (still 10 messages).

## 2026-12-23 — Core → Audit Log: day groups, one line per entry, details on click

- Page rebuilt on the sky kit (`/core/audit-log` added to `SKY_NATIVE`): header "Setup · N entries" ("found" when filtered), titled "Audit Log", **Download CSV** (same export and filters). Description gone.
- Filter row (`src/components/audit/audit-filter.tsx`, `next/form`): search (Enter), Person and Area dropdowns that apply on change, a **Dates** pop-out (From / To / Apply), Clear.
- Entries grouped by India day (Today, Yesterday, then dd/mm/yyyy). One line each: time, who (or System), what happened in words, the record as a link where it has a page; a single short change shows inline ("Is active: off → on" — 0/1 on "Is …" fields reads off/on), otherwise "N changes".
- Click an entry to open it: field-by-field before → after; long text (80+ characters) as Before / After boxes instead of strikethrough; full time, record and network address (only when not this computer); Technical details once at the bottom. Phone layout stacks; sky Previous / Next pager.
- New plain wording for `master_value.reorder` ("Moved a dropdown value"), `notice.pin` / `notice.unpin`.
- Read-only as before; nothing about recording changed.
- Data fix (approved): "Applied" and "Shortlisted" in Application Statuses had been swapped by three arrow moves at 14:58 today (by the admin login; source unclear). Moved Applied back up with the Masters arrow (`moveMasterValue`, audited): order is again Applied, Shortlisted, Waitlisted, Approved, Admitted, Rejected.

## 2026-12-23 — Curriculum → Overview and Courses & Syllabus on the sky design

- `/curriculum` and `/curriculum/courses` added to `SKY_NATIVE`.
- **Overview** (`src/app/(app)/curriculum/page.tsx`): header "Curriculum" with small **Hour types** / **Course types** links to Masters; a blue figures band (Courses · Programmes · Hour types · Grades, each a link); an amber "Check the grade scale" box only when the scale has gaps or overlaps; four tiles (Courses & Syllabus, Curriculum Builder, Grading & Exam Types, Print), each with one plain line (e.g. "35 courses · 23 without units"). Descriptions and the masters explainer removed.
- **Courses**: header "Curriculum · N courses", **Add course** window. Search (Enter) and a course-type dropdown that applies on change (`src/components/curriculum/courses-filter.tsx`). One row per course: code square, title, "Type · N credits · N units" (credits only when set), pills for where it's taught ("BSC Nursing Year 1", or grey "Not in a curriculum"), **Units** and **Edit**. Switched-off courses in their own greyed group (the "Show inactive" tick is gone). Phone: buttons drop to their own line.
- **Edit window** (`src/components/curriculum/course-dialogs.tsx`): code, type, title, credits; Switch off / on below, naming the curricula it stays in.
- **One course** (`?courseId=`): header with the code, "Type · N units · N hours", the course title, **Edit** and **Add unit**; one row per unit (number square, title, learning outcome, hours, **Edit** window with switch off/on); switched-off units greyed below. Replaces the units panel under the table.
- Same actions, permissions and department-head rules (a head edits only courses no other department teaches). Checked a refused save (BSN102's code set to BSN101): "Another course already uses code 'BSN101'." shown, nothing changed.
- Sidebar: **Curriculum → Overview** added at the top of the sub-menu (like Setup's "Overview & Setup"). Clicking "Curriculum" only opens its sub-menu, so the overview page had no link before; it's highlighted only on `/curriculum` itself.

## 2026-12-23 — Curriculum → Builder: year tabs, one line per course, Edit window

- Page rebuilt on the sky kit (`/curriculum/builder` added to `SKY_NATIVE`): header "Curriculum · <programme> · N courses", titled "Curriculum Builder"; programme switch (BSC Nursing / GNM) and **Print** / **Place course** in the header; year tabs with course counts plus **All years**. The "Show inactive" link is gone.
- One year at a time: a totals strip (hours, each hour type in use, marks, each exam), then one line per course: code, title, "Type · Semester · Elective" (semester only when the programme has semesters), hours with the split by type, marks with "N exams · pass N", amber **No hours** / **No marks** when missing, ↑↓ to reorder, **Edit**. Courses taken out of the year sit greyed under "Taken out".
- **Edit window** (wide): Placement (semester, elective), Hours (one box per hour type), Marks (exam, max, pass per row with Save / Remove, an Add row, removed exams with "put back"), and **Take out of this year** / **Put back**. Each part saves on its own, as before.
- **Place course** window: course list split into "Not in this programme yet" / "Already in this programme (Year N)", year, semester (only with semesters), elective.
- **All years**: each year's courses under a "Year N · courses · hours · marks" label, then a restyled totals table (hour types, hours, each exam, marks; All years row in light blue). The credits column was dropped (only one course has credits).
- Phone: totals scroll sideways, row buttons drop below, mark rows stack with their buttons underneath.
- Same actions, permissions and department-head rules. Checked a refused save (BSN101 Internal Assessment pass 30 over max 25): "Pass marks cannot exceed maximum marks." shown, nothing changed.

## 2026-12-23 — Curriculum → Grading & Exam Types: three tabs, one line each, Edit windows

- Page rebuilt on the sky kit (`/curriculum/grading` added to `SKY_NATIVE`): header "Curriculum", titled "Grading & Exam Types"; tabs **Grade scale · Divisions · Exam types** with counts (`?tab=`; each only with its view permission); the header button adds to the open tab (Add grade / Add division / Add exam type). The "Show inactive" form is gone: switched-off items sit greyed in their own group.
- Grade scale: one line per grade (grade letter square, "80 – 89.99%", grade point) with a small bar showing where it sits on 0–100%. Gaps/overlaps show as one amber "Check the grade scale" box. Edit window: grade, grade point, from %, to %; Switch off / on.
- Divisions: one line each with its range worked out from the one above ("60 – 74.99%", top one "75% and above") and the same bar. Edit: name, from %; Switch off / on.
- Exam types: one line each with weightage (when set) and where it's used ("In 31 courses", "N exams scheduled", grey "Not used yet"). Edit: name, weightage; Switch off / on (notes the courses that keep it). No weightage-total warning: weightage isn't used in any result calculation (marks come from each course's exams in the Builder).
- `shortCode` (sky kit) now also splits on "/", so "College / School Examination" reads "CS", not "C/".
- Same actions and permissions. Checked a refused save (grade O from 85%): "Grade bands 'A+' (80%–89.99%) and 'O' (85%–100%) overlap." shown, nothing changed.

## 2026-12-23 — Curriculum → Print: sky header, sheet fits the page

- The grey control box became the sky header (hidden when printing): back to **Builder**, "Curriculum · A4" (or "Prints across the page (landscape)"), titled "Print"; programme switch and **Print / Save PDF** in the header; year tabs with course counts plus **All years**. `print-controls.tsx` now only holds the Print button. The page stays a paper document (not in `SKY_NATIVE`); the sheet itself is unchanged in look.
- Sheet fits the paper: hour-type columns that are all zero in a year are left out (e.g. Tutorial and Internship in BSC Year 1); Sem only when the programme has semesters; Credits only when that year has any (blank credits print "—"); exam headings show the name with a small "Max / Pass" line instead of "(Max/Pass)". When a table still has more than 12 columns, the page prints A4 landscape (`@page`). Table text is 10px in print; signature block kept together.
- Checked with real PDFs from the browser: BSC Year 1 = 1 page, nothing cut off; All years = 3 pages with the signatures under the totals (was 4, with the signatures alone on the last page). On a phone the tables scroll sideways on screen only.

## 2026-12-23 — Admissions → Overview and Applications list on the sky design

- `/admissions` and `/admissions/applications` added to `SKY_NATIVE`. Sidebar: **Admissions → Overview** added (the parent only opens the sub-menu, so the overview had no link); highlighted only on `/admissions` itself.
- **Overview**: header "Admissions" with **New application**; blue figures band (Applications · Waiting · Batches · Students, each a link); five tiles with one plain line each (e.g. "3 applications", "1 batch"; Merit Lists shows an amber "N waiting for approval" when lists are submitted). "Waiting" now means every application not yet admitted or rejected (before: only "applied"); "Students" counts active students.
- **Applications**: header "Admissions", titled "Applications", **New application**; status tabs with counts in the header (All · Waiting · then each Application Status from Masters), counts follow the search and programme filter. Search (Enter) and programme dropdown that applies on change (`src/components/admissions/applications-filter.tsx`, `next/form`). One row per applicant: photo or initials, name (link), "S/D/o … · phone", programme + year, hostel, score (when set), applied date, status pill, **Open**. Rejected rows greyed. Sky Previous/Next pager past 20 (there was no paging before). Description line and Filter/Reset buttons gone.
- Read-only pages; no actions changed.

## 2026-12-23 — Admissions → single application page on the sky design

- `/admissions/applications/<id>` is sky-native. `SKY_NATIVE` in `skin-scope.tsx` now also takes patterns (`RegExp`) for pages with an id; `/admissions/applications/new` stays on the old skin until the wizard is rebuilt.
- **Header**: back to Applications, "Application · <programme> <year> · Applied dd/mm/yyyy", the applicant's name. Buttons: **Edit details**, **Change status**, **Admit** (each a window, only when allowed); once admitted, **Open student record** instead.
- **Status line**: status pill, "Documents ready / not ready" (not on rejected), the merit-lock note with **Merit lists →** when the status is locked or the applicant isn't approved yet, and "N admitted in <year>" when Admit is open. Admitted: one green line "Admitted · <admission no>".
- **Cards**: profile (photo + details; the email no longer shows capitalised, it was a CSS `capitalize`), Documents (requirement chips ✓ / … / ✕, one row per document with status, masked number, View, verified-by / re-upload notes, earlier versions; **Verify / Undo verify**; a **Re-upload** window holding both "upload a new file" and "ask the applicant for a new one"), **Add document** window, Addresses / Guardians / Previous studies side by side with **Add** windows and Remove, Health checks with **Add checkup**.
- **Admit window**: red "Documents aren't ready yet" list (Admit greyed until ready), amber no-fee / no-batch notes, then admission no., batch, section (hidden when the batch has no sections), roll no., council no., hostel, email, login checkbox; personal details and guardian folded under "Personal details and guardian". `BatchSectionRoll` got a `selectClass` and plainer labels.
- Same actions, fields, permissions and locks. Checked by viewing applications 10 (admitted) and 9 (rejected), opening every window without saving; the Admit window was viewed by forcing it on in code for one screenshot, then reverted. No data changed.

## 2026-12-23 — Admissions → New Application: step-by-step form on the sky design

- `/admissions/applications/new` added to `SKY_NATIVE`; header back to Applications, "Admissions", titled "New application" (description line gone). Today's date now comes from `todayKolkataIso()` (was UTC, so wrong before 5:30 am).
- `ApplicationWizard` rebuilt: a step strip (Applicant · Addresses · Guardians · Previous studies · Documents) with numbered dots, a tick on steps already opened, the open step in blue; on phone only the open step shows its name. "Draft saved hh:mm" and **Start over** (asks first, clears the form and the photo) on the right.
- Step 1 in plain groups: **Course** (programme, academic year, applied on), **Applicant** (photo, name, parents, date of birth, gender, blood group), **Contact**, **Other details**. Steps 2–5: one box per address / guardian / study / document ("Address 1" … with Remove) and **Add another …**; marks + out of fill the percentage. Documents: uploaded files show "✓ Uploaded · View · Change". Last step ends with **Check before submitting** (applicant, course, category, hostel, how many addresses, guardians, studies, documents are filled in).
- **Back / Next: <step>** at the bottom; **Submit application** only on the last step. Leaving step 1 or submitting without a name returns to step 1 with "Enter the applicant's name" under the field.
- Fix: the draft was wiped the moment Submit was pressed, so a refused application (e.g. duplicate) lost everything typed. Now the draft is kept until the save goes through (`hadError` prop + a sessionStorage flag). Checked by submitting a copy of application 10 ("Me", same phone): refused with "Me has already applied for this programme and year (application #10).", the form came back filled, still 3 applications in the database.
- `PhotoCropper` got `look="sky"` (photo box, pill "Choose file", sky Crop/Cancel buttons); the student record page keeps the old look until it is rebuilt.
- Same fields and the same `createApplication` action.

## 2026-12-23 — Admissions → Merit Lists and the Principal's approval page; bell updates (start of bell step 2)

- `/admissions/merit` and `/admissions/merit/<id>` are sky-native.
- **Merit Lists board**: header back to Admissions, titled "Merit Lists"; **Shortlist top N** and **Send for approval** are windows in the header (greyed with a reason when nothing is waiting / nothing shortlisted / a list is already with the Principal). Programme and year dropdowns apply on change (`components/admissions/merit-filter.tsx`, `next/form`). Blue band: To rank · Shortlisted · Approved, not admitted · Admitted. Amber line "Round N is waiting for the Principal…" with **Open list**. One row per applicant: checkbox, rank square (amber "—" when there is no entrance score), name, "Score · Born", applied date, Documents ready / not ready, status (or "With the Principal"). Bulk bar on top: All, Shortlist, Waitlist, Back to applied, Reject. "Sent lists" below: one row per round with sent/decided by, counts and status. Tables, description and the Show button gone.
- **Merit list page** (Principal): "Merit list · <programme> <year>", titled "Round N"; status line (pill, applicants, sent / decided by); notes (officer's note, decision note, amber documents-pending line). One row per applicant with rank, score, documents, and an **Approve / Reject** switch plus a remark box (green / red when chosen); after the decision, the decision pill and remark. Bottom card: Note (needed to send back), **Send back**, **Confirm decisions**. Same `decideMeritList` fields.
- **Bell**: Principal (and anyone with `student.merit.approve`) gets the to-do **Merit lists to approve** (amber; opens the list when there is one), also on the dashboard's "Needs your attention" (`dashboard-access.ts` key `meritApproval`, `notification-center.ts` `pendingMeritApprovals`).
- **Personal updates (bell step 2, first use)**: new table `user_update` (**migration `database/56_user_update.sql`**, registered in `migrate.sh` and `run_all.sql`, mirrored in `src/db/schema.ts`): one row per person per update (kind, title, body, link, created_at UTC, read_at); never deleted. `src/lib/user-updates.ts`: `sendUpdate`, `listMyUpdates`, `markUpdatesRead`, `markAllUpdatesRead`, all quietly doing nothing until the migration is applied. A new table rather than new columns on `notification`, so notice read-receipt writes keep working before the migration. The bell shows an **Updates** section (unread dot, icon by kind), counts unread updates in its badge and Unread tab; opening one marks it read; Mark all read covers notices and updates. The sidebar Notices badge still counts notices only.
- `decideMeritList` sends the officer who prepared the list "Merit list approved" ("BSC Nursing 2026-27 · Round 1: 3 approved, 1 rejected") or "Merit list sent back" (with the reason), linking to the list; not when the preparer decided it themselves; a failed update never turns the saved decision into an error.
- **Live DB: migration 56 NOT YET APPLIED** (erp_app has no DDL). Apply `database/56_user_update.sql` as root / erp_migrator. Before it, the bell shows no updates and sending is skipped (checked: `sendUpdate` returned false, `listMyUpdates` empty, no error).
- Checked: real board (no merit lists or rankable applicants exist: empty state, both header buttons greyed), bell and `/api/notifications` (`updates: []`). Rows, the bulk bar and the Principal's screen were viewed with sample rows put in the page code for the screenshots only, then the files were restored; nothing written to the database.

## 2026-12-23 — Admissions → Batches & Sections on the sky design (Admissions module done)

- `/admissions/batches` added to `SKY_NATIVE`. Header back to Admissions, titled "Batches & Sections", **Add batch** window (programme, coordinator, start / end year, name that follows the programme and years until typed over; the start year now defaults to the current academic year's, was a fixed 2026). The always-open create form, the section form, the search box and the description are gone.
- One row per batch: start-year square ("26"), name, coordinator (years only when the name doesn't already say them), "N students", "Sections A, B" or "No sections", amber "N not in a section". Running batches grouped by programme when there is more than one; switched-off batches greyed in "Switched off (N)".
- **Edit** window: name, start / end year, coordinator, Save; below it Switch off, or why it can't be ("Can't be switched off while it has 2 students" / sections, matching the server's rules); switched-off batches: Switch on.
- **Sections** window (batch permissions or the batch's coordinator, as before): each section with name, seats (0 = no limit), Save and Switch off / on; Add section; then "Students in sections" with a section picker per student and **Save sections** (same `assignEnrollmentSections` fields).
- Actions: batch and section saves now come back with a message (`ok(...)`: "Batch … added.", "… saved.", "… switched off/on.", "Section … added/saved/switched …") instead of a bare redirect, so the windows close and the banner shows. Rules unchanged. `BatchCreateForm` restyled and given `defaultStartYear`.
- Checked with refused saves only: adding "BSC Nursing 2026-2030" again → "This programme already has a batch starting in 2026: “BSC Nursing 2026-2030”."; switching on the old batch 36 → "“BSC Nursing 2026-2030” is already open for 2026. A programme has one batch per starting year." Batches 35 (on) and 36 (off) unchanged.

## 2026-12-23 — Merit lists removed (the office admits directly)

- Decision (user): the college doesn't use merit lists or Principal approval. Removed `/admissions/merit` and `/admissions/merit/<id>` (both now 404), their actions, `components/admissions/merit-filter.tsx`, `merit.module.css` and `src/lib/merit.ts`; the Merit Lists sidebar item and Admissions tile; the bell / dashboard to-do "Merit lists to approve" (`pendingMeritApprovals`, `dashboard-access` key `meritApproval`); the merit update icons in the bell.
- Rules (`admission-rules.ts`): any application that is applied, shortlisted, waitlisted or approved can be admitted, still only once its documents are ready; rejected and admitted ones can't. "Approved" is now an ordinary status the office can set from Change status. Admitted is still final. Gone: the status lock while a list was with the Principal, the "only the Principal can change it" rule, the entrance-score lock, `rankApplicants`. Tests updated (689 pass).
- Application page: no merit notes or links; Change status shows for every application that isn't admitted; the entrance score is always editable.
- Permissions `student.merit.view / prepare / approve` taken out of `permissions.ts` and out of the live DB (permissions 10160–10162 and their 10 role grants, roles 1, 2, 37, 42), audit log 1297 `merit.remove` with the old ids, codes and roles. `src/scripts/verify-admissions.ts` now checks they stay gone (passes).
- Kept: the `merit_list` / `merit_list_entry` tables (34) and their rows (none exist), the `merit_list` entity in audit-view rules for old audit entries. The bell's personal **Updates** (`user_update`, migration 56, still NOT YET APPLIED) stay for future updates (leave decisions, results, receipts); nothing sends one yet.

## 2026-12-23 — One department, no HODs, no Vice-Principal (college structure)

- Confirmed by the user: Chairman → Principal → staff; no HODs; only GNM and B.Sc Nursing, both in one department. Staff belong to the department only, never to a programme or course: every faculty / coordinator / supervisor picker (offerings, timetable, substitutions, clinical rotations, batch coordinator, invigilation) only checks active (and teaching where needed), so anyone can be assigned anywhere. Checked, no change needed.
- **Live data** (audit log 1298–1308, user null, reason "College has one department and no HODs or Vice-Principal"): department 6 renamed "Community Health Nursing" → **"Department of Nursing"** (both programmes and both staff already in it); the other five (3, 4, 5, 7, 8; empty) switched off; department heads cleared (6 and 8 were headed by `mir`); test login `mir` (55) moved from HOD to Faculty; roles **HOD** (38) and **Vice-Principal** (37) switched off (nobody holds them; the seed doesn't switch roles back on). Nothing deleted.
- **Department pickers hide themselves while only one department is on**: the shared `DepartmentFilterSelect` (attendance summary, lesson plans, exams), staff directory filter and add form (hidden `deptId`), staff record edit, staff calendar and staff leave filters, programme add/edit windows. They come back when a second department is switched on (or for someone who heads one).
- **Departments page**: the Head column and "N without a head" are left out while the HOD role is off and no department has a head (`usesHeads`); empty `.mid` cells hide on phone.
- **Staff leave**: the Principal (or a super admin) now approves any leave in one step (`staffLeaveApprovedStatus` in `department-scope-rules.ts`, tested); before, a leave longer than 3 days needed two clicks from the Principal ("HOD forward", then final). The HOD-first path still works if a department ever gets an HOD. The "needs HOD's approval" note on submit only shows when the department has a head; the threshold setting's help says it's only used with HODs. No staff leave existed.
- Wording: HOD mentions now say the Principal (attendance shortage referral, discipline referrals, take-attendance notes, staff leave pages, staff overview "Leave Waiting for Approval"), "Lesson Plans & Progress", curriculum print signature "Curriculum Coordinator". HOD code (head picker, `.department` permissions, scope rules) kept, unused.
- Still showing a Department column: staff directory and some staff/leave tables; they go when those pages get the sky redesign.
- Checks: tsc, eslint (changed files), npm test 691/691, build; screenshots of Departments (desktop + phone), Staff Directory, Staff Leave.

## 2026-12-23 — Role access tidied: Principal oversees, Accounts own fees; "My" pages only for real students / staff

- **Principal** (separate login from Super Admin): keeps viewing everything, all approvals and sign-offs (refund approve, fine waive, day-close review, scholarship review, publish results, hall-ticket dues release, leave, certificates, discipline, grievances), academics, admissions, student/staff records, notices, audit log. Removed (`PRINCIPAL_LEAVES_TO_OTHERS` in `permissions.ts`): fee collection, settlements, billing assign, fee structure/head/plan/late-rule edits, reminders, refund request, scholarship edit/disburse; library catalogue/desk/members; exam setup, hall tickets, mark entry/manage; `assignments.submission.add` (a student permission). Also the 16 "departments one heads" permissions (`PRINCIPAL_NO_HOD_SCOPE`; the every-department ones cover it). 224 → 186. Super Admin still has everything (logins, roles, masters, settings stay Super-Admin-only).
- **Office Staff** (front office: admissions, student records, certificates, health, timetable/offerings, notices, student leave entry): all `fees.*` views removed (Accounts handles fees). 60 → 52. Nobody holds the role yet.
- **Accountant**: timetable, offerings, assignment/lesson/submission views and staff attendance removed (payroll leftovers). 43 → 37.
- Live DB: role_permission rows removed to match (Principal 38, Office Staff 8, Accountant 6); audit log 1309–1311 `role.permissions_update` with the old list, new list, removed codes and reason. Exam Cell, Librarian, Clinical Instructor unchanged (the college has them).
- **"My …" pages only for linked logins**: `src/lib/self-links.ts` `getSelfLinks(userId)` (student row / staff row with this user). The layout passes it to `PermissionProvider`; `useCan("student.self.view" | "staff.self.view")` is false when not linked, so the menu drops My Profile / My Leave / My Attendance / My Fees / My Library … for the Super Admin, the Principal and other unlinked logins (the Super Admin no longer sees "you are not a student" pages). Overview tiles and links follow the same rule (students, staff, assignments, attendance, hours, academics, fees, library hubs). The pages themselves still answer with their message when opened by address.
- Test updated: library roles (Principal views and waives fines, doesn't run the desk). npm test 692/692, tsc, eslint, build. Checked: admin overview pages and menus have no "/…/my" links; students 57/58 and staff 10/56 are linked; `mir` (55) and `principal` (70) have no staff record.
- Note: the `principal` login still has its temporary password, so the first sign-in asks for a new one.

## 2026-12-23 — Students → Overview and Student Directory on the sky design; list download, strength summary, Registration No., APAAR ID

- **Students overview** (`/students`, sky-native; sidebar "Overview" item): blue band (Current students · Hostellers · Leave waiting · Certificates waiting · Alumni, each opening its list) and tiles (Directory, Leave Queue / Certificates with the waiting count in amber, Leave Rules, Promotions; My Profile / My Leave only for students). **Student strength** card: current students by programme and year (every year of each programme, zeros included), split by gender (Female, Male, plus Other / Not set when used), category (from the master, plus Not set when used) and Hostel / Day, with programme subtotals and an all-programmes total. **Print** prints only the table, headed with the college name, the academic year and "as on" date.
- **Student Directory** (`/students/directory`, sky-native): header back to Students, "N found" when filtered, **Download list**; status tabs with counts (All · Active · Detained · Dropped · Passed Out · Alumni, plus any other status in use); no status in the address = current (Active) students. Filters apply on change (`components/students/directory-filter.tsx`): search, programme (only with more than one), batch (that programme's), section (only when the batch has sections), hostel; Clear. One row per student: photo, name, S/D/o · phone, programme + batch years · Year N · section, admission no., roll no., hostel, status pill, Open. 20 per page. Old filter box, table and description gone. Filters shared with the download in `src/lib/student-directory.ts`.
- **Download list** (`/students/directory/export`): the list as filtered on screen, CSV that opens in Excel (admission no., registration no., APAAR ID once migration 57 is in, name, parents, gender, DOB, blood group, category, religion, phone, email, programme, batch, year, section, roll no., hostel, status, admission date). No Aadhaar. Needs `student.profile.view`; audited `student.export`.
- Fix: the list showed a student's first enrollment when none was active; now the active one, else the latest year (`isLaterEnrollment` in `lib/students.ts`).
- **Registration No.**: the student number is now called "Registration No." everywhere (student record, My Profile, admit window, marksheet, hours reports, docbook, certificate PDF, import template column `registration_no` with the old header still accepted). Certificate templates use `{{registration_no}}` ("Reg. No.") — defaults and the three live templates (TC, migration, course completion; audit `template.update`); `{{council_enrollment_no}}` still works. Same column (`student.council_enrollment_no`). The college's own registration (Institution, letterhead) and staff council registration are unchanged.
- **APAAR ID** (optional): new table `student_apaar` (**migration `database/57_student_apaar.sql`, NOT YET APPLIED**; registered in `migrate.sh`, `run_all.sql`, mirrored in `schema.ts`). `src/lib/apaar.ts` / `apaar-rules.ts` (12 digits, spaces/dashes ignored, shown "1234 5678 9012", unique across students; tested). On the student record's biodata (view + edit, "optional") and in the download, only once the table exists; saving audits `student.apaar_update`.
- Checks: tsc, eslint, npm test 694/694, build; screenshots of overview (desktop, phone, print) and directory (desktop, phone, filtered); download returned the CSV (one `student.export` audit row from the check); student record still opens; unknown status / page numbers handled.

## 2026-12-23 — Student record on the sky design; edit addresses / guardians / studies / health; sidebar highlight fix

- **Sidebar**: within a section only the closest matching link is highlighted. Before, opening Student Directory lit up both "Overview" (`/students`) and "Student Directory", and Leave Rules lit up Leave Queue too (`/students/leave` is a prefix of `/students/leave-rules`). `isSubActive` in `app-sidebar.tsx` now skips a link when a longer sibling link matches; the special cases (core, curriculum, admissions, communication, training) are unchanged.
- **Student record** (`/students/directory/<id>`, now sky-native): header back to Student Directory, admission no. badge, **Print docbook** and **Edit details** (a window with the photo cropper, biodata, Registration No., APAAR once migration 57 is in, admission date, status). Status line: status pill, Hosteller / Day scholar, programme · batch · Year N · section · roll. Profile card with all biodata facts and the portal login, with a **Create login** window when there is none. The one-time login details box is now a small amber note with Done.
- Tabs with counts: Addresses · Guardians · Studies · Documents · Health · Enrollments (old `?tab=biodata` links open Addresses). Each tab is a card of one-line rows with **Add** (window), **Edit** (window) and **Switch off**; switched-off rows show greyed in a "Switched off (N)" group under the card (the "Show Inactive Records" button is gone). Guardians: Main guardian pill, **Make main**. Documents: Verified / Not checked pill, View file, **Show number** / Hide (Aadhaar reveal, still audited), Verify / Undo verify. Health: outcome and Clinical clearance pills, Report link, valid-until; the "needs a date" note sits in the add/edit window. Enrollments: one row per year (no "Sem"), status and hostel pills, **Make hosteller / Make day scholar** now asks first (it changes that year's hostel fees); Certificates (proper labels and status pills) and Discipline (withdrawn ones greyed) as cards; **Alumni** card only once the student is Passed out or already an alumnus, with Convert / Edit in a window.
- Removed: the seven docbook-section chips, "(Docbook Part N)" headings, the developer note about `enrollment.is_hosteller`, the always-open biodata form and add forms.
- **New edit actions** (`students/actions.ts`): `updateStudentAddress`, `updateGuardian`, `updatePreviousEducation`, `updateHealthRecord` (new report optional, else the old one stays; same date / outcome checks as adding; `updateStudentHealthRecord` in `lib/students.ts`). Each checks the row belongs to the student and audits `*.update` with old and new values. Nothing is deleted.
- **Alumni only via "Convert to alumnus"**: the status list no longer offers Alumni (kept only for a student who already is one) and `updateStudentBasics` refuses a change to alumni, so a student can't become alumni without the alumni record.
- **Docbook** (`/students/<id>/docbook`): screen header now sky (back to record, Summary PDF, Print (A4)); hidden when printing; the A4 sheet is unchanged and treated as a paper document by the skin. Fix: every docbook field was forced to capitalised words (emails printed as "Name@Gmail.Com"); now shown as stored, only the status is formatted ("Active").
- Checks: tsc, eslint, npm test 694/694, build; screenshots of the record (addresses, studies, documents, enrollments, the Edit details window, phone), student 33 (empty tabs), docbook (screen + print), sidebar on Student Directory and Leave Rules. Pages: record 200, old tab links 200, bad reveal id 200, unknown student 404, docbook 200. The new edit actions were not run against live data (no test edits made).

## 2026-12-23 — Student leave: Leave Queue and Leave Rules on the sky design; approval and balance fixes

- **Leave Queue** (`/students/leave`, sky-native): opens on **Waiting** (waiting for the coordinator or the Principal, earliest leave first); tabs Approved · Rejected · Cancelled · All; search and programme filter; 20 per page. One row per request: student, type and days, dates, days left (red when not enough), reason, document. **Approve** (or "Send to Principal" when a coordinator approves a long leave), **Reject** (window with a reason), **Cancel leave** (window). **Add leave** is a window; students grouped by programme year. Old `?status=pending` links open Waiting. The "ledger preview" moved to the student record.
- **Leave Rules & Balances** (`/students/leave-rules`, sky-native), three tabs. Rules: one table, programme years down (only the years a programme has) and leave types across; click the days to edit or switch off. Balances: one row per student with days left per type, search, paging. Leave types: switch off (asks first when staff use it too). Year dropdown only with more than one academic year. **Add leave type** gives its days to every programme year at once.
- **Student record**: new **Leave** tab with days left per type (**Change days** for one student) and all requests this year.
- **Fixes**
  - The Principal (or a super admin) approves a leave over the limit in one step; before, it took two approvals (`studentLeaveApprovedStatus`, tested).
  - Approving leave for a student without a balance saved "0 days allowed"; the balance now comes from the rule first (`createLeaveBalances(..., { missingOnly: true })`).
  - A leave waiting for the Principal (`coordinator_approved`) now blocks overlapping dates and counts against the balance.
  - Saving a rule updates the students in that year straight away (`applyLeaveRuleToStudents`, audit `leave_balance.rule_applied`); days changed by hand stay. The "Backfill" button and `backfillStudentLeaveBalancesForYear` are gone (it overwrote hand-made changes).
  - Two people cancelling the same approved leave can't give the days back twice.
- Checks: tsc, eslint, npm test 698/698, build; screenshots (queue, add window, rules, rule window, balances, types, record Leave tab; queue and rules on phone). Queue rows were checked with sample rows put in the page code temporarily (removed). The balance logic ran on the live database inside a rolled-back transaction (nothing kept). The save, approve, reject and cancel buttons were not pressed on live data.
- Not changed: `/students/my-leave` (student login; per-role pass).

## 2026-12-23 — Promotions on the sky design; completed / dropped students and old-year fees fixed

- **Promotions** (`/students/promotions`, sky-native): opens on the first batch with students and the oldest year that still has students in it. Batch and year dropdowns apply on change and only show when there is more than one batch / year; a switched-off batch is listed only while it still has students. One row per student: year, section, roll no., result, attendance, unpaid fees, then the decision (Move to Year N / Repeat Year N / Complete course / Decide later) and the new section. **Move passed students**, **Move everyone**, **Clear**; **Apply** (top, and again under a list of more than 8) opens a window with the counts and warnings (no passed result, unpaid fees). A refusal keeps what was chosen. With no next academic year the page says so and shows no dropdowns (except final-year completions). Success message now uses `?notice=`.
- **Fixes**
  - "Complete course" closed the year but left the student Active, so they still counted as a current student. The student is now Passed out (audited `student.update`); the login stays on, as before for passed-out students.
  - Setting a student to **Dropped** or **Passed out** on their record left their year active, so they stayed in registers and could be promoted. The current year is now closed too, and reopened when the student is set back to Active / Detained (`syncEnrollmentToStatus` in `lib/promotions.ts`, `enrollmentChangeFor` in `promotion-rules.ts`, audited `enrollment.status_update`). Students who have left can't be promoted.
  - After a promotion the old year's unpaid fees could not be found at the fee counter. A search in the Counter or Student Fee Accounts now also lists earlier years that still have something to pay (`searchStudentEnrollmentsForBilling`).
- Not changed: the fee reports' defaulters list still counts active enrollments only, so old-year dues are missing there. To do in the Fees module.
- Checks: tsc, eslint, npm test 700/700, build; screenshots (real page, desktop + phone; decisions and the Apply window with sample rows put in the page code temporarily, removed). Promote, repeat, complete, the refusals and the dropped / reopened change ran on the live database inside rolled-back transactions (nothing kept). Apply was not pressed on live data. The old-year fee search could only be checked for current students: no earlier year exists yet.

## 2026-12-23 — Promotions: Ready / Needs checking groups

- The batch is split in two. **Ready**: passed, attendance not short, no unpaid fees; set to move up. **Needs checking**: anyone else, and students who have left; set to Decide later with the reasons in the row. Before, everyone who passed was set to move up even with unpaid fees or short attendance (`promotionProblems` in `promotion-rules.ts`; `suggestedDecision` now takes the problems, tested).
- Problems hold a student back but don't block: whoever may promote can still move them. The Apply window lists how many move on from Needs checking and why, and the `enrollment.promote` audit entry names each student with `movedDespite` (worked out on the server).
- "Move passed students" is now **Move ready students**. A student with no fees charged this year shows "No fees charged" (not held back). The batch dropdown always shows, also with one batch.
- Checks: tsc, eslint, npm test 701/701, build; screenshots with sample rows (removed); audit entry checked in a rolled-back transaction. Apply not pressed on live data.

## 2026-12-23 — Certificates on the sky design; new wording and print; certificates kept as issued

- **Certificates** (`/students/certificates`, sky-native): tabs Waiting (oldest first) · Issued · Rejected or cancelled · All; search (name, admission no., certificate no.), certificate filter, 20 per page. **New certificate** is a window (current students first, then those who left). **Issue** opens a window with what to check; **Preview** prints with DRAFT across it; **Reject** / **Cancel** need a reason and keep the row and number. The same page is "My Certificates" for a student login (own requests, "Ask for a certificate", only issued ones open).
- **Checks before issuing** (`lib/certificate-rules.ts`, tested). Blocked when the certificate would be untrue: bonafide / fee certificate for someone who left, TC while still studying, course completion before the course is complete, fee certificate with no fees charged, no batch on record. Only warned: unpaid fees and library books (TC, migration, completion), disciplinary actions (conduct, TC), gender or date of birth not filled in. Warnings passed over go in the `certificate.issue` audit entry (`issuedDespite`).
- **Print** (`lib/certificate-pdf.ts`): page frame, letterhead, number and date, underlined title, justified text with the name in bold, details as an aligned list ("Label: value" lines), seal and centred signature. `lib/pdf.ts` now has exact Helvetica widths (`textWidth`; letterheads on receipts are properly centred too) and grey / slanted text.
- **Wording** rewritten for all six (defaults in `c1-defaults.ts` and the live templates 29–32, 296, 297; audit 1336–1341). New placeholders: parentage, mother_name, he_she, his_her, is_was, dob, admission_date, batch_years, fee_total / _words / fee_paid / fee_balance, fees_due, leaving_date, leaving_reason. After the first line, a line whose detail is missing is left out. The second copy of the default wording in `certificates.ts` is gone.
- **Fixes**: a certificate that wasn't issued could be downloaded without any mark; students can now open only issued ones. Certificates were rebuilt from today's data on every download, so a Year 1 bonafide would later say Year 2: the text is now kept at issue in `certificate_print` (**migration `database/58_certificate_print.sql`, NOT YET APPLIED**). Until then they print from live data for the year of the issue date, and TCs can't be issued (their leaving date and reason live only in the kept text). Numbers are always automatic (one could type anything: certificate 5 is "j8g"). Dates use India time. The same certificate can't be asked for twice while one is waiting. Student record shows the proper names ("Transfer Certificate (TC)", not "Tc") with Open.
- Checks: tsc, eslint, npm test 710/710, build; screenshots with sample rows (removed) on desktop and phone; every type except the TC issued inside a rolled-back transaction (nothing kept), a TC printed from sample details; another student's certificate gives 404. Not checked: keeping the text in `certificate_print` (table not there yet), and the student-login screen (both student logins still have temporary passwords).

## 2026-12-23 — Student ID cards: dropped for now

- Built and then removed the same day at the user's request: page, print route, card layout, links and the PDF box / colour support. No migration, no table. Only trace: `student.id_cards` audit entries from test prints (the audit log is append-only).
- The Students module is complete without it. Next: Staff.

## 2026-12-23 — Staff step 1: overview and directory on the sky design

- **Overview** (`/staff`, sky-native): figures for the office (active, on leave today, leave waiting, to verify, without a login), tiles per right, and **Staff strength** by designation and gender with Print. Before, every staff login saw the college-wide leave figures; now only those who edit staff records / decide leave do.
- **Directory** (`/staff/directory`, sky-native): tabs Active · Inactive · All, search (name, code, phone, email, designation), staff type / designation / no-login filters, 20 per page. The Department column is gone; the department filter shows only with more than one active department. Usernames are no longer listed; the office sees "No login" / "Login off".
- **Add staff** is a window. A refusal keeps the window open with everything typed (`createStaff` returns the message instead of redirecting; before, a used employee code emptied the form). It names what clashes (code and whose it is, login email, username). New checks: real dates, at least 18, joined after 18, designation and department switched on, no Student role. Roles follow the staff type (teaching → Faculty, clinical instructor → Clinical Instructor, others none). `photoUrl` as plain form text is no longer accepted.
- **Download list** (`/staff/directory/export`, new, needs `staff.profile.edit`, audited `staff.export`): the filtered list as CSV with checked qualifications, council reg. no. and experience.
- Sidebar: Staff now has Overview and Staff Attendance (attendance could only be reached from the overview). `lib/staff-directory-rules.ts` (tested), `lib/staff-directory.ts`.
- Checks: tsc, eslint, npm test 715/715, build; screenshots (admin, faculty, phone); a refused add tried in the browser. Adding someone was not pressed on live data.
- To do in step 2: the staff record shows date of birth and more to everyone with `staff.profile.view` (all faculty).

## 2026-12-23 — Staff step 2: staff record

- **Record** (`/staff/directory/[id]`, sky-native): photo and facts, tabs Qualifications · Teaching (subjects this year, coordinator marks) · Leave (days left, requests) · Attendance (last 31 days). **Edit details** is one window for work, teaching and personal details (was two forms), with photo cropping. The council number shows a change waiting for verification.
- **Privacy.** Anyone with `staff.profile.view` (all faculty, the Accountant) could see everyone's date of birth, address, joining date, council no., leave, attendance and certificate scans. Colleagues now get name, post, phone, email, specialisation, experience, checked degrees and subjects. The rest is for record keepers (`staff.profile.edit`, department variant) and the person; leave also for leave approvers, attendance for `staff.attendance.edit`. Scans in `qualifications/` follow the same rule (`file-access-rules.ts`, tested).
- **Fixes**
  - A refusal (used code, bad date…) no longer empties the form: `KeepForm` (`components/sky/keep-form.tsx`), also used by Add staff, Create login and qualifications.
  - Years like 0206 could be saved as a birth year (Hero's record has one); dates are now checked, on My Profile too. A phone number can be cleared.
  - One can't make one's own record inactive (it switched off one's own login). Making someone inactive says what they still hold (subjects, batch coordinator, students on clinical postings, library books).
  - A qualification can be corrected (it had to be switched off and typed again). One's own, added by a record keeper, waits for someone else to verify it.
  - The record, teaching details and login are saved together or not at all; the audit entry lists exactly what changed.
  - `updateStaffProfile` is now only for one's own details from My Profile (it also carried the office edit).
- Shared record pieces moved from the student record to `components/sky/record.tsx`. Banners have space below them on all sky pages.
- Checks: tsc, eslint, npm test, build; screenshots (admin, colleague, phone); add, edit, make inactive, qualification, own profile and the refusals ran on the live database inside rolled-back transactions (counts the same before and after); a refused and an unchanged save tried in the browser. Not checked: uploading a photo or certificate.
- Not changed: the Leave Queue still shows every request and its reason to all faculty (`staff.leave.view`); Staff step 4.

## 2026-12-23 — Staff step 3: verifications

- **Verifications** (`/staff/verifications`, sky-native): qualifications and council number changes are one list, with tabs Waiting (longest wait first) · Verified · Rejected · All, search and a kind filter, 20 per page. Decided ones can now be looked up (who, when, why); before, they vanished from the page.
- **Check** opens a window with the details and the certificate (a photo shows in the window, a PDF opens in a new tab), then Verify / Approve. **Reject** asks for the reason. Refusals keep the window and the text; a decision returns to the same tab, search and page.
- The window points out: no certificate sent, or the same degree already verified on that record.
- **Council numbers belong to one person** (`councilNumberTaken`; case and spacing ignored): a number on someone else's record can't be approved, nor typed in when adding or editing staff. One's own number can't be typed in by oneself under Edit details; it goes through My Profile so someone else checks it.
- **Bell**: "Staff qualifications to verify" is a to-do for record keepers (also on the dashboard; one's own don't count). A decision sends the staff member an update, the first use of `sendUpdate`; nothing shows until migration 56 is applied.
- The decision, its audit entry and the update are saved together. A staff member can no longer remove a qualification at the moment the office verifies it.
- "Check" on a staff record opens the list for that person. `KeepForm` has `danger` and `cancelLabel`. `.leaveRow` columns now always win over the base row (they could lose, depending on stylesheet order).
- Checks: tsc, eslint, npm test 722/722, build; screenshots with sample rows, since removed (nothing is waiting in the live data); verify, approve, reject and every refusal ran on the live database inside one rolled-back transaction (counts the same before and after); faculty get 403.

## 2026-12-23 — Staff step 4: leave

- **Leave Queue** (`/staff/leave`, sky-native): tabs Waiting (starts first on top) · Approved · Rejected · Cancelled · All, search, leave type filter. **Check** shows the days left, classes to cover, exam duty, clinical duty and who else is away, then Approve. Reject and Cancel ask for a reason. Refusals keep the window open.
- **Leave Rules & Balances** (`/staff/leave-rules`, sky-native): Rules (designation × leave type, "Save for every designation"), Balances ("Change days" per person with a reason, "Update from rules"), Leave types (moved here from `/staff/settings`, which now has only designations). A finished year can't be changed.
- **Leave Calendar** (`/staff/calendar`, sky-native): a Monday-first month with holidays; a list on phones. Without a leave-desk right one sees approved leave only, without its kind.
- **Mistakes fixed**
  - Every faculty login could open everyone's leave, reasons and documents. The queue now needs a right to approve, add for others or keep balances (`STAFF_LEAVE_DESK`); `staff.leave.view` alone leads to My Leave and no longer opens staff leave documents.
  - Staff could cancel approved leave after taking it and get the days back. One's own approved leave can be cancelled only before it starts; after that the office does it, with a reason.
  - "Generate Leave Balances" overwrote days changed by hand. Those (found by their `leave_balance.adjust` audit entry) are kept.
  - Leave for next year's dates came off this year's balance. It now counts in the academic year it starts in; dates no year covers are refused.
  - Leave could be rejected without a reason. Approving now also checks the days again (balances may have changed since the request).
  - Clinical rotations warn when the supervisor has approved leave on those dates (list and detail).
  - A document address typed into the form is no longer stored; only an uploaded file is.
- **Rules agreed**: Casual Leave doesn't count Sundays and holidays, the others do (setting `leave.skip_holidays_types`, a tick on each leave type). The Principal's own leave is decided by the admin login, with the Chairman's decision written down.
- **No limit**: a rule with 0 days and "can go over" has no limit. **Live data**: Unpaid Leave added and Compensatory Off set to 0 days (given by hand under Change days) for all 7 designations; this also created the 2026-27 balances of the 2 active staff (12 rows; audited as admin). Fresh installs: add them under Leave types.
- Bell: leave waiting leaves out one's own and includes leave sent on to the Principal; the staff member gets an update for each decision (shows after migration 56).
- Code: `staff/leave-actions.ts` (out of `staff/actions.ts`), `lib/staff-leave.ts`. My Leave keeps its old look until the per-role pass but uses the new actions.
- Checks: tsc, eslint, npm test 732/732, build; about 45 actions and refusals (apply, decide, cancel, rules, days, types, Principal's own leave, faculty attempts) ran on the live database in one rolled-back transaction with counts the same before and after; screenshots with sample rows, since removed. Not checked: uploading a real document, the Principal login's screens (temporary password), and the rotation warning on screen (no approved leave exists).

## 2026-12-23 — Staff step 5: staff attendance

- **Daily register** (`/staff/attendance`, sky-native): one row per person with Present · Half day · On duty · Leave · Absent (press again to clear), times in and out if wanted, and one Save bar with the totals. Half day is new.
- **Monthly report** (`/staff/attendance/report`): working days, each mark, not marked, holidays worked and days worked per person; Print and Download (CSV with a letter per day, audited `staff_attendance.export`). A name opens that person's month (`/staff/attendance/[id]`).
- **My Attendance** (`/staff/my-attendance`, new, for every linked staff login): one's own month.
- **Mistakes fixed**
  - Every faculty login could see everyone's attendance. Only those who may mark it can now; `staff.attendance.view` alone leads to My Attendance.
  - Everyone started as Present, even on approved leave, Sundays and holidays. Approved leave now starts as Leave (a half day as Half day), and on a Sunday or holiday nobody is preset.
  - Future dates and dates before someone joined are refused; the page opens on today in India (it used UTC, so before 05:30 it showed yesterday). Marks and times are checked.
  - Saving rewrote everyone and logged only a count. Only changes are written and the audit entry lists each one; two people marking at once can't undo each other.
- **How days count** (`lib/staff-attendance-rules.ts`, tested): approved leave wins over Absent and over no mark, so leave approved later corrects the report; someone marked as working counts as working. "Leave" without approved leave is pointed out. Working days leave out Sundays, calendar holidays, days to come and days before joining. A cleared mark keeps its row as `none`.
- **Rights**: Office Staff may view and mark (default and live role, saved through the roles screen's own action). No migration.
- Overview shows how many are still to mark today; the staff record's Attendance tab links to the month.
- Checks: tsc, eslint, npm test 740/740, build; saves, refusals, clearing, a stale page and a month's figures ran on the live database in one rolled-back transaction; marking tried on screen without saving; screenshots with sample people, since removed. Not checked: pressing Save in a browser (nothing is marked in the live data), and an Office Staff login (nobody has the role yet).
- Later: times from the door machine (C17) can fill in and out times here. When someone left isn't recorded until step 6, so inactive staff count only on days they were marked.

## 2026-12-23 — Staff step 6: designations and staff record

- **Designations** (`/staff/settings`, sky-native): one row per post with its group (Leadership · Teaching · Clinical · Non-teaching, from a list instead of free text), active staff and kinds of leave; "No leave rules" is pointed out. A new post can take another post's leave rules (`copyStaffLeaveRules`, years still running or to come). A post held by active staff can't be switched off.
- **Live data**: Accountant, Librarian, Clerk and Lab Assistant added through the page's own action (audited as admin), each with Tutor's six leave rules for 2026-27.
- **Migration `database/59_staff_service.sql`, NOT YET APPLIED** (registered in `migrate.sh`, `run_all.sql`, mirrored in `schema.ts`): `staff_service` (last working day, reason, note, council registration valid till) and `staff_document`. Until it is applied the new fields, the Documents tab and the reminders stay hidden and everything else works as before.
- **Leaving**: making someone inactive asks for the last working day and the reason. Refused: a day to come, before joining, or before a day they are marked as working. Coming back clears it (the audit log keeps it). Attendance counts people who left up to that day (`workedOn`); without a date, only the days they were marked, as before.
- **Documents tab** on the staff record: appointment letter, joining report, ID proof, experience certificate, council certificate, relieving letter, other. Lists what is still to add. Read by record keepers and the person (folder `staff-docs`, `file-access-rules.ts`); colleagues don't see the tab or the files.
- **Council registration valid till**: from 60 days before it ends, a to-do for record keepers (bell and dashboard, opens the directory filtered) and one for the person. Nobody changes their own date.
- **Experience** is now past experience (`faculty_profile.experience_years`) plus whole years since joining, up to the day they left: record, My Profile and download. No data change was needed; the import's help text says so.
- **Adding staff**: the post chosen sets the staff type and ticks the usual role (Accountant, Librarian, Clerk → Office Staff).
- Checks: tsc, eslint, npm test 748/748, build. Migrations 56–59 applied without errors on a private copy of the database, and the built app was run against that copy: adding, editing and switching off posts, documents, leaving, coming back, council dates, attendance, downloads, reminders and a faculty login's access were tried by pressing the real buttons, with email off. Live pages checked before the migration. Not checked: the council to-do on the staff member's own screen, and the import.

## 2026-12-23 — Migrations 56–59 applied

- **Applied to the live DB on 23 Dec 2026** by the user, as root: 56 (`user_update`), 57 (`student_apaar`), 58 (`certificate_print`), 59 (`staff_service`, `staff_document`). This replaces the "NOT YET APPLIED" notes above. Tables checked, all empty; the staff record, directory, designations, attendance, certificates, student record and dashboard pages open with the new fields.

## 2026-12-23 — Academics step 1: overview and academic calendar

- **Academic Calendar** (`/academics/calendar`, sky-native): Month (grid plus one row per entry; on phones only the rows) and Whole year (by month, filter by kind, Print). Entries can now be edited; before they could only be switched on and off. **Add holidays** adds many at once: the ones with a fixed date are filled in (Odisha list in `academic-calendar-rules.ts`), the moving ones are dated from the government list.
- **No classes ≠ staff off**: `calendar_event.is_holiday` now means "no classes". A Holiday always stops classes and staff are off. Vacation and exam days stop classes unless unticked, and staff work; setting `academics.staff_off_in_vacation` (Leave, off) makes vacations days off too. `holidaysBetween(from, to)` gives staff days off, `"classes"` as third argument every day without classes (used for the classes a leave touches).
- **Dates are checked**: real dates, last day not before the first, inside one academic year (which is found from the dates), no exact duplicates; the calendar of a finished year can't be changed.
- **Cover follows the calendar**: on days without classes the covers from today on are cancelled and substitutes who were asked or had agreed get a bell update (`cover.cancelled`). When an entry is moved, switched off or no longer stops classes, cover is looked for again from approved leave. The message also says when attendance was already taken, or approved leave that skips holidays falls on those days (its day count is not changed).
- **Overview** (`/academics`, sky-native): figures of the current year (they counted all years), warnings on the tiles, today's classes with substitutes and missing cover, and what is coming up. Sidebar has an Overview; My Classes Today shows only for logins with a staff record.
- **Students** can read the calendar (view only, no staff wording); the page allows `student.self.view`, no role was changed.
- Code: `academics/calendar-actions.ts` (out of `academics/actions.ts`), `lib/academic-calendar.ts`, `lib/academic-calendar-rules.ts` (tested), `lib/academics-overview.ts`. No migration.
- Checks: tsc, eslint, npm test 756/756, build. On a private copy of the database with sample leave and cover, by pressing the real buttons: adding, moving, switching off and on, many holidays at once, refusals (wrong year, past the year's end, twice), covers cancelled and looked for again, the substitute's update, exam days not off for staff; Faculty and Student logins; phone and print. Live pages opened read-only. Not checked: the vacation setting switched on in the app (only its rule is tested), an entry in a finished year (only one year exists).
- **Live data untouched**: the test entry "cv bbfxv" (17/12/0226 to 18/12/2026) is still on the calendar, and no holidays are entered.

## 2026-12-23 — Academics step 2: Subjects & Teachers

- **Subjects & Teachers** (`/academics/offerings`, was "Course Offerings", sky-native): a card per batch studying in the year, one row per subject with teachers, what they teach, classes a week, "No teacher" and "classes without a teacher". Tabs: all, no teacher. Filters: batch, and year once there are two. The semester filter and the separate one-subject form are gone.
- **Add subjects**: ticks the subjects of the batch's own year of study that are missing. Subjects of another year are refused (before, any year could be added).
- **Teachers window**: one teacher can do several parts of a subject; stored as joined codes in `offering_faculty.role` ("theory,practical"; `role_id` = the first), read through `lib/subject-rules.ts`. Someone with classes can only be taken off after choosing who takes them, or "Nobody yet". The new teacher's other classes are checked; past classes keep the old teacher; covers to come are cancelled (substitutes told) and looked for again from the new teacher's leave.
- **Remove / Bring back**: a removed subject's classes stop and no longer block time slots, leave checks or cover (queries now also ask for an active offering). Refused while an exam that isn't published has a paper of it, and in a finished year. Bringing it back returns its teachers and those classes whose time is still free.
- **Timetable**: a teacher put on a class is added to the subject's teachers with the matching part, so they can open its materials and marks. Substitutes are told when a changed or removed class no longer needs cover.
- **Bell**: `subject.given`, `subject.taken`.
- Code: `academics/subject-actions.ts` (out of `academics/actions.ts`), `lib/subjects.ts`, `lib/timetable-changes.ts` (`changeClass`, `ensureTeachesSubject`), `components/academics/subject-forms.tsx`. No migration.
- Checks: tsc, eslint, npm test 765/765, build. On a private copy of the database with sample staff, a GNM batch, leave and covers, by pressing the real buttons: adding, a second part, handing classes over, removing and bringing back, the refusals (time clash, another year's subject, someone who left, open exam paper, nothing changed), the timetable adding a teacher; Principal and Faculty logins; phone. Live pages opened read-only. Not checked: the year filter and a finished year (only one year exists), copying a timetable to another batch, an Office Staff login (nobody has the role).
- **Live data untouched**: B.Sc 1st year still has one subject of seven, and its two Monday classes have no teacher.

## 2026-12-23 — Academics step 3: Timetable

- **Timetable** (`/academics/timetable`, was "Timetable Builder", sky-native): the week as a grid, days down and periods across; day lists on phones. Tabs Batches / Teachers; filters year (once there are two), batch, section, teacher. Pressing a class or an empty place opens its window. Teachers without editing rights start on their own week. Finished years are read-only.
- **Period times**: setting `academics.periods` (default 9:00–16:00 in one-hour periods, lunch 13:00–14:00; editable from the page). Classes outside the periods get a column of their own; nothing is refused for not fitting a period.
- **Changes**: only running and coming classes show, with "From / Until". A change starts today, tomorrow when today's attendance is already taken, or on a chosen later day. Removing keeps classes with attendance and ends them.
- **Extra classes**: a `timetable_slot` with `valid_from = valid_to`. Refused on past days, days without classes, when the teacher is on leave or the time is taken. Left out of weekly counts. Students see it on their timetable; students and teacher get bell updates (`class.extra`, `class.cancelled`).
- **Hospital duty** of the batch or teacher is listed and noted when planning an extra class; it never blocks.
- **Hours by the end of the year**: theory and practical hours held plus still planned (without holidays) against the curriculum. Clinical hours come from postings, not from here.
- **Copy** to a batch in the same year of study, in this or a coming year, or to another section, with or without teachers. Subjects must be added there first.
- **Print**: one landscape page. Fixed for all sky pages: text shown only on paper printed blank because its fade-in started while printing.
- **Teachers who left**: their classes are pointed out and counted as without a teacher. The one-day "Batch Timetable" is now for students only ("My Timetable"); others are sent to the Timetable.
- Code: `lib/timetable.ts`, `lib/timetable-grid-rules.ts`, `lib/batch-task.ts`, `academics/timetable-actions.ts`, `components/academics/timetable-grid.tsx`, `timetable-forms.tsx`. No migration.
- Checks: tsc, eslint, npm test 780/780, build. On a private copy of the database by pressing the real buttons: add, change on a day already held, remove, clashes, extra class added, refused and cancelled, copy to next year, period times, print; Principal, Faculty and Student logins; phone. Live pages opened read-only. Not checked: a batch coordinator's or Office Staff login.
- **Open**: GNM and B.Sc together in one class is still not possible (question to the college).

## 2026-12-23 — Academics step 4: Class Cover

- **Class Cover** (`/academics/substitutions`, was "Substitutions", sky-native): tabs To arrange / Waiting for an answer / Arranged / Last 30 days / For me; batch filter. One list with a teacher to choose for each class, "Suggest for all", "They already agreed", and one button that asks everybody. Teachers who don't arrange cover see only their own requests and their covered classes. The "scan leaves" button is gone: approved leave of the next 30 days is picked up when the page opens.
- **Who is offered** (`lib/class-cover-rules.ts`, tested): nobody on leave, marked absent, on exam duty, in another class or away for one of their own classes at that time. The subject's teachers first, then the lightest day. Hospital duty and "away for part of the day" are listed last and never suggested automatically.
- **Statuses** in `substitution.status`: open, declined, assigned, accepted, `not_needed` (the teacher takes it after all), `not_held`, cancelled. No migration. Not-held classes are left out of attendance and shown as "Not held" to students, who get a bell update; also when it is on again.
- **Asking without leave**: "Ask for cover" for chosen classes of one teacher (training, a meeting). Marking a teacher absent or on leave **today** in Staff Attendance opens cover for classes not over yet; changing it back closes it.
- **Substitutes who go away**: approving their leave, marking them absent or switching their staff record off gives the covers they had taken back to "To arrange".
- **Answers**: "I'll take it" / "I can't" with a note, on Class Cover and My Classes; an answer can be changed later. Bell: `cover.asked`, `cover.accepted`, `cover.declined`, `cover.cancelled`; to-dos "Classes needing a substitute" and "Classes you are asked to take" (also on the dashboard, which said "All clear" before).
- **Fixed**: the kind of leave and its reason were shown and emailed to other teachers (now "On leave" or "Away"); a cancelled request opened again by loading the page; substitutes were not told when leave was cancelled; teachers on exam or hospital duty were suggested.
- Code: `lib/class-cover.ts`, `lib/class-cover-rules.ts`, `academics/cover-actions.ts` (replaces `academics/actions.ts`), `components/academics/cover-forms.tsx`.
- Checks: tsc, eslint, npm test 790/790, build. On a private copy of the database by pressing the real buttons: leave approved and cancelled, suggesting, asking, accepting on both pages, declining, changing an answer, changing the substitute, not held and back, asking without leave, marked absent and back, a substitute going on leave, the same teacher twice at one time; Faculty and Student logins, Principal (pages open); phone. Not checked: a batch coordinator's or Office Staff login; switching a staff record off; live pages opened read-only as Faculty, not as admin.
- **Known gap**: when a not-held class is changed on the Timetable, its students are not told that it is on again.

## 2026-12-23 — Academics: Subjects & Teachers rebuilt after the user's review

- **Subjects come from the Curriculum by themselves** (`syncSubjects` in `lib/subjects.ts`): each batch studying in a year that isn't over gets its year of study's subjects when Academics, Subjects & Teachers, Assign teachers or the Timetable (by someone who can edit it) is opened, and before a timetable is copied. Only what was never there is added, so a subject switched off stays off. Audit: `course_offering.from_curriculum`. "Add subjects" is gone.
- **Subjects & Teachers**: every course always has a section; one without a batch says so and links to Batches and its Curriculum. Table per batch: part, hours required, teachers, in charge, classes a week. "Remove / Bring back" is now "Switch off / Switch on", with "Not taught this year". Tab "Teachers missing" counts subjects where any part has no teacher (the overview too).
- **Assign teachers** (`/academics/offerings/teachers`, new, replaces the small window): all subjects of a batch in one table, teachers per part (theory, practical, clinical), who is in charge, one Save, all or nothing. A side panel lists every teacher with search (name, code, designation), subjects and classes a week. Parts without hours in the Curriculum are left out; a subject with no hours at all has every part. Tutorial hours count as theory, internship hours as clinical.
- **Classes**: taking off a teacher with classes asks who takes them; classes without a teacher can be given to one of the subject's teachers in the same place. Time clashes are refused with the class named. A change someone else made meanwhile is noticed. Leaving with unsaved changes asks first.
- **Bell**: one message per teacher for the whole save.
- Code: `academics/subject-actions.ts` (`assignTeachers`), `components/academics/assign-teachers.tsx` (replaces `subject-forms.tsx`), `lib/subject-rules.ts` (tested). No migration.
- Checks: tsc, eslint, npm test 795/795, build. On a private copy with 42 teachers and two GNM batches, by pressing the real buttons: search, choosing, handing over, clash, nobody yet, switching off and on, two people at once, no GNM batch; Faculty login (view only); phone. Not checked: the question on leaving unsaved, a second academic year, a batch coordinator's or Principal's login.
- **Live data**: opening the page added the five missing B.Sc 1st year subjects (all seven are there now).

## 2026-12-23 — Subjects & Teachers: teacher names, classes per part, finished years, posting supervisors

- **Teachers**: two names per part, one under the other, then "+3 more"; it opens a side panel with everyone, by part, with designations (`components/academics/teacher-names.tsx`). Assign teachers shortens its boxes the same way.
- **In charge is gone** (user's decision) from Subjects & Teachers, Assign teachers, the staff record, Lessons and the student's assignments page. `course_offering.coordinator_staff_id` stays in the database and the access checks still read it, but nothing sets it any more; it was empty for every subject. It is cleared when that teacher is taken off the subject.
- **Classes** are shown per part (`classesByPart`): "2 a week", "Not on timetable", or "Hospital postings" (links to Rotations of the batch) for clinical. "None yet" is gone. A finished year shows a dash.
- **Finished years are view-only**: no Assign buttons, the Assign teachers address goes back to the list, and `assignTeachers` refuses (before, only switching off and on did).
- **Hospital postings**: once a course is chosen, its clinical teachers for that batch come first in the supervisor list, everyone else below; the same when editing a rotation (`listClinicalTeachers`, `components/clinical/supervisor-fields.tsx`). Anyone can still be chosen. On the new rotation form the dates moved above section and course.
- Code: `lib/subjects.ts`, `lib/subject-rules.ts` (tested). No migration.
- Checks: tsc, eslint, npm test 799/799, build. On a private copy with sample teachers and a finished year, by pressing the real buttons: the panel, saving teachers, taking off an old in-charge, saving from a page left open after the year ended (refused), creating a rotation and opening it for editing; Faculty login (view only); phone. Not checked: Principal, batch coordinator and Office Staff logins.
- **Open** (told to the user, not decided): a teacher-wise view, who teaches which portion, planned against required hours on this page, guest lecturers, print, one batch at a time.

## 2026-12-23 — Subjects & Teachers: a plain list, and a page for each subject

- **List** (`/academics/offerings`): course tabs, then years of study; one batch at a time. One line per subject: type of class, hours, and "8 teachers", "Not assigned" or "Practical / Lab missing" — no names. The whole line opens the subject. An orange dot marks years with teachers missing; a year without a batch says so. The "Teachers missing" tab and the batch filter are gone; `?batchId=` still opens that batch's year. This replaces the names and side panel of the entry above.
- **Subject page** (`/academics/offerings/[offeringId]`, new): a card per type of class with its hours, everyone who teaches it, its times on the timetable, and for clinical the subject's hospital postings. "Change teachers" opens the teacher panel and saves from there, also asking who takes the classes of someone taken off. "Switch off" is in the "…" menu (`components/sky/more-menu.tsx`, new shared part).
- **Assign teachers** (`/academics/offerings/teachers`) stays for a whole batch at once; both use the same panel and saving (`usePlan` in `components/academics/assign-teachers.tsx`).
- Code: `lib/subject-rules.ts` (`teacherStatus`, `chooseYear`, tested), `lib/subjects.ts` (`toAssign`, `findSubjectPlace`). No migration.
- Checks: tsc, eslint, npm test 801/801, build. On a private copy with sample teachers, a posting, a 2nd year batch and a finished year, by pressing the real buttons: changing teachers with classes handed over and given, closing without saving, switching off and on, the bulk page, a finished year, an address that doesn't exist; Faculty login (view only); phone. Not checked: Principal, batch coordinator and Office Staff logins; two batches in the same year of study.
- **Assign teachers, same day** (user's request): boxes show "2 teachers" instead of names; pressing it opens a scrolling list of them (`TeacherList`), the + beside it opens the panel to add or remove. Someone who left isn't counted ("9 teachers · 1 has left"). Checked on a private copy with 10 teachers in one box, saving included, and on a phone.

## 2026-12-24 — Back arrow on every page

- A round arrow beside the title, without a page name, replaces "← Page name" on all pages that had it (sky and old style, receipt and exam print pages too). Pages without a back link before, such as module overviews, still have none.
- It opens the page the user was on before. With nothing visited before (opened directly) it goes one level up, the `back.href` each page still gives. Tabs and filters don't count as another page; a saved form isn't returned to; step 2 goes to step 1.
- Code: `components/back-button.tsx` (`BackButton`, and `VisitedPages` in the app layout, a list per browser tab in sessionStorage), `lib/back-rules.ts` (tested). `back` on `SkyHero`/`PageHeader` takes only `href`. No migration.
- Next.js shows an already loaded page during the popstate event, before later listeners run, so `VisitedPages` also looks at `window.event`.
- Checks: tsc, eslint, npm test 810/810, build. In a browser on a private copy as admin: the cases above, from another module by the sidebar, browser back and forward, after a reload, unsaved changes, desktop and phone width. Not every page was opened one by one.

## 2026-12-24 — Timetable: class times set by the college, a fill page, a teacher list

- **Class times** (`/academics/timetable/times`): start of the day, periods and their length, breaks, days with classes and when each ends (half days). Setting `academics.class_times`, not seeded and with **no default**: until it is entered the timetable can't be filled. The old `academics.periods` setting (our own 9 to 4 with lunch at 1) is no longer read; its row stays in the database. When the times change, weekly classes that follow the periods can move along (`moveAlong`; checked for clashes after all have moved; from tomorrow for today's weekday once attendance is taken today).
- **Fill timetable** (`/academics/timetable/fill?batchId=`): subjects with "3 of 5" periods a week beside the week; pick a subject, teacher, section and periods at a time, press the places, save once (`fillTimetable`, all or nothing). Places where the teacher is busy are closed.
- **Timetable**: course tabs and years of study like Subjects & Teachers, "GNM: no batch in 1st year yet". The subject of a class can be changed. "Free" is no longer offered: an empty place is free.
- **Teachers tab**: searchable list with classes and hours a week, busiest first; each opens that teacher's week.
- **Hours**: a student's week counts only one's own section. "Enough hours?" says what to do ("Add 2 periods a week", "8 hours short", "too many"), for the section that gets least. Days on which a whole section is on hospital duty are left out unless the setting "Students attend classes on hospital duty days" is on (default off, our choice until the college answers).
- **Messages**: teachers and students get "your timetable has changed" (`timetable.changed`) after weekly changes; `sendUpdateOnce` keeps one unread message instead of many.
- Code: `lib/class-times-rules.ts`, `lib/timetable-fill-rules.ts` (tested), `lib/timetable-grid-rules.ts` (`yearHours` per section, `hoursAdvice`, `weeksLeft`, `studentWeek`), `components/academics/class-times-form.tsx`, `timetable-fill.tsx`, `teacher-weeks.tsx`, `components/sky/use-leave-warning.ts`. No migration.
- Checks: tsc, eslint, npm test 821/821, build. On a private copy with sample teachers and two sections, by pressing the real buttons: class times entered and changed with 16 classes on the week, filling, undo, two sections at one time, a place taken or a class removed meanwhile (nothing saved), another subject, add, take off, extra class, copying to a section refused, hospital duty; Principal, Faculty and Student logins; phone; print. Not checked: a batch coordinator's or Office Staff login, copying to another batch or year.
- **Open**: one set of class times for the whole college (GNM and B.Sc the same). New classes without a first day count from the start of the year, as before; look at this again with Attendance.

## 2026-12-24 — Timetable: made day by day as a list (replaces Class times and Fill timetable above)

- User's decision: nobody enters a day start, periods or minutes on a page of their own. A class has a subject, start and end; each day is a list in order.
- **Edit timetable** (`/academics/timetable/edit?batchId=`, "Make timetable" while empty): **class length** once at the top, in minutes per kind and per course (starts empty). A card per day with No., subject (code and name), type, teacher, for (only with sections), start, end, and "Add class", "Add break", "Copy to…" / "Copy from…". One Save for the week, with Undo.
- **Times follow** (`lib/day-list-rules.ts`, tested): the end comes from the class length, the next class starts where the last ended. When something changes, the rows below move down only as far as needed (a free time takes it up) and move up only until the first free time. Removing a class leaves the free time, with "Move the rest up". Row menu: add after, same time for another section, move up or down, remove. A new day starts at the time of the day before it.
- **Clashes** show at once on the row: the teacher in another batch (batch and year named) or with the other section, the same students twice, a break, an extra class. Save goes to the first problem. The server checks everything again and saves all or nothing (`saveWeek`); if someone else changed the week meanwhile it is refused (`weekStamp`).
- **Attendance taken**: past classes keep their old times; once attendance is taken today, today's weekday changes from tomorrow. Covers of a moved class are cancelled and looked for again, as with a single change.
- **Week table**: its columns come from the classes and breaks themselves (`weekColumns`): the times used most, long classes split where shorter ones fill them. Classes of a day with other times stand in the nearest column with their own time (`dayCells`). It shows the week as it runs from tomorrow, so a changed class isn't there twice on the day of the change.
- **Add one class** and extra classes have Start and End again, End filled in by itself. A weekly class can't run into a break. Copying to another batch takes the breaks along when it has none.
- **Stored** in settings, no migration: `academics.class_lengths` (by course) and `academics.breaks.<batch>.<year>`; both are left out of the Settings page. The setting `academics.class_times` is gone (it was never saved on the live database).
- Code: `components/academics/timetable-editor.tsx`, `lib/day-list-rules.ts`, `lib/timetable.ts` (`toDayRows`, `otherClasses`), `lib/timetable-changes.ts` (`checkedLater`, `beginOn`), `setSettingIn`, `SkyMore` items can act at once. Removed: `class-times-rules.ts`, `timetable-fill-rules.ts`, `class-times-form.tsx`, `timetable-fill.tsx`, the pages `times` and `fill`.
- Checks: tsc, eslint, npm test 839/839, build. On a private copy with sample teachers, by pressing the real buttons: a week made from nothing and copied to other days, breaks added and moved, clashes, two sections, changes with attendance taken today and before, classes changing places, someone else saving meanwhile, a teacher taken meanwhile (nothing saved), only a break or only a length changed, a new length for the whole week, copying to another batch, single and extra classes, leaving unsaved; Principal, batch coordinator, Faculty and Student logins; phone; print. Not checked: an Office Staff login, copying to a later year.

## 2026-12-24 — Substitute Teachers (replaces Class Cover)

- User's decisions: the name is "Substitute Teachers", and a substitute teaches the absent teacher's subject. The address stays `/academics/substitutions`.
- **List**: one row per absent teacher (dates, classes, what is left to arrange) in Today / Coming up / Past (30 days) / For me; the most urgent first. Weekly classes without a teacher, or of one who left, have their own line with a link to the Timetable. Opens on Coming up when nobody is away today.
- **One absent teacher** (`/academics/substitutions/[staffId]`, 0 = classes without a teacher): every class by date. A side panel with search chooses a teacher for this class, the same weekly class, or all; it shows who teaches the subject, for how many of the classes they are free, how many they have taken this year, and why the others can't. Nothing is saved until "Ask" (or "Save" with "They already agreed"). "No substitute" also works for several classes at once; students get one message for all.
- **Suggest for all** (`suggestAll`): fewest taken this year plus lightest day, the subject's teachers up to 4 classes ahead (our choice), and one person per weekly class where possible.
- **Teacher away** (was "Ask for cover"): search the teacher, from and to date (at most 180 days), tick the weekly classes. Holidays are left out. Opens that teacher's page.
- **Day list** (`/academics/substitutions/day?date=`): the substitutes of any day, to print for the notice board.
- **No double booking**: a class someone was asked to take, or agreed to, blocks a weekly or extra class at that time (`coversInTheWay` in `lib/academics.ts`, used by every timetable save) and exam duty (`coversDuring`). Saying yes checks again whether the teacher is still free. Saving substitutes takes the timetable lock.
- **For me**: "I can't take any" beside "Take them all".
- Code: `lib/class-cover-rules.ts` (`absences`, `spansOf`, `alike`, `canTake`, tested), `lib/class-cover.ts` (`loadCoverDays` reads any number of days in one go, `loadCandidates`, `countCoversTaken`, `classesWithoutTeacher`), `lib/cover-view.ts`, `components/academics/cover-forms.tsx`, `academics/cover-actions.ts` (`reopenCover` is gone: choose a teacher instead). No migration.
- Checks: tsc, eslint, npm test 847/847, build. On a private copy with 32 teachers and a 30-day leave, by pressing the real buttons: suggesting, one class, weekly, all, asking, agreed for one and all, changing, not held for five, teacher away with a holiday and twice the same; a teacher accepting, refusing, and accepting while on exam duty (refused); a weekly class (one class, and the week editor) and exam duty at the time of a substitute class (refused); Principal, batch coordinator, Faculty, Office Staff and Student logins; two people giving one teacher two classes at the same moment (one is refused); half-day leave; phone; print on wide and narrow paper. Not checked: a teacher who left still having weekly classes.

## 2026-12-24 — Academics Overview: batch by batch (replaces the overview of 2026-12-23)

- Agreed with the user. The same numbers no longer stand in the strip and the boxes, and every problem says which batch it is in.
- **Strip**: only today: classes today, on now, teachers away, need a substitute (the last two only for those who arrange substitutes, a coordinator's own batches for the last). "Not held" classes don't count.
- **Boxes**: plain links. Only Substitute Teachers keeps a count: "N to answer", or "N to arrange for later" (after today), so nothing waiting is hidden.
- **Batches**: a row per batch (subjects, teachers, timetable, today), amber where something is missing, linking to that batch in Subjects & Teachers or the Timetable. "Not made yet" for a batch without a timetable; a course without a batch says so, with "Create a batch". Subjects with clinical hours only need no classes on the timetable. The week counts from tomorrow, like the Timetable page.
- **Classes today**: a line per batch with what is on now or next and what is missing; opens to the whole day. A teacher who left shows as "Left the college" (before, the name stood there as if nothing was wrong). The page reads itself again when a class begins or ends (`components/sky/refresh-in.tsx`).
- **Coming up**: small when empty, with "Add holidays" while the year has none.
- Code: `lib/academics-overview-rules.ts` (`batchStanding`, `batchDays`, `whenIs`, `minutesToChange`, tested), `lib/academics-overview.ts` (`loadAcademicsOverview`, `countTeachersAway`). No migration.
- Checks: tsc, eslint, npm test 861/861, build. On a private copy with the real data and with six batches: leave, a teacher who left, not held, a substitute, sections, no timetable, all assigned, a holiday, no academic year, every link, the page changing by itself when a class ended; Principal, coordinator, Faculty, Student; phone. Not checked: Office Staff.
- **Open**: classes on hospital duty days still show as normal classes, as elsewhere (question to the college).

## 2026-12-24 — Batch states: current, course over, passed out

- User's decisions: a batch leaves daily work by itself when it passes out; no junior batch, a repeating student stays in their own batch.
- **The state is worked out, not stored** (`batchState` in `lib/batch-rules.ts`, tested; read by `lib/batch-states.ts`). No migration. *Current*: the course is running, or hasn't started. *Course over*: the last year has ended but students are left. *Passed out*: course over and nobody left. *Switched off*: by hand, only for a batch made by mistake. When the current year has ended and the next isn't current yet, last-year batches already count as over. Without an academic year everything is current.
- **New work**: exams, notices, feedback, hospital duty, health checks, own hours and own attendance classes take current and course-over batches (a repeating student still needs them); admission and import only current ones. Exams, feedback, hospital duty and admission also refuse a forced save (`closedBatchProblem`); admission checked nothing before.
- **Looking up**: directory, attendance shortage, hour shortfalls, exams, rotations and logbook list passed-out batches under "Passed out" (`components/batch-options.tsx`). The two reports then read the finished students (`reportStatuses`), without warnings or edits.
- **Batches page**: running, "Passed out (n)" with a link to its students, "Switched off (n)". A course-over batch shows "N students to complete", linking to Promotions. Completing the last student says "The whole batch has passed out now." Switching off is refused with students, sections or completed students.
- **A student repeating the last year** gets no subjects or classes, because their batch's course is over; exams work.
- Checks: tsc, eslint, npm test 866/866, build. On a private copy with a course-over, a passed-out and an empty batch: every list above, both reports, forced saves (exam, feedback, hospital duty, admission, switch-off), a repeat exam, completing the last students, admin and coordinator, phone. Not checked by hand: a real import file, health checks saved, a feedback draft whose batch passes out meanwhile.

## 2026-12-24 — Academic Calendar: month with bars, entries per batch, exams by themselves

- User approved the plan and chose a tick on each exam ("No classes for this batch during this exam").
- **Migration `60_calendar_batches.sql`** (additive; the user runs it as root): `calendar_event_batch`, `calendar_event_option` (staff off), `exam_option` (no classes). Kinds are now Holiday, Vacation, Event; Exam Window and Other are switched off, old entries keep them. Before it is run everything opens and plain entries save; batches, "Staff are also off" and the exam tick say that the change (60) has not been run.
- **Month**: one bar per entry (`monthWeeks`, tested), three lanes and "+n more"; a bar opens its details with Edit and Switch off, an empty day adds an entry, an exam opens its own page. Phones get the list. Whole year and Print show the batch; switched-off entries are folded there.
- **Entries** are for the whole college or chosen batches. No classes: always on a holiday, chosen otherwise. Staff off: always on a holiday, chosen on each vacation (replaces the setting `academics.staff_off_in_vacation`), never when only some batches are off. "Tell students and staff" sends a bell message to those concerned.
- **Exams** are read from the Exams pages (own dates, else those of the papers; cancelled ones left out). Making, changing, cancelling or reopening a ticked exam cancels the covers of its batch or looks for cover again.
- **Add holidays** only suggests names; nothing is ticked. Making a day free on which exam papers are set gives a warning.
- **Days off have one reader**, `lib/days-off.ts` (`whyNoClasses(date, batchId)`, `daysOffBetween(from, to, "staff" | {batchId})`); timetable, substitutes, attendance, staff leave, staff attendance, dashboards and the Overview use it. A student sees only what is for everyone or their own batch.
- Checks: tsc, eslint, npm test 870/870, build. On a private copy before migration 60 (messages) and after: batch entries, twins, covers cancelled and reopened for the right batch only, moving an entry between batches, two same saves, exam tick through create, edit, shorter, longer, cancel, reopen and off, paper warning, Add holidays, staff off in a vacation, a batch without classes today, student, faculty, Principal, phone, print. Not checked by hand: applying for leave across a vacation with staff off, and taking attendance on a batch's free day (only the functions they use).

## 2026-12-24 — Attendance: pages added and removed (before going page by page)

- User approved the list. No migration.
- **Class Attendance** (`/attendance`) is now one page for a day: classes per batch, taken or not, Mark or Open; "Not taken on earlier days"; students absent from every class for N days in a row without approved leave (setting `attendance.absent_days_alert`, 3 until changed); Extra class and Paper sheet as buttons. Teachers get "My classes / All classes". It replaces "Take Attendance" and "Sessions & Pending" (`/attendance/sessions` leads here).
- **One student** (`/attendance/students/[enrollmentId]`): each subject, every class missed by day, Print, Disciplinary action (moved here from the low attendance list).
- **Monthly Register** (`/attendance/register`): one batch, one month, all subjects or one, to print. Grey is a day off or a weekday the timetable leaves free (`weekdayWithoutClass`). No percentage on purpose: the official one is by hours, the register counts classes.
- **Low Attendance** (`/attendance/shortage`) has the batch figures on top (`/attendance/summary` leads here). Nobody is ticked at the start.
- **Marking** (`/attendance/take`): a timetable class has no time, type or hours boxes any more, an extra class does. "Lock immediately", Lock/Unlock and "Recompute All" are gone; Lock/Unlock changed nothing once a class was 24 hours old.
- **Refused now, by the server** (`registerProblem`): a day that hasn't come, a class not on the timetable that weekday, a day off (an extra class may still be saved), a class marked as not held, the same subject at the same time twice, an extra class over a timetable class, and overwriting what someone else saved meanwhile. Remove needs a reason; the class then counts as not taken and can be marked again without one.
- Code: `lib/attendance-day-rules.ts` (tested), `lib/attendance-day.ts`, `components/attendance/`. Permission `attendance.summary.recompute` is no longer used but left in the list (`verify-c8.ts` counts it).
- Checks: tsc, eslint, npm test 884/884, build. On a private copy with 38 students and three weeks of sample attendance, by pressing the real buttons: mark, change, remove, mark again, every refusal, extra class, warnings (test mail), filters, the setting, old links, print; admin, Principal, Faculty, Student; phone. Not checked: scanning a real paper sheet, a coordinator, a teacher saving.

## 2026-12-24 — Class Attendance (page 1 of the round)

- User approved all five; teachers mark attendance themselves, so Office Staff get no permission. No migration.
- **Class not held**: under each batch, for one, several or all classes of a day still without attendance, with a reason; today or earlier. "Undo" takes it back. Whoever may mark the class may do both. It uses `substitution`: a class whose teacher is away becomes `not_held` as before, any other `called_off` (new status, no teacher in it), so nobody shows as away on Substitute Teachers (`listCovers` leaves it out unless `calledOff`). Read the state with `isNotHeld()`, never by comparing the text. Students and a substitute are told only while the class is still to come. Refused when attendance is saved already, also when both happen at once.
- **Who is absent**: "33 of 38 present" opens the names, absent and on leave.
- **Remind teachers**: a bell message to the ticked teachers with classes that are over and have no attendance, today's included (`listNotTaken`, `listTeachersToRemind`). Needs `attendance.session.take_any`. A second reminder replaces an unread one.
- A batch shows "3 of 5 taken" once. The Academics Overview shows "Attendance taken / not taken" beside today's classes.
- Code: `attendance/day-actions.ts`, `components/attendance/not-held-form.tsx`.
- Checks: tsc, eslint, npm test 885/885, build. On a private copy by pressing the real buttons: one class, all classes, a class with a substitute, undo, saving attendance meanwhile, another teacher's class (refused), reminders twice, messages to students and substitute; admin, Faculty, Principal, Student (pages only for the last two); phone.

## 2026-12-24 — Attendance Overview

- User asked for an Overview like the other sections and approved the plan. No migration.
- **Overview** (`/attendance`): today's classes, taken, not taken, students absent from every class taken today; boxes for the three pages; one row per batch (students, today's classes, average, low), each figure opening that batch on its page; "Not taken on earlier days" with Remind teachers; "Absent N days in a row". Teachers get their own classes in the strip and in the not-taken list. Students go to My Attendance.
- **Class Attendance** moved to `/attendance/classes` and shows only the classes of the day; `?batchId=` opens a batch. Use `CLASSES_PATH` and `dayPath()` for links. Old links with `?date=` and `/attendance/sessions` lead there, `/attendance/summary` leads to the Overview.
- **Low Attendance** no longer has the batch table.
- Code: `lib/attendance-day.ts`, `countAbsentAllDay` in `lib/attendance-day-rules.ts` (tested).
- Checks: tsc, eslint, npm test 886/886, build. On a private copy with sample attendance: figures before and after two classes were taken, batch links, reminder, not held, old links, menu; admin, Principal and Faculty (pages opened), Student; phone. Not checked: Vice-Principal, a batch coordinator.

## 2026-12-24 — Marking one class (page 2 of the round)

- User approved the plan. No migration.
- **Page** (`/attendance/take`): one row per student with Present / Absent; Late, On duty and a remark under "…". A bar at the bottom stays in view with the count and Save, which leads back to that day. Asks before leaving unsaved marks. The class note, "Reset" and the hours box of an extra class are gone (hours come from its times).
- **Leave comes only from approved leave** (`settleMark`): "leave" without it is refused by the server, and someone on leave is never "absent". Leave approved later turns Absent into Leave, cancelled leave turns it back (`updateMarksForLeave` in `lib/attendance-leave.ts`, in the same transaction as the decision; percentages and hours follow). Teachers don't see the reason of a leave, also not in older remarks.
- **Hospital duty** (`listHospitalDuty` in `lib/attendance-away.ts`) starts as On duty and counts as present, as before.
- **Who is on the list** (`getRegisterStudents`): who had joined by that day (`student.admission_date`; empty counts as joined), and everyone already marked in that class.
- **Correcting**: `attendance.lock_after_hours` now counts from saving, not from the end of the class (`isCorrectionOver`). After that only `attendance.session.edit_locked` (Principal, Vice-Principal, admin), with a reason. Removing and marking again starts the time anew (`created_at` is set again).
- **Changed meanwhile**: the page carries `registerVersion`; a save on top of someone else's change is refused.
- "Saved by … (2 days later)" and the last change with its reason come from the audit log (`registerHistory`). Class Attendance shows "Saved N days later". Teachers may mark a missed class on any later day.
- **Daily fingerprint check (planned)**: it tells who came to college, this page who sat in a class. `startingMark` is the one place where a student's first mark is decided; the scan must not change it, only be shown beside the name.
- Checks: tsc, eslint, npm test 891/891, build; `verify-c8`, `verify-c9`, `verify-attendance-sheets` on the copy (two of them updated to the new rules). On a private copy by pressing the real buttons: teacher marks, corrects, is refused after 24 hours; Principal changes with a reason; changed meanwhile; forged leave; leave approved and cancelled; extra class saved, changed, removed; a simulated photo of the paper sheet, saved; phone. Not checked: a photo of a really printed sheet, Vice-Principal, a substitute saving.

## 2026-12-24 — Paper sheets in bulk, with signatures (replaces C18's one sheet per class and day)

- User approved: bulk sheets per batch, shadow and curl to check, ask when no cross is found, a cleaner print page; and asked for a signature space for each student.
- **Migration `61_attendance_sheet_batch.sql`** (additive; applied on live 24/12/2026): `attendance_sheet_set` (batch, section, frozen student list, copies); `attendance_sheet` gets `set_id`, and its class columns may be empty. One row per paper copy, so each has its own number. Before it is run, everything else on the Attendance pages works; printing and reading say that change 61 has not been run. Sheets printed the old way can't be read any more (one existed on live, never scanned).
- **Printing**: Class Attendance → Paper sheets (batch, section, 1–100 sheets), or Paper sheet → Print more sheets inside a class. `canPrintSheets`: takes any class, or teaches the batch; a substitute through the open class. `/attendance/sheets/[setId]/print` shows the first copy and prints all.
- **Paper**: 50 students a page; cross box, name, number, signature box; subject, date, teacher and time written by hand. Layout in `attendance-sheet-rules.ts` (mm).
- **Reading** (`attendance-sheet-omr.ts`): every box is found again by its printed outline, row after row (`trackColumn`), so bent paper doesn't matter; a column that is one row off doesn't count. Ink is measured against the paper right around it, so the edge of a shadow is not ink. A box that isn't found is "unclear"; under 75% found, the photo is refused.
- **Cross and signature must agree** (`prefillFromScan`): crossed and signed, or neither, is to check. Signatures count only when at least half of those not crossed signed (`signaturesUsed`). Leave and hospital duty stay, and only a signature is asked about.
- **Filling in**: open the class, Paper sheet, photo. The upload names the class (`openClass`); another batch's or section's sheet is refused, and a sheet already saved for another class too (`sheetProblem`, checked again under a lock at Save by `lockScansFor`). After "Remove" the sheet is free again. Photos can be used only by who took them. Yellow rows turn white once the teacher has decided; Save asks when some are left, or when there is no cross and nobody absent.
- Checks: tsc, eslint, npm test 900/900, build; `verify-c8`, `verify-c9`, `verify-attendance-sheets` on the copy. About 140 computer-made photos (hard shadow, bent to 5 mm, dark, glare, blurred, far, turned, faint pencil, ticks, signatures over the edge, unsigned sheets): no student marked wrong; dots, some blurred boxes and missing signatures come out to check; paper bent 6 mm or more, a covered corner or a very dark shadow is refused. On the copy with photos made from the printed PDF: print, two pages, not a sheet, two sheets, empty sheet, to check, save, same sheet for another class, other batch, other teacher, student, phone. Not checked: a really printed sheet with a phone camera, a substitute printing.

## 2026-12-24 — Paper sheet: letterhead, year and table, no student signatures

- User asked for: the college letterhead, programme and year of study instead of the batch, a table with one row per student (name, registration no., box) and room for the teacher's signature only. The student signatures of the entry above are gone, with everything that read them. No migration.
- **Paper** (`drawSheetPage`): letterhead from `loadLetterhead()`; title "BSC Nursing, 1st Year" (year of most of its students, plus the section), kept in `attendance_sheet_set.title`; one wide table up to 25 students on a page, two side by side up to 50 (`sheetTables`); the code strip moved to the bottom edge. Registration no. = `student.council_enrollment_no`; without one the roll no. is printed ("Roll 2026-001"). Long numbers are squeezed, never cut. Positions of the boxes depend on the number of students on the page.
- **Reading**: only the cross counts. `ABSENT_MIN_INK` 0.16 (crosses 0.28 and more, one stroke 0.18, a fat dot 0.14). The strip is also read against the paper beside it, for a shadow across it. Sheets printed earlier the same day can't be read; make new ones.
- A sheet with none of the class's students (printed before the batch moved to its next year) is refused.
- Checks: tsc, eslint, npm test 897/897, build; `verify-c8`, `verify-c9`, `verify-attendance-sheets` on the copy. More than 150 computer-made photos with the real letterhead: no student marked wrong. On the copy, with photos of the printed PDF: print, save, every refusal; Faculty, admin, Student. Not checked: a really printed sheet with a phone camera.

## 2026-12-24 — Paper sheet photos from a phone

- **`next.config.ts`**: `allowedDevOrigins` holds this computer's own network addresses, read when `next dev` starts, so the ERP can be opened from a phone on the same Wi-Fi (`http://<computer's address>:3000`). Only `next dev` reads it. After changing Wi-Fi, restart `npm run dev`.
- **`sheet-scan-uploader.tsx`**: a photo that `createImageBitmap` can't open is opened through an `<img>` instead. If it still can't be shrunk and is over 5 MB, the page says the photo is too large (before: "Not sent. Check the connection").
- **Checked** on the copy: production build behind an https proxy that passes on the address and refuses uploads over 10 MB, signing in through the form. A class of 70 on 2 pages, photos of 12 and 50 megapixels stored sideways (6 to 18 MB, sent as 0.9 to 2 MB). Brave at Android size with touch, and WebKit (the iPhone's engine, on the Mac) at iPhone size, also with a HEIC photo: both pages read, right students absent, saved. A phone that can't shrink the photo gets the message. tsc, eslint, npm test 897/897, build, `verify-attendance-sheets`. **Not checked:** a real phone with a really printed sheet.
- **Go-live, for phone photos to work:** https (the sign-in cookie is `secure`, so nobody can sign in over plain http); nginx `client_max_body_size 10m` (its default of 1 MB refuses the photos), `proxy_set_header Host $host` and `X-Forwarded-Proto $scheme` (server actions compare the address); `UPLOAD_DIR` on a disk that survives a new release, since the photos are kept there.

## 2026-12-24 — Low Attendance (page 3 of the round)

- **Rules** (`low-attendance-rules.ts`, 13 tests): `studentStanding` puts a student as low / close / ok by the weakest part (theory or practical) of each subject; low agrees with exam eligibility. `pctText` never rounds up to the minimum (also on the student's page).
- **Page** (`/attendance/shortage`): lowest first; row = name, weakest subject with its %, "+3 more", classes attended, overall %, "Warned on". Red only on a number that is really low. One choice (`show=low|close|all`) replaces the "Below %" box and "Show everyone".
- **Who sees what** (`getReportScope` in `low-attendance.ts`): somebody who marks attendance only for own classes (a teacher) sees the batches they teach, have on the timetable or coordinate. Everybody else with the report sees all. Used on Low Attendance, the overview's batches and long absent, Monthly Register, one student's page (404 otherwise) and the dashboard box.
- **Warnings** (`sendLowWarnings`): only students who are low, checked again on the server; every batch for Principal, Vice-Principal and admin, for a teacher only batches they coordinate. Email to the student and, if ticked, the parent (no second email to the same address; switched-off guardians left out), plus the student's bell (`attendance.low`). One audit row per student (`attendance.warning.send` on `enrollment`); "Warned on" is read from it. The enrolments are locked while sending, so two people can't both warn. Always about all low subjects, also when the page shows one.
- **Settings**: `attendance.close_margin` (5 points), `attendance.warn_again_days` (7); our choice.
- **Migration `62_low_attendance_warning.sql`** (no table change; **not run on live yet**): takes `attendance.warning.send` from Faculty and Office Staff, and puts in the shorter email unless it was edited. Before it runs everything works, but Office Staff can still warn and the old email text goes out.
- `getShortageList`: `thresholdPct` is gone; `batchIds`, `enrollmentIds`, `userId` and `subjects` are new.
- Checks: tsc, eslint, npm test 910/910, build; `verify-c8`, `verify-attendance-sheets`, migration run twice on the copy. On the copy: Principal, two teachers, office and admin; sending, sending again, no email, shared email, email switched off, a good student, two at once, phone size. Emails went to the mock sender only.

## 2026-12-24 — Attendance Records (page 4 of the round)

- **`/attendance/records`**: a batch's students with classes present, overall % and lowest subject, for this year or an earlier one (`getShortageList({ earlierYear })`, statuses `STUDIED`). Search by name, admission or roll no.; from the Overview it looks in every batch. A switch "Whole year | Month" goes to the Monthly Register and back; the register stays a page, tile and menu entry of its own. Both open on the first batch that has students.
- **`/attendance/students/[enrollmentId]`**: classes present, a bar per subject (two when it has theory and practical) with the minimum as a line, a column per month, the subject table with "Attend the next 6 classes", and every class with teacher, mark and who changed it. Filters: month (latest first), subject, only missed. Graphs are plain CSS (`student-charts.tsx`); a bar or column opens its classes. Years of the student as a switch. `listMissedDays` is gone.
- **Changing one mark** (`changeOneMark` in `attendance-records.ts`): record and mark as seen on the page, new mark, reason (always). Refused when somebody changed it meanwhile, when leave isn't approved, or for Absent on approved leave. The old remark is cleared and kept in the log. Audit `attendance.records.change`; percentages and hours follow in the same transaction. `markChanges` reads the history from the log, also from classes saved again as a whole and from leave.
- **Batch coordinators** (new decision): `getLockedEditScope` now includes the batches they coordinate. They can open and correct a saved class of their batch, always with a reason (`correcting` in `saveAttendanceRecords`), but not take, remove or fill it from a paper sheet.
- **Low Attendance** has no "Everyone" any more; old links go to Attendance Records. Student record: an Attendance button for who may see it.
- Classes needed are counted in classes as long as those held so far (`classesNeeded`), separately for theory and practical. Only for a year that is still running.
- No migration.
- Checks: tsc, eslint, npm test 918/918, build; `verify-c8`, `verify-attendance-sheets` on the copy. On the copy by pressing the real buttons: admin, coordinator (four-month-old class, a whole class), teacher (own recent classes yes, older ones refused also with a changed form), Office Staff (no Change button), Principal; no reason, changed meanwhile, approved leave, earlier year, search, printing, phone size. Not checked: Vice-Principal, a substitute, a year with 1,000 classes of one student.

## 2026-12-24 — Fonts are part of the project

- `next dev` failed with "Can't resolve '@vercel/turbopack-next/internal/font/google/font'": Google now and then answers with another kind of font address (`/l/font?kit=…&skey=…`) that Next.js 16.3.2 can't read. Every build depended on that answer.
- Now `next/font/local` (`src/lib/fonts.ts`) with the files in `src/fonts` (variable woff2, Latin, signs and ₹, open licence beside each). Neither a build nor the server needs Google. Don't use `next/font/google` again.

## 2026-12-24 — A student's attendance: circle, subject pages, classes not taken

- Asked for after the user showed another ERP's attendance summary ("the most important one, we have to win hearts").
- **`/attendance/students/[enrollmentId]`**: the blue band and the subject table are gone. A circle of present / leave / absent by hours with the overall % in the middle (`standing-card.tsx`), one line on how the student stands ("Below 80% in 1 subject"), and the subject bars with classes and "Attend the next 6 classes" in them. Month graph below.
- **Three colours** (`toneOf`): red below the minimum, yellow within `attendance.close_margin` above it, blue higher. Present is blue and leave indigo in the circle, because green and red together fail for colour-blind people.
- **`/attendance/students/[enrollmentId]/subject?offeringId=`** (new): the same for one subject, theory and practical apart, and its classes. A bar opens it; a dropdown switches the subject. Changing a mark there comes back there.
- **"Not taken yet"**: classes over on the timetable without attendance, for the student's section and since the student joined (`listNotTaken` with a batch, `forStudent`). Shown in the circle's list and in the class list, never in a percentage; only for the running year. Who may take that class gets "Mark".
- Shared loading for both pages, and later for the student's own page: `src/lib/student-attendance.ts`.
- Print: circle beside the subjects, two classes in a row.
- After the user's look: Attendance Records has no "Lowest subject" column (it is on the student's page), and its switch says "Overall | Monthly" (the year isn't over, so not "Whole year").
- No migration.
- Checks: tsc, eslint, npm test 921/921, build; `verify-c8`, `verify-attendance-sheets` on the copy. On the copy: admin, Principal, coordinator (Change, no Mark), teacher (Change and Mark only for own), Office Staff (neither), a mark changed from the subject page, a missing class marked, earlier year without classes, wrong subject (404), phone size, printing. Not checked: a student in a section or one who joined late (rules only, in the tests), Vice-Principal, a substitute.

## 2026-12-24 — What was taught, and Classes Taken

- Asked for by the user: see each day's classes with subject, teacher, time and topic, to follow the teaching.
- **Migration `63_class_topic.sql`** (new table `class_topic`: class, unit, topic, who wrote it; **on live since 24/12/2026**). Without it everything works without topics (`loadTopics` gives null).
- **Writing it:** "What was taught" on the page of a class, saved with the attendance; or later with "Write topic" on Class Attendance and Classes Taken. Unit of the syllabus, own words, or both; subjects without units ask only for words. Never forced. Only the class's teacher, its substitute, or who may mark every class. No time limit, unlike the marks; every change is in the log (`attendance.topic.save`). A change of only the topic leaves the marks alone and asks no reason.
- **Class Attendance** shows the topic, or "Topic not written", to those who follow the class.
- **Classes Taken** (`/attendance/taken`, new, tile and menu): a month, with teacher, batch, subject. Starts with a line per teacher (classes, taken, not marked, not held, topic not written); each number opens its classes. Teacher = substitute, else the class's own teacher, else who marked it. Prints.
- **Who sees what** (`classesViewer`): the same people who see every batch's attendance see all, Office Staff included, but only those above can write. A teacher sees their own classes and those of batches they coordinate.
- The Batch, Teacher and Subject dropdowns are always there and list everything, not only what has a class in the month (first version hid a dropdown with one choice; the user missed it).
- **Lesson Plans** shows these topics by itself as delivered ("From attendance"); its completion now is units taught of units in the syllabus, not lessons delivered of lessons planned. The page itself is still the old design; it comes with the Assignments round.
- Checks: tsc, eslint, npm test 930/930, build; `verify-c7`, `verify-c8`, `verify-attendance-sheets` on the copy. On the copy, before and after the migration: admin, Principal, coordinator (sees, can't write), teacher (own only; a changed form for another teacher's class refused; an old class whose marks are closed), Office Staff (sees, can't write), a month of 30 days, an empty month, phone size, printing. Not checked: Vice-Principal, a substitute writing a topic.

## 2026-12-24 — Monthly Register (page 5 of the round)

- User approved the list, with a real Excel file and places to sign. No migration.
- **On screen** (`components/attendance/register-table.tsx`, `register.module.css`): dates, names, % and the "Students present" row stay in view inside a window of its own; month list from the batch's first month; a phone starts at the latest day with a class. A date opens that day in Class Attendance. **Yellow with "!"**: a class of that day is over and not marked (`listNotTaken`, running year only).
- **A box opens the student's classes of that day** (`register/actions.ts` → `loadStudentDay`), with Change where `listMarkChoices` allows it. `changeMarkAction` returns to the register when the query has `back=register`.
- **%** is of that month and by hours (`entryReader` in `attendance-records.ts` + `computeAttendanceStats`), the same as the month on the student's page. **Students present**: came to at least one class.
- **Paper**: letterhead, course and year of study, caption, dates and legend on every page, 34 students on the first page. Signs: one subject = subject teacher (named when there is only one), all subjects = batch coordinator; and the Principal.
- **Download Excel** (`/attendance/register/export`): `lib/xlsx-write.ts` writes a real .xlsx with Node's zlib (a CSV turns 3/4 into a date and 007 into 7). Logged as `attendance.register.export`. A batch the person may not see: 403.
- Code: `lib/attendance-register.ts` (moved out of `attendance-day.ts`), `attendance-register-rules.ts` (tested). `titleYear` moved to `batch-rules.ts`.
- Checks: tsc, eslint, npm test 935/935, build, `verify-c7`, `verify-c8`, `verify-attendance-sheets`. On a private copy: admin, Principal, teacher, coordinator, Office Staff, student (no access), a forged student and batch, changing marks, phone, print. Not checked: the file in Excel itself (well-formed, read back by our own reader and shown by macOS Quick Look), and a printed page.

## 2026-12-24 — Attendance: six rules put right

- From an analysis of the whole section, approved by the user. **Migration `64_attendance_hospital_duty.sql`** (one new `attendance_status` value, `hospital_duty`; safe to run twice; **not on live yet**). Until it is applied, students on duty are still marked "On duty", which counts as present.
- **Hospital duty**: a posted student starts as "Hospital" when a class is marked; that class is left out of percentages and hours (`isNotCounted`). Setting `attendance.count_hospital_duty` counts it as present instead and recounts everybody, hours too. Register letter H. A teacher can still mark such a student Present or Absent.
- **Whole batch or section on duty**: no classes that day, everywhere (`duty-days-rules.ts`, `duty-days.ts`), so nothing shows as "Not taken". Setting `academics.classes_on_duty_days`, moved to the Attendance group. An extra class put on that day is still held.
- **Before its start** a class can't be marked.
- **Remove and mark again** keeps the first saved time (`removedClassSavedAt`). After the time is over the teacher sees who to ask, and the coordinator, Principal, Vice-Principal or admin can mark it.
- **Attendance Records**: "Low in 2 subjects" under Overall.
- **Low only from 5 classes** (`attendance.low_after_classes`), in lists, warnings, dashboard and the student's page. Exam eligibility stays strict.
- `verify-c7a` expected a room clash; rooms are gone, so it now expects two clashes.
- Checks: tsc, eslint, npm test 949/949, build; `verify-c7a`, `verify-c8`, `verify-c9`, `verify-attendance-sheets` on a private copy. On the copy, before and after the migration: a batch of 60 fully on duty, a batch of 40 half on duty, seven days marked, remove and mark again inside and after the limit (teacher, coordinator), all three settings changed and put back, Principal, student, phone size. Not checked: Vice-Principal, a substitute, a section on duty (rules only, in the tests).

## 2026-12-24 — Attendance: full-year sheet

- Plan approved by the user. Third tab of Attendance Records: Overall | Monthly | **Full year** (`/attendance/records/year`). No migration.
- A batch's students against theory and practical of every subject, and overall; registration number; earlier years; "All students" or only those low in a subject. A percentage opens the student's page of that subject.
- **Numbers** are those of Attendance Records: `getShortageList({ withParts: true })`, by hours. Red below the minimum, grey below it with fewer classes than `attendance.low_after_classes`, "–" without a class.
- **Columns** (`yearColumns`): a part the syllabus has hours for is shown before its first class; a part with classes always. Clinical hours are not in it, the legend says so.
- **Classes not marked** (`listNotTaken`, running year only): a notice with the number, on paper and in Excel too, and the subject yellow with "!".
- Paper: letterhead and signatures now shared with the register (`components/attendance/paper.tsx`), batch coordinator and Principal. Excel (`year/export`), logged as `attendance.year.export`; `xlsx-write` can wrap long headings.
- On a phone the registration number is left out.
- Code: `lib/attendance-year.ts`, `attendance-year-rules.ts` (tested), `components/attendance/year-table.tsx`, styles in `register.module.css`.
- Checks: tsc, eslint, npm test 959/959, build, `verify-c8`, `verify-attendance-sheets` on a private copy with 60 students, 7 subjects, 212 classes: every cell compared with a calculation outside the ERP (the only differences: 0.1 where the ERP first rounds to two decimals, as on every page). Admin, Principal, coordinator, teacher (another batch: 403), student (no access), an earlier year, a year without subjects, phone, print. Not checked: the file in Excel itself, a passed-out batch, a batch with sections.

## 2026-12-24 — Academics: hospital duty, exam papers and substitutes

- From an analysis of the whole section, approved by the user. No migration.
- **Teachers at the hospital or on exam duty**: their classes ask for a substitute by themselves, 30 days ahead (`followDuties` in `lib/class-cover.ts`), with "Hospital duty" or "Exam duty" as the reason. The teacher at the hospital is the supervisor of the posting, else of the rotation.
- **Requests close by themselves** when the class isn't held or the teacher is back, and come back when the duty is cancelled. Runs after saves in Clinical, Exams, invigilation, timetable, subjects, calendar and leave, and when somebody who arranges opens the Overview or Substitute Teachers. Logged as `substitution.duty_changed`.
- **Papers**: a class of the same batch at the time of a paper is not held; the day's other classes are. Supplementary and cancelled exams don't count; a paper without a length counts as 180 minutes. An extra class can't be put there. Saving a paper says how many classes are not held.
- **Invigilation**: the staff list warns when somebody has a class then.
- One question for "is this class held": `loadClassStops` + `whyStopped` (`duty-days.ts`, `duty-days-rules.ts`), used by timetable, attendance, Classes Taken, register, leave and substitutes.
- **Fixed**: after a posting was signed off, its past days showed as "not marked"; they stay hospital duty now.
- Known: a substitute who later becomes a hospital supervisor is not released from classes already agreed.
- Checks: tsc, eslint, npm test 967/967, build; `verify-c7`, `verify-c7a`, `verify-c8`, `verify-c9`, `verify-attendance-sheets` on a private copy. On the copy: a rotation made, given another supervisor and cancelled; a paper; exam duty given and taken off; an extra class during the paper refused; past signed-off duty; the setting for classes on duty days on and off (rules only); admin, coordinator, teacher and a student on the paper day. Not checked: a section on duty, Vice-Principal.

## 2026-12-24 — My Classes and My Timetable: the full week

- The last two old-style pages of Academics; contents approved by the user. No migration.
- **Shared week view** (`components/academics/my-week.tsx`, `my-week.module.css`): a row per day and a column per class time, like the Timetable; week by week, today highlighted, Sunday only when it has something. On a phone the seven days on top and one day below. Prints on one landscape page.
- **My Timetable** (`/academics/student-timetable`): teacher of each class, substitute (named once they agreed, "Teacher to be decided" before), extra class, not held, holiday, own papers, own hospital duty with ward and shift. On a student's own duty days their classes are left out, unless the college has classes then (setting). `?date=` opens the week with that day, as notices do.
- **My Classes** (`/academics/my-classes`): own classes with batch, those taken for others with "I'll take it" and "I can't", own ones that need a substitute or who takes them, exam duty, hospital duty, "Mark attendance" from the start of a class and "Marked" afterwards. After saving, the teacher comes back here (`back=my-classes`). Requests in other weeks: a line on top. A login without a staff record goes to Timetable, Teachers; the list for choosing a teacher is gone.
- **Code**: `lib/my-week.ts`, `my-week-rules.ts` (tested). `getSlotsForDates` reads several days at once; `getSlotsForDate` uses it. New in `duty-days.ts`: `loadPapers`, `listHospitalStays`.
- Checks: tsc, eslint, npm test 982/982, build; `verify-c7`, `verify-c7a`, `verify-c8`, `verify-c9`, `verify-attendance-sheets` on a private copy. On the copy: teacher (agree, refuse, mark, come back), two students (one posted, one not), coordinator, admin, a holiday, papers in the morning and afternoon, a week outside the year, phone size, printing as PDF. Not checked: a batch with sections, breaks in the timetable, a printed page.

## 2026-12-24 — Hours Tracking: Overview, Batch Hours, Old Hours

- From an analysis of the section. The user chose an Overview and a batch sheet (print, Excel); **no make-up hours, no hours statement**. No migration.
- **Pages**: `/hours` (a card per batch: hours held of the needed ones by part, how much of the year has passed, average done, students with missed hours, classes not marked; find a student), `/hours/batch` (done and missed by part, still to do; this year, earlier years or the whole course; one subject; `export` for Excel, logged as `hours.batch.export`), `/hours/students/[studentId]`, `/hours/old`, `/hours/my` (same view for the student).
- Removed: Student Reports, Manual & Bulk Entry, Coordinator Shortfalls, Recompute All.
- **Held, missed and not held yet are told apart.** Still to do is counted per subject and part, so extra hours in one never hide missing ones in another.
- **Compared with the year of study**, no longer with the whole course; the dashboard card of students too.
- **Old hours** (before the ERP) are added to what attendance gives and never replace it (`saveOldHours`, logged as `hours.old.save`, with a reason). Before, typing hours stopped the counting for that student and subject. Hours of a year the student has no enrolment for are kept under the present one. For: Principal, Vice-Principal, admin, and a coordinator for their own batch. Teachers and Office Staff only look.
- **Who sees**: `hours.record.view`; a teacher only batches they teach or coordinate.
- **Numbers** come from `loadHourTallies` (`lib/hours.ts`): classes, hospital duty (a missed day is as long as a day of the rotation), old hours. The docbook uses the same. Attendance rows in `student_hours` are still kept in step, but pages no longer read them. The permission `hours.summary.recompute` has no use any more.
- Code: `lib/hours-sheet.ts`, `hours-sheet-rules.ts` (tested), `components/hours`.
- Checks: tsc, eslint, npm test 1015/1015, build; `verify-c7a`, `verify-c8`, `verify-c9` (now tests old hours), `verify-attendance-sheets` on a private copy. On the copy: old hours saved, filled for all, taken away, refused (no reason, too many, not a number, changed by somebody else, another batch); admin, Principal, coordinator, teacher, Office Staff, student; phone, PDF, Excel content; a hospital duty with a missed day. Not checked: the file in Excel itself, a repeater, a passed-out batch, Vice-Principal. `verify-c16a` fails on the copy: it expects 29 clinical permissions for the Principal and finds 25; to look at when we reach Clinical.

## 2026-12-24 — Lesson Plans: moved to Academics and rebuilt, syllabus units prepared

- Contents approved by the user. **Migrations `65_lesson_plans.sql`** (new columns on `syllabus_unit` and `lesson_plan`, new table `class_lesson`: which topics a class taught) **and `66_syllabus_units.sql`** (374 units of 33 subjects; switches off the 21 old section units, two test units and the test lesson plan). **Not on live yet.** Before 65 everything else works as before and Lesson Plans says what is missing.
- **Pages** under `/academics/lesson-plans` (`/assignments/lessons` leads there): all subjects (All | Behind | No plan yet, search, batch); one subject by unit with dates, teacher, classes needed and left; the topics of a unit in one editor; "Taught already" for what was taught without attendance in the ERP; one topic with optional objectives, method, aids, evaluation and books. Print: the whole plan (landscape) and one lesson plan (portrait), with letterhead and signatures.
- **Starting**: from the syllabus, or a copy of an earlier batch's plan. A subject taught over two years: the units of this year are ticked, the ones planned in the other year are left out.
- **Dates** (`followPlan`): the classes still to come on the timetable, in order, theory and practical apart; nothing is stored, so they move with holidays, hospital duty, papers and cancelled classes. Behind from `BEHIND_FROM` = 3 classes too few (Claude's choice).
- **Attendance**: the next topic is ticked for a new class; more than one topic, or "Something else", is possible. Saving links the class to the topic. A topic that was taught can't be taken out of the plan.
- **Who**: `assignments.lesson.edit` for the subject's teachers, and whoever manages all teaching (admin, Principal). A finished year is view-only.
- **Curriculum**: a unit has a part (Anatomy, Physiology), practical hours and topics; "Units are right" ends the note to check them.
- **The printed hours don't add up** to the subject's hours in: BSN203 (units 215, Curriculum 210), BSN403 (75, 90), GNM106 (35, 30), GNM201 (130, 120), GNM202 (118, 120), GNM301 (143, 140), GNM302 (100, 90). BSN101 has 200 practical hours but no practical units. Left as printed.
- Sky kit: tick boxes no longer shrink beside long text.
- Code: `lib/lesson-plans.ts`, `lesson-plan-rules.ts` (tested), `syllabus-units.ts`, `class-topics.ts`, `class-topic-rules.ts` (tested), `components/academics/lesson-plan-forms.tsx`.
- Checks: tsc, eslint, npm test 1015/1015, build; `verify-c6`, `verify-c7`, `verify-c7a` (these two without `--conditions=react-server`), `verify-c8`, `verify-c9`, `verify-attendance-sheets` on a private copy. On the copy: plan made, copied, split over two years, edited; attendance with a planned topic, two topics, another topic; removing a taught topic and saving an outdated page (both refused); taught already; details; units added and confirmed; admin, Principal, teacher, student (no access); phone; PDF; pages before and after the migrations. Not checked: Office Staff, a coordinator, a batch with sections, a printed page.

## 2026-12-24 — Hours: Batch Hours improved

- Six points approved by the user. No migration.
- **Two tabs**: Students (`/hours/batch`) and **Subjects** (`/hours/batch/subjects`): needed, held so far and not held yet per subject and part, how much of the year has passed, classes not marked. Print and Excel (`export?view=subjects`). A subject opens its students.
- **Year of study** (1st Year … Whole course) instead of college years, so old hours of a year before the ERP can be seen. A student who repeats an earlier year is left out of the later one, with "1 still in an earlier year" on top. The college year is in the heading only when it holds for most of the batch.
- **Done** counts only up to what is needed, so done and still to do always make needed; the rest is shown as "+9 extra". Everywhere in Hours and on the student's dashboard; the docbook still shows all hours obtained.
- **Held so far** of the batch is what the student in the middle was given (`batchSubjects`), so one who came late doesn't change it. The Overview uses the same.
- Old hours are named in the note under the sheet and have their own Excel column. Find a student.
- Checks: tsc, eslint, npm test, build, `verify-c8`, `verify-c9` on a private copy; on it a repeater, old hours for a whole batch, hours beyond the need, hospital duty with missed days, a batch without students; admin, coordinator, teacher, student (no access), phone, PDF, Excel content. Not checked: a passed-out batch, the file in Excel itself.

## 2026-12-24 — Study Materials: moved to Academics and rebuilt; Assignments removed

- Contents approved by the user. **Migration `67_study_materials.sql`** (unit, link, file name and size on `study_material`; takes away the permissions only assignments used). Run it once. **Not on live yet**: until then the pages open and say so, and nothing can be added. 65 and 66 are on live.
- **Pages**: `/academics/materials` (a row per subject: units with material, materials, last added; tab "Nothing yet", search, batch, year), one subject by unit with "Whole subject" on top, `…/add` for several files and links at once with titles taken from the file names. Edit: title, unit, note, another file, switch off and on. "Copy from another batch" copies what this batch doesn't have yet.
- **Students**: `/academics/my-materials`, by subject and unit, search, earlier years, "New" for 7 days; one message in the bell, not repeated while it is unread.
- **Files**: PDF, JPG, PNG, Word, PowerPoint, up to 20 MB, 30 at once (Claude's choices). They go one by one through `/api/materials/upload`, because server actions stop at 6 MB, and are checked by their content. A web server in front of the ERP must allow 20 MB too. Word and PowerPoint are downloaded, the rest opens in a new tab.
- **Who**: the subject's teachers, admin and Principal add and change; Office Staff look; a student opens only files of their own batch and years that are switched on.
- Lesson Plans: each unit has "Study materials (n)".
- **Removed**: the Assignments section with grading, My Study & Tasks, its dashboard link, email templates and list of assignment types. Tables `assignment` and `assignment_submission` stay, empty. The codes `assignments.lesson.*` and `assignments.material.*` keep their names and are used by Lesson Plans and Study Materials. `/assignments/…` no longer opens.
- Code: `lib/materials.ts`, `material-rules.ts` (tested), `academics/material-actions.ts`, `components/academics/material-forms.tsx`, `material-list.tsx`.
- Checks: tsc, eslint, npm test 1024/1024, build; `verify-c6`, `verify-c7`, `verify-c7a`, `verify-c8`, `verify-c9`, `verify-attendance-sheets` on a private copy. On the copy: seven files and a link, refusals (too large, .exe, a false PDF, no title, a wrong address), a 12 MB file, edit, replace, switch off and on, copy to another batch, order, messages; admin, two teachers, Principal, Office Staff, two students of different batches, not logged in; phone; pages before and after the migration. Not checked: dropping files with the mouse, a real phone, a slow connection.

## 2026-12-24 — Hours: one student's hours improved

- Six points approved by the user. No migration. Same page for staff (`/hours/students/[id]`) and the student (My Hours).
- **Missed hours open a list**: each class with date and time, each day of hospital duty with ward and hospital, the status and the hours. Per part, per year and for "All". `listMissedHours` uses the same rule as the totals (`classMark`, `loadDutyParts` in `lib/hours.ts`), so a list always adds up to its number.
- **Bars**: done in blue, missed in red, and the "Today" line for the running year. The line has the word "Today" on the first bar on all Hours pages.
- **Classes not marked** of this student are named on top and under each subject; staff who may see attendance get a link to them.
- **Old hours** stand under the part with the reason typed in, instead of a column of their own.
- "Hours" button on the student's record, beside Attendance, for whoever may see that batch.
- Checks: tsc, eslint, npm test 1024/1024, build, `verify-c7a`, `verify-c8`, `verify-c9`, `verify-attendance-sheets` on a private copy; on it 251 lists of 40 students in all years add up to their numbers, hospital duty, old hours, a repeater; admin, Principal, coordinator, teacher, Office Staff, student (not another's page); phone, PDF. Not checked: Vice-Principal, a passed-out batch.

## 2026-12-24 — Hours: Old Hours improved, with Excel

- Eight points approved by the user. No migration.
- **First the subjects** of a year (`/hours/old?batchId=&year=`): per part how many students have old hours, or "Not entered yet", and the latest reason, person and day. A click opens the boxes (`&ccId=`).
- **Typing**: Enter and the arrows go down and up a column (Enter never saves from a student's box); "Fill" goes only into empty boxes, "Replace them too" does the rest; find a student without losing what was typed; who typed what, when and from where on top.
- **Not counted twice**: "Attendance in the ERP starts on …" per subject, from `listCountedSince` (classes and hospital duty, per part); the Excel sheet has the same days above its columns.
- **Excel**: `/hours/old/sheet` gives the sheet with students, subjects and hours typed already; `/hours/old/upload` reads it, shows it and only then saves. Students go by admission no. and the name must match; any mistake is named with its row and nothing is saved until all are right. An empty box changes nothing, a 0 takes hours away.
- **For every page**: `useLeaveWarning` now also asks before a `LeaveFilter` dropdown opens something else.
- Code: `lib/old-hours-rules.ts` (tested), `openOldHours`, `components/hours/old-*.tsx`.
- Checks: eslint, npm test, build, `verify-c8`, `verify-c9` on a private copy (tsc clean except Exams files being changed in another chat). On the copy: typing, fill, leaving with unsaved hours, wrong files, a file with five mistakes, 343 boxes saved from Excel; admin, Principal, coordinator (own batch only), teacher, Office Staff and student (no access); phone. Not checked: a file saved by the Excel app itself, Vice-Principal.

## 2026-12-24 — Exams step 1: create an exam and publish its schedule

- One flow for every exam type (user's decision). **Migration `68_exam_schedule.sql`**: `exam_option.hall_ticket`, `exam_option.marks_by`, `exam_schedule.exam_type_id`. Until it runs, exams can't be made and the pages say so.
- **New exam** (`/exams/new`, `/exams/[id]/edit`): batch, one or more types, name, choices, and all papers on one page. "Fill for all" spreads the dates and leaves out Sundays, holidays and other exams. Types that are no part of the Curriculum (Unit Test, Model Exam) work too. Everything is saved together or not at all; two people editing the same exam are told.
- **Draft and Publish schedule**: a draft is seen only by those who manage exams or publish results. Publishing refuses missing dates, times and marks. Messages: students, subject teachers with their own papers, invigilators; again after a change, a cancellation or a new duty.
- **Exam page**: facts, schedule with warnings, Start exam, Cancel, Bring back, Withdraw results. Papers with marks can't be taken out or get other marks.
- Supplementary exams start as a draft with only the papers somebody failed or missed; a cancelled one can't come back when another was made.
- Kit: headings of number columns are right-aligned like their numbers; on a phone numbers with a label stand on the left.
- Code: `lib/exam-schedule-rules.ts` (tested), `lib/exam-schedule.ts`, `components/exams/exam-editor.tsx`, `exams/schedule-actions.ts`.
- Checks: tsc, eslint, npm test 1042/1042, build; `verify-c6`, `c7`, `c7a`, `c8`, `c9` on a private copy. On the copy: draft, publish, change, cancel and bring back, final exam with and without hall ticket, marks by teacher and office, results, supplementary up to its result, two people editing; admin, Principal, teachers, students; phone; all pages before migration 68. Not checked: an exam with hospital duty on its dates in the browser, a big batch (the copy has 2 students; `verify-attendance-sheets` had nothing to check).
- Still in the old look: hall tickets, invigilation, marks entry, results, the student's page (steps 2 and 3).

## 2026-12-24 — Exams step 2: marks entry and results

- Approved by the user. No migration of its own (68 is still needed for any exam).
- **My Papers** (`/exams/marks`): the teacher's papers in three tabs: To enter, Coming papers, Submitted. "Papers waiting for your marks" is a to-do in the bell.
- **Marks sheet** (`/exams/[id]/papers/[scheduleId]`): search, groups (No marks, Below pass, Absent), Enter and arrows, a column pasted from Excel, AB for absent, filling from clinical records for practical internal marks. Not before the day of the paper. Save keeps, Submit marks closes; it refuses while a student has no mark. If somebody else changed the same mark meanwhile, nothing is saved and what was typed stays.
- **Exam office**: marks per paper on the exam page, "Remind teachers", "Send back" with a reason; a message when all marks are in.
- **Results** (`/exams/[id]/results`): grows before publishing (total so far, what is missing), then total, percentage, grade and result; average and not passed per subject; a click opens one student, with holding back and releasing. Before publishing only those who prepare results see it. Publishing, taking back, holding and releasing tell the student in the bell. Marksheets, supplementary exam and its registrations are here too; a supplementary paper nobody registered for holds nothing up.
- **No Start exam button**: an exam starts by itself on the day of its first paper (`examStarted`). The status "ongoing" now only means results taken back.
- Code: `lib/exam-marks-rules.ts` (tested), `lib/exam-tell.ts` (all exam messages), `components/exams/mark-sheet.tsx`, `results-table.tsx`, `return-marks.tsx`, `remind-marks.tsx`, `exam-tabs.ts`.
- Checks: tsc, eslint, npm test, build without its type step (another chat was editing Fees; tsc passed on its own); `verify-c6`, `c7`, `c7a`, `c8`, `c9` on a private copy. On the copy with 40 students: all of the above, final exam with a held-back hall ticket, supplementary to its result; admin, Principal, teachers with and without subjects, student; phone; before migration 68. Not checked: Office Staff, a real paste out of the Excel app (a pasted column was simulated).
- Still in the old look: hall tickets, invigilation, re-evaluation, clinical marks settings, the student's page (step 3).

## 2026-12-24 — Fees: Overview rebuilt, Pay Now closed, dues of earlier years

- `/fees` in the sky look: figures (collected today, this month, overdue, students with no bill), "Needs attention" (years without fee amounts, days not closed, refunds, scholarship applications, hall tickets held; hidden when empty), tiles to the other pages, and a table by batch whose numbers open the students. A student without staff rights goes to `/fees/my`. The Receipts tile comes with its page.
- Rules in `src/lib/fees-overview-rules.ts` (tested), queries in `src/lib/fees-overview.ts`. `collectedBetween` is money received less money paid back; the dashboard's "Collected today" uses it too.
- `getDuesOf(ids)` in `billing.ts` works out the dues of many enrollments in four queries; `getDues` is the same for one. `currentOrBilled()` = current students plus every earlier year that was billed: used by the reports, the reminder lists and the student list. Automatic reminders also cover earlier years, but only while the student is still studying.
- "No bill yet" instead of "₹0.00 Cleared" at the counter, in the student list and on the student's dashboard. `/fees/students` has filters by batch and by still to pay, overdue and no bill (the page itself is rebuilt later).
- Online payment is closed (`isOnlinePaymentOn`): no Pay Now, no order, no receipt from an old link or the webhook; Online Settlements is out of the menu and sends to `/fees`. `FEES_TEST_PAYMENTS=1` opens the stub for the check scripts only, never in production.
- Checked on a private copy: figures against SQL, all links, search and filters, admin, Principal, Accountant, Office Staff, teacher, student, phone; `verify-c11`, `verify-c12`, `verify-late-fees`, `verify-refunds`, `verify-day-close`, `verify-scholarship-disbursements`; 1056 tests.
- No migration.

## 2026-12-25 — Exams step 3: student page, hall tickets, invigilation, re-evaluation, prints and Excel

- Approved by the user. No migration of its own (68 is still needed for any exam).
- **Prints and Excel** (`/exams/[id]/print?doc=…`, `/exams/[id]/export?doc=…`): timetable, attendance sheets with signature per paper ("No hall ticket" where there is none), marks list, results (more than 14 papers go on a second sheet), duty list, all hall tickets, all marksheets (not those on hold). Excel: timetable, marks, results. `lib/exam-documents.ts` decides who may open what: a student only the timetable of their own exam; a marks list only who may enter it; drafts only who prepares them.
- **Hall tickets**: groups, search, the reason, several held back ones given together with one reason. The student gets a bell message when a ticket is given or held back.
- **Invigilation**: a row per paper; choosing people has its own page with search, duty, what speaks against somebody, and "Add other papers" for the same people. Who can't do a paper is left out and named. **My Invigilation** has Coming and Past.
- **Re-evaluation**: tabs, the teacher's check, then Decide or Reject. Teacher and student are told in the bell. Fixed: a subject teacher saw the request but was refused when the exam office had entered the marks.
- **My Exams** (student): Coming (next paper, timetable, hall ticket, registering for several supplementary papers at once with the total fee), Results, Year result; a result has its own page `/exams/my/[examId]` with marks per subject, marksheet and "Ask to check".
- **Clinical marks** settings in the sky look.
- **Grade only for a passed result** (user, 25/12/2026): `computeExamResult` and the subjects in `buildYearResult`.
- Code: `lib/exam-paper-rules.ts` (tested), `lib/exam-documents.ts`, `components/exams/documents.tsx`, `print-view.tsx`, `print-menu.tsx`, `tickets-table.tsx`, `duty-picker.tsx`, `register-papers.tsx`. `exam-ui.tsx` is only left for Fees > Exam holds.
- Checks: tsc, eslint, npm test 1064/1064, build without its type step; `verify-c6`, `c7`, `c7a`, `c8`, `c9` on a private copy. On the copy with 40 students and 47 staff: every print as PDF, the three Excel files, held back and given tickets, invigilators with one on leave, supplementary registration, a re-evaluation that turned a fail into a pass, messages; admin, Principal, teachers, student; phone; before migration 68. Not checked: Office Staff, a real printer.

## 2026-12-25 — Fees: Collect Fees rebuilt, receipts corrected

- `/fees/counter` ("Collect Fees", was "Cash Counter") in the sky look: search first, nobody is chosen by itself; the student with all billed years; instalments; payment form; a check window before saving; then the receipt opens to print. Without a student: today's receipts with totals (own ones for a cashier, everybody's for `fees.dayclose.review`).
- The form is new for every student and after every payment (React `key`). The way of paying is not chosen beforehand. Leaving with something typed asks first. Pressing Save again after a lost connection finds the first payment (one key per content).
- Rules in `src/lib/counter-rules.ts` (tested): a number for everything except cash; cheque and draft with bank and date, not later than the payment and at most 3 months old; the payment not after today and not before the bill date or the first day of its academic year, whichever is earlier. A number used before is shown with its payment, and "Save anyway" is possible.
- `previewFeePayment` runs the real save and rolls it back, so the check window shows exactly what will happen. Queries in `src/lib/counter.ts`, actions in `src/app/(app)/fees/counter/actions.ts`.
- **Migration 69** `payment_detail`: instalments paid, balance after the payment, bank and date of a cheque. Before it is run, cash, UPI, bank transfer and card work; cheques and drafts are refused with a message.
- Receipt and PDF: what the money was for instead of the whole year's fee, "Left to pay after this" that never changes later, college time instead of UTC. Payments from before keep the time they were saved with (UTC).
- Checked on a private copy, before and after 69: all refusals, cash, UPI over two instalments, a used number, cheque, earlier year, removed late fine, lost connection (one payment), closed day, old receipt, PDF, phone; admin, Principal (looks, takes no money), Accountant, teacher and student (403); `verify-c11`, `c12`, `late-fees`, `refunds`, `day-close`, `scholarship-disbursements`; 1079 tests, tsc, eslint. Not checked: a real printer, a Demand Draft and Card payment in the browser.

## 2026-12-25 — Fees: no online payment, Exam Cell takes fees and approves refunds

- Decided by the user: no online payment company will be connected. Fees paid by UPI or bank transfer are entered by hand on Collect Fees. Pay Now and Online Settlements stay closed.
- The Exam Cell role gets `fees.payment.collect` and `fees.refund.approve` (`permissions.ts`; **migration 70** for the live role, only adds). The Accountant and the Principal keep `fees.refund.approve` until the Refunds page is rebuilt.
- Checked on a private copy with a user in the Exam Cell role: Fees, Collect Fees, a bank transfer of an earlier day saved with its number, Refunds, Day Close (own day), student list; Fee Setup stays closed (403). 1079 tests, tsc.

## 2026-12-25 — Exams: board result

- Approved by the user. **Migration 71** (`71_exam_board_result.sql`, only adds): `exam_board` (result date), `exam_roll` (exam roll no. per student), `exam_paper_internal` (the paper's marks include that internal part). Before it runs everything else works; "Paper and internal" and saving a roll no. or date are refused with a message.
- **Marks tab** (`/exams/[id]/marks`), only when the exam office enters the marks: all students and papers on one sheet, exam roll no., result date, search, Marks missing, Below pass, Enter and arrows, a whole table pasted from Excel. Save keeps, Submit marks closes all papers. A doubled roll no., marks above the maximum and a future date are refused; a total that doesn't fit the internal marks is only a warning.
- **One total per paper**: in New exam, "Marks are for: Paper and internal" makes 25 + 75 one paper of 100, pass mark added up. The year result counts that total once; the internal line shows only what is known. The timetable still shows the written marks (75). A supplementary exam takes the choice over.
- Exam roll no. and result date are on results, marksheets, hall tickets, the Excel file and the student's pages.
- GNM 2nd year Mental Health practical is a council practical now (live curriculum and `seed-inc-curriculum.ts`). GNM annual leave is 30 days in the three live leave rules (audit log 1551 to 1553).
- Code: `lib/exam-board.ts`, `lib/exam-rolls.ts`, `components/exams/board-sheet.tsx`, `exams/board-actions.ts`; rules in `exam-rules.ts`, `exam-schedule-rules.ts`, `exam-marks-rules.ts` (tested).
- Checks: tsc, eslint, npm test 1102/1102, build; `verify-c6`, `c7`, `c7a`, `c8`, `c9` on a private copy. On the copy with 40 students: form, paste, all refusals, two people at once, submit, publish, supplementary, year result, marksheets, prints; admin, Principal, teacher, student; phone; before migration 71. After the build only the pass or fail of the internal line in the docbook was changed (tested by unit tests, not looked at in the browser). Not checked: a hall ticket printed with a roll no., the Excel file opened, a real paste out of the Excel app.

## 2026-12-25 — Fees: Student Fees rebuilt, discounts approved by the Principal

- Approved by the user ("yes build it like this, principal approves discounts"). **Migration 72** (`72_discounts_and_charges.sql`, only adds): `discount_request`, `fee_charge`, and the right `fees.discount.approve` for the Principal and super admins. Before it runs the pages work; discounts and extra charges are refused with a message.
- `/fees/students`: search, batch, "still to pay / overdue / no bill", 50 on a page, the row opens the student. `/fees/students/give`: the fees for a whole batch, last dates can be changed, anyone can be unticked, all or none are saved. `/fees/students/[id]`: every year, figures, instalments, the bill, payments, money that belongs to the student, reminders sent. `/fees/discounts`: waiting and decided. `/fees/my` uses the same cards, with earlier years.
- Discounts and scholarships from the office: the Accountant asks, the Principal or an admin approves or refuses with a reason (bell message to whoever asked). Whoever may approve gives one at once, and only they can remove one. A discount is at most what is left to pay, a scholarship at most the whole bill. The Vice-Principal can't approve.
- Bill arithmetic in `src/lib/bill-schedule.ts` (tested): an extra charge is an instalment with its own last date; a late fine stays on its own instalment; dates changed by hand stay when a discount is given; new instalments are filled with what was paid from the oldest on; discounts keep whole rupees. Payments go to the oldest last date first.
- Faults put right: a student got the fee of another year or category without a warning (now refused, and an old wrong one is shown and corrected by saving the instalments again); a discount larger than the bill; a charge moved to the wrong date; charges could not be removed.
- A charge can be removed with a reason while nothing is paid on it (after a refund it can).
- Removed: `student-fee-account-client.tsx`, `refund-options-panel.tsx`, `refund-actions.ts`, the replaced actions in `billing-actions.ts`.
- Checks: 1105 tests, tsc, eslint; `verify-c11`, `c12`, `late-fees`, `refunds`, `day-close`, `scholarship-disbursements`, `library-ops` on a private copy (`c11` now needs `NODE_ENV=development FEES_TEST_PAYMENTS=1`). On the copy: 38 and 40 students at once, all refusals, yearly/monthly/quarterly for somebody who paid part, two approvals at the same moment, refund then removal, deposit, credit; admin, Principal, Accountant, teacher and student (403); phone; before and after 72.
- For later pages: reminder emails call a charge "Installment #5" (Dues); the Refunds page still lets whoever asked approve.

## 2026-12-25 — Docbook step 1: the details, and pass marks by category

- Approved by the user. **Migration 73** (`73_docbook_details.sql`, only adds): `student_record`, `student_record_year`, `curriculum_weeks`, `curriculum_year_weeks`, `exam_pass_mark`. Before it runs everything opens; saving the Docbook tab or weeks says that 73 is missing, and a registration no. alone can be saved.
- **Pass marks by category**: `pass_percent` on the Social Category master (OBC 40, SC 36, ST 36 on live). A student passes a paper with the lower of the paper's pass mark and that percentage of its full marks, rounded up (`passMarksFor` in `exam-rules.ts`, `lib/exam-pass.ts`). Used in mark sheets, results, marksheets, year result, supplementary lists, prints and Excel. Publishing keeps each student's percentage in `exam_pass_mark`; without a row (published before 73) today's rule counts.
- **Docbooks** (`/students/docbooks`, menu Students): a batch on one sheet with registration no., registration date, completion date; same date for all, paste from Excel, "Something empty". **Docbook tab** on a student's record: also remarks on leave, ranks (3rd year GNM Part-I and Part-II), monetary help, activities, awards. View needs `student.docbook.view`, change needs `student.profile.edit`.
- **Weeks** button per year in the Curriculum Builder. **Study leave** is a calendar kind; the docbook takes its dates from there.
- Live data set once (audit log 1594 to 1603): the three percentages, the kind Study leave, Co-curricular Activities GNM107 (10 h), GNM205 (20 h), GNM306 (12 h); also in `seed-inc-curriculum.ts`.
- Code: `lib/student-record.ts`, `lib/student-record-rules.ts` (tested), `lib/curriculum-weeks.ts`, `components/docbook/`, `students/docbook-actions.ts`.
- Checks: 1112 tests, tsc, eslint, build; `verify-c6`, `c7`, `c7a`, `c8`, `c9` on a private copy. On the copy: results of 40 students in all categories, a published result after the category or rule changed, paste, refusals (date before the admission, number in use, percentage over 100), two people at once, admin, Principal, teacher (looks only), student (no access), phone width, and the app without 73. Not tested: publishing without 73, real paper prints.
- Next: step 2, the printed form (order in `WALKTHROUGH.md`).

## 2026-12-25 — Docbook step 2: the printed GNM record

- Approved by the user. `/students/[id]/docbook` prints a GNM student on one A4 page in the layout of the college's "Cumulative record of GNM students"; B.Sc keeps the old docbook and its Summary PDF. For GNM the old PDF address leads to the page (print or save as PDF).
- `/students/docbooks/print?batch=` prints a whole GNM batch, one page each; button "Print all" on Docbooks. Students who left the course are not included and the page says so.
- Code: `lib/docbook-form-rules.ts` (tested), `lib/docbook-form.ts`, `components/docbook/form.tsx`, `form.module.css`; `wholeCourseHours` in `hours-sheet.ts`; `getYearResultsForStudent(id, { wholeCourse })` also gives years still to come and every mark; `paperTotal` in `buildYearResult`. The GNM last year has no box for theory weeks any more, the form has no place for them.
- Checks: 1137 tests, tsc, eslint, build; `verify-c6`, `c7`, `c7a`, `c8`, `c9` on a private copy. On the copy with 60 GNM students over three years, printed to PDF: 59 docbooks are 59 pages (data in 1 second); a repeated paper, sick and other leave, hours from classes and from before the ERP, missing marks, very long texts, a new student, admin, Principal, teacher, the student's own, a student opening another's (refused), phone width, and without 73. Not tested: a real printer.

## 2026-12-25 — Fees: Dues, one page with three tabs

- Approved by the user. `/fees/dues` replaces Fee Reminders, Send Reminders, Reminder Rules and Hall Tickets Held (old addresses lead there; one menu link).
- **Who has to pay**: each student once over all years, days late, last reminder, promised date; filters (overdue, promise passed, no phone or email; course, year, batch), Excel, tick and send. The text is shown before sending; who got a reminder in the last 3 days is left out unless "Remind again"; never twice within 2 minutes.
- **One student**: what is to pay, phone numbers to call, notes with a promised date (a later payment settles the promise), reminders sent.
- **Reminders**: automatic ones in plain words, one per day, on/off/change/add; everything sent. They go once a day from 9:00 while the ERP runs (`lib/daily-jobs.ts` from `instrumentation.ts`; table `reminder_run`). Missed days are caught up (up to 14), one email per student. No run for another date any more. The first day only that day's reminders go. Students who left get none by themselves.
- Messages name each thing to pay (`{{dues_list}}`), no "pay online", no link. SMS is offered only when a provider is connected. The student also gets it in the bell. The bell's staff to-do opens Dues.
- Migration 74: `reminder_run`, `fee_followup`, new wording for the three texts where the college had not changed them. Not needed for the pages to open; nothing is sent before it.
- Code: `lib/dues.ts`, `lib/dues-rules.ts`, `lib/reminder-rules.ts` (both tested), `lib/reminders.ts`, `lib/dues-tabs.ts`, `components/fees/{dues-list,send-reminder,reminder-rule}.tsx`. The internal route and `npm run fees:remind` do the same run, always for today.
- Checks: 1137 tests, tsc, eslint, build; `verify-c11`, `c12` (rewritten), `late-fees`, `refunds`, `day-close` on a private copy. On the copy with 61 students: the morning run by itself, two runs and two senders at once, four days off, emails left over after a stop, refusals, hall ticket released, roles, phone.
- A test copy must keep `SMTP_DRIVER=mock`: a server started on a copy now sends the morning's reminders by itself.

## 2026-12-25 — GNM internship split into the form's five clinical areas

- Asked for by the user ("make according to the form"). On live, once, in the audit log (1604 to 1615): courses "Internship: <area>" GNM307 to GNM311 with one unit each and their hours in the 3rd-year Curriculum (1,032 h); GNM305 and its Curriculum entry switched off, hours kept. Nothing used GNM305. `seed-inc-curriculum.ts` has the same five.
- Training keeps one internship per student: `groupInternships` (`lib/internship-rules.ts`, tested) joins the internship subjects of one programme and year, and `lib/internships.ts` counts the duty hours of all of them. B.Sc (one subject) is unchanged.
- The docbook prints the areas without "Internship:" (`areaName` in `docbook-form-rules.ts`). Migration 73 now also fills in the form's weeks for GNM where none are entered; it can be run twice.
- Checks: 1139 tests, tsc, eslint, build; `verify-c6`, `c7`, `c7a`, `c8`, `c9` on a private copy; the split and then 73 on a copy in the state of live; docbook with duty in two areas and hours from before the ERP (one page; 59 for a batch), Add interns, Curriculum, the hours sheet. Not tested: a real printer.

## 2026-12-25 — Fees: Receipts, find, print and cancel

- Approved by the user. `/fees/receipts` is new (menu Fees, after Dues): search by name, receipt, cheque or UPI number, dates, way of paying, who took it, status, totals, Excel. `/fees/receipts/[id]` in the new look with the letterhead; PDF like the print.
- **Printing**: the first print is the original, later ones say "Duplicate 1, 2 …"; a PDF always says Copy. A payment of an earlier day shows its date and "Entered on". The 80 mm roll printed on a whole A4 page before; the page is now as long as the receipt.
- **Cancel receipt / Cheque returned**: nothing is deleted. The number stays, the paper says CANCELLED or CHEQUE RETURNED, a minus payment opens the instalments again (latest last date first). Not a refund in Day Close, Reports or the Overview. A closed day does not change. A bank charge of a cheque becomes a charge on the bill.
- **Who**: the person who took it, the same day until their day is closed; otherwise somebody else who approves refunds. A returned cheque needs the right to approve refunds, and the person who took it may mark it too. Refused: online money, already cancelled, a refund asked or paid. The Principal and the student get a bell message, the student also an email.
- Migration 75: table `receipt_cancel`, and the time of payments saved 5½ hours early is corrected (two on live). Not needed for the pages to open; cancelling says that 75 is missing.
- Code: `lib/receipt-rules.ts` (tested), `lib/receipts.ts`, `lib/void-payments.ts` (every sum of money taken or given back must use it), `lib/receipt-pdf.ts`, `components/fees/receipt-view.tsx`. Removed: `receipt-print-view.tsx`.
- Checks: 1151 tests, tsc, eslint, build; `verify-c11`, `c12`, `refunds`, `day-close`, `late-fees`, `scholarship-disbursements` on a private copy. On the copy: two people at once, closed days, back-dated payments, all refusals, paying again, admin, Principal, Accountant, teacher, student, phone, prints to PDF, before and after 75. Not tested: a real printer.
- For later pages: a hall ticket already issued is not taken back when a receipt is cancelled; "Refunds Reversed" in Reports still includes returned cheques and receipts cancelled after the day was closed.

## 2026-12-25 — Fees: Refunds, asked, approved, paid

- Approved by the user, with both suggestions. `/fees/refunds` is one line per request (search, status, dates, totals, Excel); `/fees/refunds/[id]` shows the reason, the receipt, the bill after the refund and the buttons. A refund is asked on the student's page in Student Fees.
- **Steps**: asked, approved, paid. Nobody approves their own request, not even an admin. Refusing needs a reason and is also possible after approval (the bill goes back as it was). Only the person who asked can take it back. Paying needs a number except for cash, goes in the cash book of the person who hands the money over, and is refused once that person closed the day.
- **Who** (migration 76): Exam Cell, Principal and Super Admin approve; Accountant, Vice-Principal and Exam Cell ask and pay. So the Accountant and Vice-Principal can no longer cancel receipts taken by others or mark their cheques as returned.
- **Student left**: a tick on the request, only for a student whose status is dropped, passed out or alumni. Approving closes the rest of the bill with a line "Not to be paid, the student left".
- The caution deposit is asked and approved the same way. A move to another year, or a deposit that only pays the bill, is finished at approval because no money is handed over.
- Paper with letterhead (one A5 page) for the student's signature. Bell messages to the approvers, the person who asked and the student (also an email); to-dos "Refunds to approve" and "Refunds to pay".
- Migration 76: tables `refund_request`, `refund_request_part`, older refunds copied into them, the rights above. Safe to run twice. Before it the pages open, but asking and approving say that 76 is missing.
- Code: `lib/refunds.ts`, `lib/refund-rules.ts` (tested), `components/fees/{refund-steps,refund-paper}.tsx`. Removed: `refunds-client.tsx` and the refund functions in `lib/billing.ts`. `verify-c11` and `verify-refunds` follow the three steps.
- Checks: 1159 tests, tsc, eslint, build; `verify-c11`, `c12`, `refunds`, `day-close`, `late-fees`, `scholarship-disbursements` on a private copy with 76. On the copy: two people paying at once, paying and refusing at once, one refund over three payments, closed day, own request, roles without access, phone, print to PDF, before and after 76. Not tested: a real printer.
- For later pages: "Refunds Reversed" in Reports still mixes in returned cheques and receipts cancelled after closing.

## 2026-12-25 — Fees: Scholarships taken out for now

- Asked for by the user ("remove the entire scholarship part for now"). Live had no scholarship, award, application, payment from a provider, or discount using one.
- **Removed**: the pages `/fees/scholarships/…` and `/fees/my/scholarships/…`, their actions, lib files, tests and `verify-scholarship-disbursements`; the choice in the discount window; the part in Reports, the bell, the dashboard, the menu, Settings, Templates, file access and the docbook ("Monetary help" is still typed by hand). A bill's discount is now only the college's own discounts.
- **Discounts stay** and have their own tile and menu link (`/fees/discounts`).
- Migration 77: takes the four `fees.scholarship.*` rights off the roles, switches the email off, renames the grievance category "Fees & scholarships" to "Fees". Safe to run twice; nothing depends on it. The four scholarship tables and `discount_request.scholarship_id` stay, empty.
- **To bring it back**: `docs/removed/scholarships-2026-12-25.tar.gz` has every file as it was before this change. Put back the removed files; merge the shared ones by hand, they will have changed.
- Checks: all unit tests, tsc, eslint, build; `verify-c10`, `c11`, `c12`, `refunds`, `day-close`, `late-fees` on a private copy with 76 and 77. On the copy: a discount asked, refused as too much, approved, removed; admin, Accountant, Principal, student; the old links say not found.

## 2026-12-25 — Fees: the Discounts page taken out

- The user: "not required, remove it". `/fees/discounts` is gone (menu, tile, page). The discount itself stays: asked, approved, refused and removed on the student's bill in Student Fees, with the Principal's approval as before.
- The Overview lists each waiting discount with the student and amount; the bell and "Discounts waiting (n)" on Student Fees open the oldest waiting one. There is no list of decided discounts any more; the bill shows who gave a discount, the audit log has everything.
- Copy of the page: `docs/removed/discounts-page-2026-12-25.tar.gz`. No database change.
- Checks: 1137 tests, tsc, eslint, build; on a private copy as Accountant and Principal.

## 2026-12-25 — Fees: no discounts any more

- The user: "nobody can reduce". Asking, giving, approving and removing a discount are gone from the student's bill, the Overview, Student Fees, the bell and the rights. Live had no discount and no request.
- **What can still lower what a student owes**, each on purpose: the late fine can be removed on Collect Fees by whoever has `fees.fine.waive` (with a reason); an approved refund with "Student left" closes the rest of the bill; a wrong extra charge can be removed while unpaid; the fee of an add-on training is taken off when the student drops out before it starts (shown on the bill as "Taken off").
- `addStudentConcessionTx` and the table `concession` stay for that training fee. `readRupees` moved to `lib/fees-overview-rules.ts`.
- Migration 78: takes `fees.discount.approve` off the roles and closes waiting requests. Safe to run twice; nothing depends on it. Tables `discount_request` and `concession` stay.
- Copy of the code: `docs/removed/discounts-2026-12-25.tar.gz`.
- Checks: 1136 tests, tsc, eslint, build; `verify-c10`, `c11`, `c12`, `refunds`, `day-close`, `late-fees` on a private copy with 78; admin, Accountant and student clicked through.

## 2026-12-26 — Fees: Day Close, cash in hand, seen in the bank

- Approved by the user, with both suggestions. `/fees/day-close`: figures on top, cash in hand of each person, every day of every person (status, person, dates, Excel). `/fees/day-close/<user>/<day>`: the cash sum, all money, cheques, receipts, the count, earlier counts, a print with letterhead. `/fees/day-close/bank`: cash put in the bank with slip numbers. `/fees/day-close/check`: a tick on each UPI, bank, card or cheque payment seen in the bank.
- **A payment belongs to the day it was typed**, not to the date on its receipt (`bookDay` in `lib/day-close.ts`), so nothing can enter a day already counted. Collect Fees "Today" and the cancel rule of Receipts use the same day.
- **Running cash book**: from the last count on, plus cash taken, less given back, less put in the bank. A day closed late is counted with all the cash there is now; what came later is taken off.
- **Rules**: the oldest open day first; an empty day can't be closed; a difference needs a reason; own day only. New right `fees.dayclose.reopen` (Principal, Super Admin): open the last closed day again with a reason, never one's own; close or enter a deposit for somebody away. The first count, its difference and reason stay in `cash_day_count`.
- **The race is gone**: `isDayClosedTx` locks the person and reads the close past the snapshot; payments and refunds both use it.
- Deposits: never more than was in hand on that day or is there now, one slip number once per person; taken back with a reason until a count includes them.
- Bell: "Your cash to count" from the next morning on; the Principal hears of a difference; the person hears when somebody else closed or opened their day.
- Migration 79: `cash_day_count`, `cash_deposit`, `payment_bank_check`, the right above. Safe to run twice. Before it the pages open and fees can be taken; saving says that 79 is missing.
- Code: `lib/day-close.ts`, `lib/day-close-rules.ts` (tested), `lib/day-close-tabs.ts`, `components/fees/{cash-steps,cash-day-paper}.tsx`. Removed: `day-close-form.tsx`. `verify-day-close` rewritten.
- Checks: 1142 tests, tsc, eslint, build; `verify-c10`, `c11`, `c12`, `refunds`, `day-close`, `late-fees` on a private copy with 78 and 79. On the copy: payments against closing in 22 rounds (none slipped in), two deposits at once, all refusals, cancelled receipts before and after closing, admin, Principal, Accountant, Exam Cell, teacher, student, phone, print to PDF, Excel, before and after 79. Not tested: a real printer.
- Not covered: cash handed from one person to another (only to the bank); a receipt cancelled after its day was closed does not change the cash in hand.

## 2026-12-26 — Fees: Reports, money received and fees of the year

The user agreed ("yes build it like this, with the cash part"). Two tabs, both with Excel (audited) and an A4 print with letterhead and the signatures of the Accountant and the Principal. Seen with `fees.report.view` or `fees.billing.view`.

- **Money received** (`/fees/reports`), this month by default; one click for today, this month, last month, this academic year; own dates, course and year. Received, given back, returned or cancelled (left out when nothing), remains. Tables: by cash/UPI/cheque, by fee with the caution deposits apart, by course and year, day by day (by month above 62 days; a month opens its days, a day its receipts). Left out: money moved between two years, and receipts cancelled on the day they were made. "Remains" is the same sum as on the Overview.
- **Cash with the staff**, from Day Close: taken, given back, put in the bank, short or extra in the period, and what each person holds today. Not shown with a course or year chosen. Day Close goes by the day a payment was typed, the other tables by the day it was paid.
- **Fees of the year** (`/fees/reports/year`): one academic year, each batch with students, total, paid, left, overdue; a batch opens its students.
- Dates that are no dates, turned round or still to come no longer crash the page.
- Migration 80: `payment_head`, which fees a payment paid for, saved with the payment (`lib/payment-heads.ts`, called in `recordFeePayment`, `payTx` and `voidReceipt`). A charge with its own last date gets what was paid for it; the rest is shared over what is still unpaid. Money given back comes first off fees paid above their price (so a returned deposit comes off Caution Deposit), deposits last otherwise. A cancelled receipt undoes its own split exactly. Older payments are filled once from their bill as it is now. Before 80 everything works, the split is worked out from the bill of today and a line on the page says so.
- Code: `lib/fee-report-rules.ts` (the split), `lib/money-report-rules.ts`, `lib/fee-reports.ts`, `components/fees/report-paper.tsx`. Removed: `getAccountantReportsData`, `fee-reports-client.tsx`, `fee-reports-extra.tsx` (the late students list is in Dues).
- Checks: 1159 tests, tsc, eslint, build; `verify-c10`, `c11`, `c12`, `refunds`, `day-close`, `late-fees` on a fresh private copy with 80. On the copy, before and after 80: an old month after a new charge (unchanged), a deposit given back, a returned cheque, a cancelled receipt, money moved to another year, 14 random payments with refunds and charges (every split adds up, none below zero, all tables equal the Overview); admin, Principal and Accountant open it, Exam Cell, teacher and student get 403; phone, print, Excel.
- Not covered: a caution deposit that is used up to pay the rest of the bill stays counted under Caution Deposit. A real printer was not tried.

## 2026-12-26 — Fees: Fee Setup, one page with three tabs

The user agreed ("now u can continue with the fee setup page"). Replaces `/fees/structures`, `/fees/heads`, `/fees/plans`, `/fees/rules`. No database change needed.

- **Fees** (`/fees/setup`): one academic year, every course and year of study with the total of a day and a hostel student, "Not set" where there is none, and how many students have the bill (and how many are on older amounts). A year opens one form with all fee types (`/fees/setup/fee`), live totals and the instalments with dates. A fee must leave something to pay for day and hostel students. `/fees/setup/copy` sets all fees of the next year in one go, from the ones of the year before.
- **A change is a new fee**: the old `fee_structure` row is switched off, never edited. With bills given already the form asks: only new students, or everybody (shows old and new total, students, and how many paid more already). Who stays on the old fee keeps all its amounts, also when the hostel tick changes. "Everybody" rebuilds each bill, dates kept. A form opened before somebody else's change is refused.
- **Fee types** (`/fees/setup/types`): who pays it (fixed once on a bill), given back or not. In use (a fee, or named in Settings for exams, library, discipline, training) can't be switched off; a new name is carried into those settings.
- **Payment rules** (`/fees/setup/rules`): the ways to pay, the one new students get (setting `fees.default_plan`, before: always four instalments), the last dates with an example, one late fine rule.
- **Last dates** never pass the end of the academic year (`computeInstallmentDueDates`): the months between instalments get fewer, then an even spread. Counted from the start of the year, a student who comes later gets the same number of days. Dates on bills given before stay as they are.
- **Late fine**: only a rule somebody entered counts (`late_fee_rule.created_by` not null, `getLateFineRule`); the one from the setup script is never charged. Days before the rule was entered are not fined. Added once every morning before the reminders (`runMorningFines` in `lib/daily-jobs.ts`).
- The Principal gets a bell message for a fee set, changed, copied or taken away, who pays a type changed, and the late fine rule.
- A fee without amounts counts as not set everywhere (`isFeeSet` in `lib/fee-set.ts`: Overview, Give Fees, admission, academic years, setup checklist), and is never given.
- Removed: fees by category, fine rules per fee type, the calculator, the "run late fees now" button, `fees/actions.ts`, four old client files, `duplicateFeeStructureToYear`, `feeFor`.
- Code: `lib/fee-set.ts`, `lib/fee-setup-rules.ts`, `lib/fee-setup.ts`, `fees/setup/actions.ts`, `components/fees/setup/`.
- Checks: 1173 tests, tsc, eslint, build; `verify-c10`, `c11`, `c12`, `refunds`, `day-close`, `late-fees` on a fresh private copy (c10 and late-fees changed for the new functions). On the copy: every fault of the analysis, two people saving at once, 62 bills changed at once, every bill equal to its instalments, copying twice; admin and Accountant edit, Principal only looks, Exam Cell and teacher get 403; phone.
- Not covered: "All set" on Academic Years still means one year of study per course has a fee.

## 2026-12-26 — Feedback: Overview and Forms

The user agreed to the plan with its three choices (only Teachers, Subjects and College; results after closing; teachers see only stars). Needs migration 81; works before it, but then the counts of a closed form still follow later changes of teachers and students.

- **Overview** (`/feedback`): forms open now with how many answered, what closes soon, the latest results. **Forms** (`/feedback/forms`): the list with filters, "New form" in a window: ready questions, an older form's questions, or none; all students or one batch (the choice of a year of study is gone).
- **One form** (`/feedback/forms/[id]`): Questions (add, change, move, remove, preview; drafts only), `/answered` (students per batch, Remind once a day by bell, names only on a form that keeps names), `/results` (a row per teacher or subject, one opened below with `?of=`, print, Excel).
- Draft → published → closed (by hand or after the last day). A draft can be deleted (`status` "deleted", the row stays). A published form can be taken back while nobody has answered. After the last day the closing date can still be moved; a form closed by hand stays closed. Publishing is refused when nobody could answer, and says how many students have no login. Two forms of a year can't have the same name.
- **Nobody can be recognised**: a teacher or subject with fewer than 3 answers (setting) shows only its count, and is left out of every average and of the Excel file. Results don't exist before the form closes. Answers of a form without names get a random number and the opening day instead of a running number and the time, so the database can't match them with who answered. On a form with names, the name stands beside a written answer, for the Principal, Vice-Principal and admin.
- **Who was asked** (`feedback_asked`, migration 81): kept on publishing, every morning while open (`keepOpenForms` in `lib/daily-jobs.ts`) and on closing by hand. Students of a year stay asked after they are promoted or pass out.
- A teacher's page (`/feedback/about-me`) shows stars only, for forms about them and the subjects they teach. The students' pages have the new look; the answer form keeps what was filled when something is missing.
- Removed: hostel and ward forms, `components/feedback/feedback-ui.tsx`, `/feedback/[id]`. `ReportPaper` has an optional `signs`.
- Code: `lib/feedback-rules.ts`, `lib/feedback.ts`, `feedback/actions.ts`, `components/feedback/`.
- Checks: 1178 tests, tsc, eslint, build. On a private copy with 60 students, before and after 81: every fault of the analysis, publishing and answering at the same time, promotion and a changed teacher after closing, print and Excel; admin and Principal manage, teacher and Accountant get 403 on forms, student on a phone.
- Not covered: the HOD role still has the feedback view rights (nobody has that role).

## 2026-12-26 — Grievances: Overview, All Grievances, one case

- **Database:** `82_grievance_cases.sql` (adds only, safe to run twice): `grievance_case` (dates, who it is about, who typed a letter in and who it came from) and `grievance_file` (photos); rows for old grievances; right `grievance.case.enter` (Principal, Vice-Principal, Office Staff, super roles). Before 82 `grievancesReady()` is false and the pages show one line.
- **Rules:** `src/lib/grievance-rules.ts` (tests beside it). `caseAccess` decides none / read / handle / manage / own; `visibleTo` in `src/lib/grievances.ts` is the same rule in SQL, so **change both together**. A person a case is about gets nothing; about the Principal: only super roles and the handler they pick.
- **Hidden name:** shown as "Name hidden" everywhere, no email, no name in audit or outbox, photos are written again without the phone's data, days without times.
- **Flow:** open → in progress → resolved or rejected; the writer can accept or open again; resolved ones close after 7 days in the daily jobs. Case row is locked while saving, a double click saves once.
- **Setting:** `grievances.answer_days`, empty = no limit, nothing is late. Optional numbers are saved as "" (`optional` in `settings-registry.ts`).
- **Shared:** `shrinkPhoto` moved to `src/lib/shrink-photo.ts`, used by the attendance sheet scan as well. `grievance-ui.tsx` stays only for Discipline and Training.
- **Checked** on a private copy (as Principal, Vice-Principal, admin, teacher, office, student; computer and phone width; print, Excel): about 70 checks. 1192 unit tests, type check and lint pass. Not run on live.

## 2026-12-26 — New application: State and District as drop-downs
- User's request. On the Addresses step State now comes before District and both are drop-downs. District stays closed ("Choose the state first") until a state is chosen; changing the state empties the district. Values from an older draft that aren't in the list stay selectable.
- `src/lib/india-districts.ts`: 36 states and union territories, 792 districts, from igod.gov.in on 26/12/2026 (790 there, plus Mahe and Yanam), compared with Wikipedia. Usual English spelling kept (Cuttack, not Kataka). 13 renamed districts show the old name in brackets; the new name is saved. New districts are added there by hand.
- No migration: state and district are still saved as text.
- Checks: tsc, eslint, npm test 1196/1196, build; the real form component in a headless browser (choose, change state, second address, old draft, phone width). Not checked: saving an application, whose code didn't change.
- The same day, on the user's yes, also in Add address on an application and in Add / Edit address on a student's record: `components/students/state-district-fields.tsx` (`StateDistrictFields`). React resets a form after its action, so the fields put the saved values back themselves; otherwise the next save would empty them. A value that isn't in the list ("Ctc") stays until somebody picks another.
- Checked with real saves on a private copy: edit twice in a row, change the state, add on a student and on an application. eslint clean, npm test 1187/1187, and tsc had no errors in these files right after the change. After the Discipline rewrite was back in one piece: npm test 1204/1204, tsc and eslint without errors, and the full build passes (run in a clone, because another chat's test server was using this folder's `.next`).

## 2026-12-26 — Discipline: one case from the report to the decision

- **Database:** `83_discipline_cases.sql` (safe to run twice): `discipline_case`, `discipline_update`, `discipline_file`; old actions and open referrals become cases; right `discipline.case.report` (Principal, Vice-Principal, HOD, Faculty, Clinical Instructor, Office Staff, Exam Cell, Librarian). It takes the right to punish from the Vice-Principal and HOD roles and removes `discipline.action.issue.department`. Before 83 `disciplineReady()` is false and the pages show one line.
- **Flow:** reported → asked → answered → decided → closed (read by the student, or "Letter given"); or no punishment, cancelled, taken back by the reporter while new. A warning can be given at once; a fine, suspension, exam ban or expulsion only after the student explained or let the day go by (`needsExplanation`, `wasHeard`). The office can type in the answer of a student without a login.
- **Who sees what** (`caseView`): the desk everything; the reporter the own report and what came of it, not the student's answer; the student only the text written for them, never the report or who wrote it. Nobody handles a case about themselves.
- **`disciplinary_action` stays the punishment** (issued / acknowledged / withdrawn), because certificates read it. `discipline_case.action_id` points to it. Change both through `lib/discipline.ts` only.
- **What a punishment does** comes from the extras of the dropdown list (fine, suspension, exam_ban, removal), read by `lib/discipline-effects.ts`. Suspended: attendance starts the student as absent, the teacher can change it. Exam ban: `followExamBan` holds the hall tickets of exams in those days and frees them on cancelling; a begun exam keeps its ticket; no override while banned; an override given before is gone after a ban. Expelled: a to-do for whoever may edit students, nothing by itself.
- **Cancelling** (`takeFineOffTx` in `lib/billing.ts`): the fine and its late fine come off; money paid on it goes to the open instalments, what is too much is asked for in Refunds and somebody else approves.
- Reports, All Cases with filters, print, Excel, one letter with the letterhead (asking or decision, three signatures). An email to the parent only when ticked. "Report" is on the student page and, with the figures filled in, on a student's low attendance.
- **Shared:** `lib/photo-files.ts` (also Grievances), `components/grievances/fields.tsx`. A green notice inside `r.screen` was squeezed (Grievances list too): fixed in `receipt.module.css`.
- Removed: `lib/discipline-referral*.ts`, `/discipline/new`, `/discipline/referrals`, `DISCIPLINE_DEPARTMENT`.
- Checks: 1204 unit tests, type check, lint, production build. On a private copy, before and after 83 (run twice): about 60 checks of the rules and the money, and the pages as Principal, admin, teacher, office and student, computer and phone width, letter, register, Excel. Not run on live.
- Open: how suspension days count in the attendance percentage (question D1 for the college).

## 2026-12-26 — The Principal's login

First of the role-by-role pass. Every page was opened as the Principal; the user agreed to the four corrections and to hiding what the Principal doesn't need.

- **Database:** `84_principal_rights.sql` (safe to run twice) takes six rights from the Principal role: `core.user.view`, `core.role.view`, `core.master.view`, `core.setting.view`, `core.template.view`, `core.outbox.view`. `ROLE_PERMISSIONS` has the same. Until it is run the Principal still sees those pages, view only.
- **Logins:** making one while adding staff, or on a staff record, needs `core.user.add` (admin only), checked in the action too. Others add the person without a login.
- **Staff attendance:** nobody marks their own row (`isOwnMark`, `staff-attendance-rules.ts`), refused in the action as well; the admin login may mark anyone. "To mark today" leaves the own row out.
- **Dashboard and bell:** new to-do "Results ready to publish" (`countResultsToPublish`, every paper locked) for who publishes; "Students with overdue fees" only for who collects or reminds; recent activity without sign-ins, for everybody; shortcuts marked `desk` are not offered to who signs off as Principal, those marked `lead` only to them.
- **Menu:** Collect Fees only for who collects. My Classes and About My Teaching only for who teaches, My Invigilation also with an exam duty (`getSelfLinks`: `teaches`, `duties`); the pages themselves still open.
- My Leave tells the Principal that the admin decides.
- Checks: 1206 unit tests, tsc, eslint, build; on a private copy as Principal, teacher and admin: menus, the six pages refused, own attendance and a login forced into the form refused, staff added without a login, others marked. Not checked: publishing results and approvals with real data.

## 2026-12-27 — The teacher's login (Faculty and Clinical Instructor)

Second of the role-by-role pass. Every page was opened as a teacher with and without a batch; the user agreed to the corrections ("yes build it like this, with your two suggestions": both see the guardian's phone, the coordinator keeps Promotions without the fee amounts).

- **Database:** `85_teacher_students.sql` (safe to run twice): new right `student.profile.taught` for Faculty and Clinical Instructor, instead of `student.profile.view`, `student.docbook.view`, `student.batch.view`, `core.institution.view`, `clinical.health.view` and `clinical.health.record`. Until it is run, teachers see every student as before. Recording vaccinations stays with the Principal, Vice-Principal, Office Staff and admin.
- **Rule:** `lib/student-access-rules.ts` (tests beside it) and `lib/student-access.ts`. `levelInBatch`: "full" for the batch somebody coordinates, "card" for a batch they teach (subject or weekly class), nothing for the rest. `isTeacherView` = has the new right and not `student.profile.view`; a login with a second role that sees every student is not a teacher's view. **A new page or file about students must ask `getStudentAccess` / `getStudentLevel`**, not only the right.
- **Student Directory, one student, download, docbooks:** follow the level. The card (`components/students/student-card.tsx`): photo, name, roll no., batch, phone, guardian and phone, Attendance, Hours. Another batch's student is refused like one who doesn't exist. Download and docbooks only for the own batch.
- **Files:** `findFileLinks` takes the reader. Photos with the card, papers and health only with the full record. The paper of a student's leave opens only for who has the request in their queue; before, every teacher could open all of them.
- **Exams** (`mayOpenExam`): list, exam, hall tickets, invigilation, prints, the dashboard and the calendar's links only for own batches.
- **Dashboard:** "My classes today" with Mark attendance, and the to-do "Your classes without attendance" (also in the bell). No figures of the whole college.
- **Menu:** Admissions and Core & Access are gone for teachers. Leave Queue, Promotions, Docbooks and Sections (`/admissions/batches`, own batch only) with a batch to coordinate (`getSelfLinks`: `coordinates`). Academics shows what a batch misses only for the own batch.
- **Promotions:** without a right to see fees the list says "Ask the Accountant"; amounts don't leave the server (`withoutFees`).
- **My Leave and My Profile** in the new look, for all staff. A refused request keeps what was typed. Leave balances and attendance are no longer repeated on My Profile.
- Small: "Open" instead of "Edit" in the Curriculum for who can't change it; file boxes in sky windows.
- Checks: 1217 unit tests, tsc, eslint, build. On a private copy with sample exams, leave, papers and classes: about 230 checks of who opens what as teacher, coordinator, instructor, Principal, office, Accountant, Exam Cell, admin and student; real saves on My Leave, My Profile and Sections; phone width. Not checked: applying a promotion as a coordinator, a real substitute's day on the new dashboard.
- Open: Clinical Training is unchanged apart from the vaccination list, it waits for its rebuild.

## 2026-12-27 — The office's login (Office Staff)

Third of the role-by-role pass. Every page was opened as Office Staff; the user agreed to the corrections with the three suggestions (status and hostel changes stay with the office, with a reason and a message; the office keeps timetable, substitutes and holidays, but the Principal and the admin choose the teachers; notices stay as they are).

- **Database:** `86_office_rights.sql` (safe to run twice): Office Staff gets `staff.profile.view` (names and contacts) and leaves Core, `exams.result.view`, `academics.offering.add/edit`, lesson plans, study materials, hours and training. New table `certificate_printed`. Until it is run the office keeps its old rights and the certificate line is missing.
- **Status** (`changeStudentStatus`): its own button and window with a reason, no longer in Edit details. Audit `student.status`; the Principal gets a bell message.
- **Hostel** (`changeHostel`): with a reason. The Principal and who sets fees (`fees.structure.edit`, the Accountant) hear about it with the bill before and after (`lib/student-changes.ts`). The office sees no amounts.
- **Timetable:** a teacher new to a subject is put on it only by who may choose teachers (`choosesTeachers`: `academics.offering.edit`, or a coordinator for the own batch). The office is offered only the subject's own teachers; a class that keeps its teacher can be moved; a copied class without a teacher of its subject stays without one. So the Principal chooses the teachers before the office makes a timetable.
- **Dashboard** (`isOfficeDesk`): no class, exam or duty figures. New to-dos, also in the bell: "Days of staff attendance to mark" (this month, `listDaysToMark`) and "Certificates to print" (issued, until the office opens the PDF).
- **Menu:** Feedback only for students, who teaches and who runs forms. "Structure" on the dashboard only for who may open it.
- My Profile and its messages say who checks a degree: the Principal, not "the office".
- Checks: 1220 unit tests, tsc, eslint, build; on a private copy with 86 run twice: 101 checks of who opens what for ten logins, and real saves: status there and back, hostel there and back with the bill, details, certificate list, classes with chosen, missing and forced teachers, the week editor; phone width. Not checked: copying a timetable as the office, a real printer.
- Open: Clinical Training waits for its rebuild; the Librarian still has Core & Access and Admissions in the menu (next roles).

## 2026-12-27 — The Accountant's login

Fourth of the role-by-role pass. Every page was opened as the Accountant; the user agreed to the corrections with the two suggestions (fines and charges may still be taken off, but the Principal is told; a short card of each student).

- **Database:** `87_accountant_rights.sql` (safe to run twice): new right `student.profile.contact` for the Accountant, instead of `student.profile.view`, `student.application.view`, `student.batch.view`, `core.institution.view` and `training.program.view`. Until it is run the Accountant still sees whole records.
- **Student access:** level "contact" in `lib/student-access-rules.ts`: every student's photo, name, roll no., batch, hostel, phone, email, parents, all guardians, address, and a Fees button (`StudentCard`, `withFamily`). No papers, health, religion, category, docbook or download; files are refused too, only the photo opens.
- **Something comes off a bill** (`tellTakenOff` in `lib/student-changes.ts`): the late fine at the counter (`recordFeePayment` now returns `waivedFineAmount`) and an extra charge. The Principal, or the admin when no Principal has a login, gets amount, student, reason and who did it. This holds for everybody who may do it, also the Exam Cell at the counter if it gets that right.
- **Dashboard and bell** for who gives the fees: "Years of study without a fee" and "Students with no bill" (`countFeesToSet`), the same figures as on the Fees page.
- **Menu:** Exams & Results only with exam work or an exam duty, for all staff (`duties` in `getSelfLinks`).
- **Fixed:** "Open the profile" on a student's Dues page led to a page that doesn't exist, for everybody.
- Checks: 1222 unit tests, tsc, eslint, build; on a private copy with 87 run twice: 124 checks of who opens what, and real saves: a payment with the fine removed, one without, a charge added and removed, the messages; phone width. Not checked: a real printer.
- Open: the Librarian and the Exam Cell still see whole student records and Core (next roles).

## 2026-12-27 — The Exam Cell's login

Fifth of the role-by-role pass. Every page was opened as the Exam Cell; the user agreed to the corrections with the three suggestions (the Principal publishes results; re-evaluation and held tickets stay with the Exam Cell, the Principal is told; no cash for the Exam Cell).

- **Database:** `88_exam_cell_rights.sql` (safe to run twice, after 87): the Exam Cell loses `exams.result.publish`, `exams.mark.enter` (it enters marks through `exams.mark.manage`), `student.profile.view`, `student.batch.view`, Core, hours, lesson plans and the clinical log books, and gets `student.profile.contact` and `staff.profile.view`. Until it is run it can still publish.
- **Results:** publish, withdraw and hold need `exams.result.publish` (Principal, admin). Reminders, marksheets and a supplementary exam also go with `exams.exam.manage`. The exam office reads "The Principal can publish the results now", and hears when they are out or taken back (`tellExamOffice`).
- **The Principal is told** about marks changed after re-evaluation (old and new) and about held hall tickets given anyway (who, why held, the reason; `tellTicketsGiven`).
- **Cash** (`mayHandleCash`, `listPayModesFor` in `lib/counter.ts`): taken and given back only by who gives the bills (`fees.billing.assign`: Accountant, admin). It works from the code, without the migration. Refused on the server too.
- **Student card:** with `exams.exam.manage` it also has registration no., date of birth and category.
- **Dashboard** (`isExamDesk`): "Exams not published yet" and "Papers without marks" (`countExamWork`); no attendance figures.
- **For everybody:** My Papers only for who teaches; the Batches table in Academics (what is missing) only for who can put it right.
- Checks: 1224 unit tests, tsc, eslint, build; on a private copy with 88 run twice: 136 checks of who opens what, and real saves: results published and taken back by the Principal, marks changed after re-evaluation, a held ticket given, a UPI payment, cash forced at the counter and for a refund (both refused); phone width. Not checked: making marksheets and a supplementary exam as the Exam Cell.

## 2026-12-27 — The student's login

Sixth of the role-by-role pass. Every page was opened as a student, on a phone; the user agreed to the corrections with the two suggestions (leave until the day before; changes are sent and the office accepts them).

- **Database:** `89_student_login.sql` (safe to run twice, after 88): new table `student_contact_request`; Student loses `core.institution.view`. Until it is run, My Profile has no Change buttons and everything else works.
- **New phone, email or address** (`students/contact-actions.ts`, `lib/contact-changes.ts`, rules in `lib/contact-change-rules.ts`): one waiting request for each thing, can be taken back. Accepting changes the record, and the login email with `syncLoginEmail`; an email another login uses is refused.
- **To Check** (`/students/to-check`, right `student.profile.edit`): those requests and every document not checked yet. "Not good" needs a reason; the document is switched off with "Not accepted: …" in its remarks, and the student is asked for it again. The student hears both answers in the bell. To-dos for the office and the admin on the dashboard and in the bell (`countToCheck`).
- **Leave:** `ownStudentLeaveCancelError`, checked on the server. `askStudentLeave` keeps the window open with what was typed.
- **Dashboard** for students in its own file (`dashboard/student-dashboard.tsx`, data from `loadStudentHome`): attendance, next exam or last result, fees with date, what waits, today's classes, shortcuts. On a phone 1168 px instead of 4788.
- **My Attendance** and `/attendance/my/subject`: the parts of the staff page (`loadMyAttendance`, `myClassRows`), with what was taught, without who changed a mark and without classes nobody marked. With too few classes it says so.
- **My Profile:** short facts, how to reach me, my documents (To upload, Being checked, Checked). Previous studies and health are in the docbook. `/students/my-profile/check` is only the welcome page after the first password.
- **Menu:** `clinical` and `training` in `getSelfLinks`.
- **My Hours** says nothing about classes not marked yet.
- Checks: 1234 unit tests, tsc, eslint, build; on a private copy before and after 89 (run twice): who opens what for 13 logins, other students' pages refused, and real saves as student, office and coordinator; phone width.
- Open: My Library and the clinical log book keep the old look until those sections are rebuilt.

## 2026-12-27 — Database updates by one command

The user asked for updates that run by themselves on a server instead of one file at a time.

- **`npm run db:migrate`** (`database/migrate.mjs`, rules and tests in `migrate-rules.mjs` / `migrate-rules.test.ts`; plain Node, no build needed): runs the missing numbered files in order and keeps them in the new table `schema_migration`. `--status` only looks. `prestart` runs it before `npm start`: if an update fails, the ERP doesn't start.
- **Login:** `MIGRATE_DATABASE_URL` (a login that may change tables, `create_users.example.sql`), else the MySQL root password is asked for. When nothing is missing the ERP's own login is enough.
- **Backup first** with mysqldump into `BACKUP_DIR` (default `~/erp-backups`, outside every git folder), checked for its last line and the number of tables. Without mysqldump nothing runs. A second try within an hour keeps the first copy. Old copies are not deleted.
- **A database from before this command:** once `--baseline=89`. It is refused when tables or columns of those files are missing; files that only change rights can't be checked.
- Two servers starting together: the second waits. A file edited after it ran gives a warning.
- The files run in the database named in the address; their `USE nursing_erp` is left out.
- **`90_catch_up.sql`:** `department.head_user_id`, `previous_education.board_name`, `admission_application.submitted_via`, `applicant_login_code` and an index were on live without a file, so 13 pages crashed on a new install. Changes nothing on live.
- **Seed:** no password in the code any more; the first login needs `SEED_ADMIN_PASSWORD` of 10 characters. It also couldn't sign in to a new MySQL (caching_sha2), fixed.
- Removed `run_all.sql`; `migrate.sh` only calls the new command.
- Checks: 1240 unit tests, tsc, eslint. On throwaway databases: new install (same 3229 columns, indexes and links as live, 156 pages without a crash), a copy of live, half-updated, broken update, two at once, wrong and right root password, backup restored with all 175 tables identical. Not run on live, not tried on Linux or in Docker. In Docker the image needs the MySQL client, and a database on another host needs TLS or `?allowPublicKeyRetrieval=true`.

## 2026-12-27 — Next.js 16.3.2 to 16.5.3

16.3.2 had known security holes, one of them critical. Only `next` and `eslint-config-next` were raised (exact versions); React and everything else stay. No code or setting had to change.

- `npm audit --omit=dev`: 0. What is left is in `drizzle-kit` (esbuild), a tool for development only.
- **Tried on a private copy first:** 3604 page views (17 test logins, 212 addresses) gave the same as 16.3.2, except the counts explained by the copy itself; no crash. Real saves in a browser: sign in and out, new password, photo, document, attendance, an exam with marks, a fee payment with its receipt and PDF, Excel. 15 pages at phone width. Speed the same, memory a little less.
- **In this folder:** 1240 unit tests, tsc, eslint, build. The ERP itself was not started here, because that writes to the live database.
- Right after the update tsc showed 3 errors from old generated files in `.next`; they were gone after `npm run build`.
- `next dev` now adds a block about upgrade reminders to `AGENTS.md`; leave it. When a new security hole is known, a build started by an AI tool stops once with that reminder and works on the second try. Builds by a person or a server are not stopped, and `next start` doesn't check.
- The guides moved inside `node_modules/next/dist/docs/`: now `app/guides`, `app/api-reference`, `app/getting-started`.

## 2026-12-27 — Login block, failed emails, college logo

Three corrections before the ERP goes on a server. No migration.

- **Login block** (`lib/auth/rate-limit.ts`): counted per login, never per address, because a whole college shares the address of its Wi-Fi (20 wrong passwords blocked everybody). Per 15 minutes: 5 wrong tries for one login from one address, 20 from all addresses together. Username and email count as one login. A try counts when it starts, so many at the same moment don't slip through; the right password takes them back. A name nobody has takes as long to answer as a real one. "Forgot password": 3 per person, 60 per address (was 15).
- The counts are in the memory of the ERP: a restart empties them, and two servers would count separately.
- **For the server setup:** the address comes from `x-forwarded-for`, so nginx must write it itself (`proxy_set_header X-Forwarded-For $remote_addr`), and should limit how many requests one address may send to `/login`.
- **Failed emails** (`lib/messaging/retry-rules.ts`, `sendAgain` in `outbox.ts`, run every 10 minutes by `daily-jobs.ts`): tried again 10 minutes, 1, 4, 12 and 30 hours after they were written, then left to a person. The same for emails never sent because the ERP was stopped. Not tried again: a refused address, a password link after 45 minutes, a password email when a newer one exists, anything older than 2 days. When the mail server is off or the daily limit is reached, only one try is used each time. It replaces `sendLeftOverReminders`; no scheduler with `outbox:send` is needed any more.
- The bell and dashboard count only emails the ERP stopped trying. The Outbox says "The ERP tries again by itself" at the others. An unreachable mail server now answers after 15 seconds instead of 2 minutes.
- **College logo** (`lib/logo-files.ts`, `app/uploads/[name]/route.ts`): saved in `UPLOAD_DIR/logo` instead of `public/uploads`, so all files are in one folder, and shown without a restart. Logos in `public/uploads` still work; the backup needs that folder too until the logo is uploaded again.
- Checks: 1268 unit tests, tsc, eslint, build; on a private copy with a pretend mail server (off, daily limit, refused address, three at once), 60 wrong names from one address, and the logo before and after a restart and on a receipt.
