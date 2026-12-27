# Nursing College ERP: AI Build Prompts

One prompt per build chunk (C1 to C23). Each chunk is built in a **new AI session**, so the prompts are self-contained and rely on two files kept in your repo.

## How to use

1. **Once:** save Part 1 below as `docs/PROJECT_CONTEXT.md` in your Next.js repo. Create an empty `docs/BUILD_LOG.md`. If you use Claude Code, also add a line to `CLAUDE.md`: "Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md before any work."
2. **For each chunk:** open a new AI session in the repo, paste that chunk's prompt (Part 2), and let it work.
3. **At the end of each chunk,** the AI appends what it built to `docs/BUILD_LOG.md`. The next session reads it, so nothing is lost between sessions.
4. **Only start a chunk when its "Needs" chunks pass their check.** Run the "Done when" check yourself with real staff.
5. If a session runs out of room, start a new one with the same prompt plus: "Continue chunk Cx. Read BUILD_LOG.md and the git history to see what is already done."

Notes on the chunk list: three things were not in the earlier chunk table, and they are placed as follows. Assignments are in C7 (Part B). Staff payroll is in C21. The year-end rollover wizard (promotion, detention, graduation to alumni) is in C23.

---

# Part 1: PROJECT_CONTEXT.md (save in repo, do not paste each time)

```text
# Nursing College ERP: Project Context

## What we are building
A web ERP for one nursing college in India. Programmes: GNM, ANM, B.Sc Nursing, Post Basic B.Sc, M.Sc. The college is regulated by the Indian Nursing Council (INC) and a State Nursing Council, and is affiliated to a university. The system runs the whole college: admission, student docbook (biodata), staff, courses and curriculum, timetable, attendance, hours, leave, fees, exams and results, clinical training, library, hostel, notices, placement and inspection records.

The college currently uses a paper "docbook" per student. The system must reproduce it from data and print it in the same layout. Its parts: (1) biodata with photo, (2) previous studies, (3) documents, (4) leave status per year, (5) hours per subject per year, (6) paper-wise results per year, (7) exam summary per year.

## Users and roles
- There is a Super Admin (system admin) with full access and no limits.
- Roles are DATA, never hard-coded. The Super Admin can create any number of roles and give them any permissions. Suggested seed roles (editable): Principal, Vice-Principal, HOD, Faculty, Clinical Instructor, Accountant, Exam Cell, Librarian, Warden, Office Staff, Student.
- Accounts are created by admin or office; credentials are emailed; first login forces a password change.

## Core principles (never break these)
1. EVERYTHING CONFIGURABLE. The Super Admin can add, edit and deactivate any list value with no limit: document types, categories, religions, boards, leave types, hour components, fee heads, payment plans, exam types, grade scale, division rules, roles. No fixed enums for business values in code or schema. Use editable master tables. Only technical states (for example queued/sent/failed) may be enums.
2. ENROLLMENT IS THE SPINE. STUDENT is the permanent person. ENROLLMENT is that student in one academic year of one batch and section. Attendance, hours, marks, results, fees, clinical postings, leave balances and warnings all point to ENROLLMENT.
3. COURSE_OFFERING IS THE TEACHING UNIT. A course is defined once (COURSE), placed in a programme year and semester (CURRICULUM_COURSE), and taught to a batch as a COURSE_OFFERING. Timetable, attendance, assignments and exams attach to the offering.
4. ONE BILLING FLOW. Every charge becomes an invoice line: tuition, hostel, exam, re-evaluation, library fine. One payment and receipt path.
5. RULES ARE DATA. Minimum attendance, pass marks, late fees, leave rules, number formats live in tables or settings, not in code.
6. NEVER DELETE business records. Use is_active or status. All sensitive changes (marks, fees, attendance after lock, leave, roles) are written to AUDIT_LOG with old and new values.
7. CHUNKS OWN THEIR TABLES. Only the owning chunk writes to its tables. Other chunks use its exported service functions. Shared tables (STUDENT, ENROLLMENT, COURSE_OFFERING, USER_ACCOUNT, INVOICE) change only by additive migration, recorded in BUILD_LOG.

## Shared tables (key fields; see BUILD_LOG for later additions)
USER_ACCOUNT(user_id, username UK, email UK, phone, password_hash, status, must_change_password, last_login)
STUDENT(student_id, user_id FK UK, application_id FK, admission_no UK, council_enrollment_no, name, father_name, mother_name, gender, dob, blood_group, category_id, religion_id, photo_url, status, admission_date)
ENROLLMENT(enrollment_id, student_id FK, batch_id FK, ay_id FK, section_id FK, year_no, semester_no, roll_no, is_hosteller, status[active/promoted/detained/dropped via master])
COURSE_OFFERING(offering_id, cc_id FK, batch_id FK, ay_id FK, coordinator_staff_id FK)
INVOICE(invoice_id, enrollment_id FK, invoice_no UK, issued_on, due_date, total_amount, discount_amount, fine_amount, status)
Other key links: PROGRAMME -> BATCH -> SECTION; PROGRAMME + COURSE -> CURRICULUM_COURSE; STAFF -> DEPARTMENT; ACADEMIC_YEAR (one is current).

## Engineering conventions
- Stack: Next.js (already started). Before coding, inspect the repo and follow what is there: framework version, App Router or Pages Router, TypeScript, database and ORM, auth library, UI library, folder structure, lint and test setup. If a choice is missing, pick the simplest standard one (PostgreSQL, Prisma or Drizzle, Zod validation, NextAuth or equivalent) and record it in BUILD_LOG.
- Code is organised by module (feature folders), each with: schema/migration, service functions (business logic), server actions or API routes, UI pages, tests.
- Table and column names are snake_case as in the ER design. Every table has created_at and updated_at; business tables also created_by.
- Permissions: codes like module.entity.action (for example student.profile.view, fees.payment.create). Every page, route and server action checks permission through one helper. Modules register their permission codes so they appear in the role editor automatically. Hide menu items the user cannot use, and also enforce on the server.
- Validation with a shared schema on client and server. Never trust the client.
- UI: clean data tables with search, filters, sorting and pagination; forms with clear errors; responsive down to phone width; loading and empty states; confirm before destructive actions.
- India: dates shown dd/mm/yyyy, currency INR (store as integer paise or fixed-decimal, never float), phone as 10 digits with optional +91, academic year label like 2026-27, time zone Asia/Kolkata.
- Privacy and security: hash passwords (argon2 or bcrypt), secure sessions, rate-limit login, CSRF protection, uploaded files outside the web root or private storage with signed access, mask Aadhaar and similar IDs by default (full view needs a permission and is audited), no secrets in code.
- Messaging: all email and SMS go through MESSAGE_OUTBOX and a sender with a provider interface. Never send inline from request handlers.
- Files: use one storage abstraction (local in development, cloud later).
- Tests: unit tests for every business rule; one end-to-end smoke test that follows the chunk's "Done when" check.
- Seed data: seed examples only for convenience. Everything seeded must be editable and deactivatable.

## Definition of done for every chunk
- Migrations run clean on an empty database; seed works.
- Lint, type check and tests pass.
- The chunk's "Done when" check works end to end in the browser.
- Permissions registered and enforced; audit log written for sensitive actions.
- docs/BUILD_LOG.md updated: tables, routes, permission codes, exported functions, settings keys, master type codes, decisions, known gaps.
- No change to another chunk's tables except an additive migration noted in the log.

## Hand-off format (append to docs/BUILD_LOG.md at the end of each chunk)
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

# Part 2: Chunk prompts

Every prompt below starts with a short "session start" paragraph and ends with a "finish" paragraph, so it works on its own in a fresh session.

---

## Stage A: Foundation

### C1: Platform base

```text
You are building chunk C1 (Platform base) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md (if missing, ask me to paste them). Inspect the repo (framework version, router, database and ORM, auth, UI library, folders, existing migrations) and follow its conventions. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: The foundation every other chunk uses: authentication, configurable roles and permissions, user accounts with emailed credentials, editable master lists, settings, audit log and outbound message queue. The Super Admin has full CRUD with no limits.

NEEDS: nothing.

TABLES YOU OWN:
- USER_ACCOUNT(user_id, username UK, email UK, phone, password_hash, status, must_change_password, password_reset_token, reset_expires_at, last_login, created_at, updated_at)
- ROLE(role_id, name UK, description, is_super, is_active)
- PERMISSION(permission_id, code UK, module, description)
- USER_ROLE(user_id, role_id) and ROLE_PERMISSION(role_id, permission_id)
- AUDIT_LOG(log_id, user_id, action, entity_name, entity_id, old_value json, new_value json, ip, at)
- MASTER_TYPE(master_type_id, code UK, name, description, is_system) and MASTER_VALUE(value_id, master_type_id FK, code, label, sort_order, is_active, extra json)
- SYSTEM_SETTING(key UK, value json, description, module)
- MESSAGE_TEMPLATE(template_id, code UK, channel, subject, body with {{placeholders}}, is_active)
- MESSAGE_OUTBOX(id, channel[email/sms], to_address, template_code, subject, body, status[queued/sent/failed], attempts, error, related_entity, related_id, created_at, sent_at)

BUILD:
1. Authentication: login by username or email, logout, session, forgot and reset password by emailed token, forced password change when must_change_password is true, login rate limit, last_login update.
2. Roles: unlimited roles, each with a permission matrix grouped by module. The Super Admin role (is_super) has every permission implicitly and cannot be deleted or edited down. Deactivate instead of delete.
3. Permission registry: a helper so any module declares its permission codes in code; they sync to the PERMISSION table on startup or seed. Provide requirePermission(code) for pages, routes and server actions, plus a can(code) helper for UI.
4. Users: admin CRUD for accounts, assign multiple roles, activate and deactivate, reset password. When an account is created, generate a random temporary password, hash it, set must_change_password, and queue a credentials email through MESSAGE_OUTBOX using a template. Provide createUserAccount({email, phone, name, roleIds}) as a service function other chunks call (staff, students).
5. Masters: a generic admin screen to manage any MASTER_TYPE and its values (add, rename, reorder, deactivate). Provide getMaster(typeCode) and getMasterValue(typeCode, code). Seed these types with example values (all editable): document_type, category, religion, board, hour_component (theory, practical, clinical, internship), gender, blood_group, room_type, enrollment_status, leave_applies_to.
6. Settings: key-value settings screen grouped by module, with typed getSetting(key, default). Seed keys: attendance.min_percentage_theory, attendance.min_percentage_practical, attendance.lock_after_hours, numbering.admission_no_pattern, numbering.receipt_no_pattern.
7. Audit: audit({action, entity, id, old, new}) helper; admin screen to filter and view the log.
8. Outbox: a sender service with an SMTP provider (configured by environment variables) and a provider interface for SMS to be added later; a job (cron route or worker) that sends queued messages with retry and failure state; admin screen to view, retry and cancel messages. Message templates screen with placeholder preview.
9. App shell: layout with sidebar built from the user's permissions, top bar with profile and logout, a dashboard placeholder per role, error and 403 pages.
10. Seed: one Super Admin from environment variables; the example masters, settings and templates.

OUT OF SCOPE: college structure, staff, students, anything academic.

DONE WHEN: the Super Admin creates a new role with chosen permissions and a new user with that role; the credentials email is queued and sent; the user logs in with the temporary password and is forced to change it; a new master value (for example a document type) is added and then hidden; the audit log shows these actions; a user without a permission gets a 403 on the page and on the server action.

FINISH: run lint, type check and tests plus a manual walkthrough of the Done-when check; fix problems; append a C1 section to docs/BUILD_LOG.md in the hand-off format (include helper names and the permission code convention); give me a short summary and exact steps to verify.
```

### C2: College structure

```text
You are building chunk C2 (College structure) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions and the helpers C1 created (requirePermission, audit, getMaster, settings). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Let the Super Admin (or any permitted user) define the college itself with no fixed limits.

NEEDS: C1 passed.

TABLES YOU OWN:
- INSTITUTION(institution_id, name, council_reg_no, university_affiliation, address, phone, email, website, logo_url)
- DEPARTMENT(dept_id, institution_id FK, name, head_staff_id nullable FK (staff table arrives in C4; keep nullable and add the FK in C4), is_active)
- PROGRAMME(programme_id, dept_id FK, name, duration_years, total_semesters, intake_seats, is_active)
- ACADEMIC_YEAR(ay_id, institution_id FK, label, start_date, end_date, is_current)
- BATCH(batch_id, programme_id FK, name, start_year, end_year, coordinator_staff_id nullable, is_active)
- SECTION(section_id, batch_id FK, name, capacity, is_active)
- ROOM(room_id, name, room_type_id master, capacity, is_active)
- DESIGNATION(designation_id, title, category, is_active)

BUILD:
1. CRUD screens for each table with search and filters, create, edit, deactivate. No fixed list of programmes, departments, designations or room types: all are free entry (room type and others use masters).
2. Rules: only one current academic year (setting one clears the other); academic year dates must not overlap; a batch name is suggested as "<programme> <start>-<end>" but editable; deactivate is blocked with a clear message if active children exist (for example a programme with active batches); never hard-delete.
3. Institution is a single editable profile page (the system assumes one college but keeps the table).
4. A "College structure" overview page showing the tree: institution, departments, programmes, batches, sections.
5. Helper services: getCurrentAcademicYear(), getBatchesForProgramme(id), getSections(batchId).
6. Register permission codes (structure.institution.view/edit, structure.programme.create/edit/deactivate, and so on).
7. Audit all changes.

OUT OF SCOPE: curriculum and courses (C3), staff (C4).

DONE WHEN: starting from an empty database the Super Admin creates the institution, three departments, GNM and B.Sc programmes, the 2026-27 academic year as current, a batch with two sections and several rooms; edits and deactivates some; a second academic year cannot be made current at the same time without switching; the structure tree page shows it all.

FINISH: run lint, type check and tests plus a manual walkthrough of the Done-when check; append a C2 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

### C3: Curriculum

```text
You are building chunk C3 (Curriculum) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions and existing helpers. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Define everything the college teaches and how it is measured, all editable: courses, where they sit in each programme, recommended hours by component, assessment components with marks, grade scale and division rules.

NEEDS: C2 passed.

TABLES YOU OWN:
- COURSE(course_id, code UK, title, course_type_id master, credits, is_active)
- CURRICULUM_COURSE(cc_id, programme_id FK, course_id FK, year_no, semester_no nullable, is_elective, sort_order)
- SYLLABUS_UNIT(unit_id, course_id FK, unit_no, title, hours, learning_outcome)
- CURRICULUM_HOURS(id, cc_id FK, component_id master hour_component, recommended_hours)
- ASSESSMENT_COMPONENT(component_id, cc_id FK, name (for example Internal, Council), max_marks, pass_marks, sort_order)
- EXAM_TYPE(exam_type_id, name, weightage, is_active)
- GRADE_SCALE(grade_id, min_pct, max_pct, grade, grade_point)
- DIVISION_RULE(rule_id, min_pct, label, sort_order)
(Reads MASTER_VALUE hour_component from C1.)

BUILD:
1. Course CRUD. A course is defined once and reused across programmes.
2. Curriculum builder per programme: choose year (and semester if the programme uses them), add courses, mark electives, order them. For each placed course, edit inline: recommended hours for every hour component (theory, practical, clinical, internship and any component the admin adds in masters) and its assessment components (add any number, each with maximum and pass marks).
3. Syllabus units per course (optional detail).
4. Grade scale and division rules screens with validation: ranges must not overlap or leave gaps (warn on gaps), division rules ordered by minimum percentage.
5. Exam types screen.
6. Calculations: for each programme year show totals of recommended hours per component and total maximum marks per assessment component name; a programme grand total across years.
7. Curriculum print view: a clean printable page per programme and year listing subjects with hours per component and marks per component, with totals.
8. Create docs/SHARED_TABLES.md that lists the exact fields of STUDENT, ENROLLMENT, COURSE_OFFERING, USER_ACCOUNT and INVOICE as planned in PROJECT_CONTEXT, marked FROZEN, so parallel tracks agree on them. If these tables do not exist yet, still document the planned fields and note which chunk creates each.
9. Permissions and audit as in C1.

OUT OF SCOPE: offerings and timetable (C7), marks entry (C14).

DONE WHEN: for one programme (for example B.Sc year 1) the admin enters subjects with theory and practical recommended hours and internal and council marks, adds a new hour component in masters and sees it appear, and the curriculum print view shows each subject plus year totals that match a hand calculation.

FINISH: run lint, type check and tests (add unit tests for the totals) plus a manual walkthrough; append a C3 section to docs/BUILD_LOG.md in the hand-off format, naming exported functions such as getCurriculum(programmeId, yearNo); give me a short summary and verify steps.
```

### C4: Staff and staff leave

```text
You are building chunk C4 (Staff and staff leave) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions and existing helpers (including createUserAccount from C1). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Staff and faculty records, their logins, and a leave system whose rules the college defines.

NEEDS: C1 and C2 passed.

TABLES YOU OWN:
- STAFF(staff_id, user_id FK UK, dept_id FK, designation_id FK, employee_code UK, name, gender, dob, phone, email, address, photo_url, staff_type_id master, join_date, status)
- FACULTY_PROFILE(staff_id PK FK, council_faculty_reg_no, specialization, experience_years, is_clinical_instructor)
- FACULTY_QUALIFICATION(qual_id, staff_id FK, degree, university, year_passed, file_url)
- LEAVE_TYPE(leave_type_id, name, applies_to[student/staff via master], is_active) (shared with C6, which adds student entitlements)
- LEAVE_ENTITLEMENT(id, leave_type_id FK, ay_id FK, designation_id FK nullable (staff) or programme_id + year_no nullable (student, used in C6), allowed_days, carry_forward_days, max_consecutive_days, min_notice_days, requires_document, half_day_allowed, allow_exceed)
- LEAVE_BALANCE(id, person_type, staff_id or enrollment_id, ay_id, leave_type_id, allowed_days, availed_days)
- STAFF_LEAVE(leave_id, staff_id FK, leave_type_id FK, from_date, to_date, days, half_day, reason, document_url, status, approved_by, decided_on, decision_note)
Also add the FK from DEPARTMENT.head_staff_id and BATCH.coordinator_staff_id to STAFF (additive migration, note it in the log).

BUILD:
1. Staff CRUD with photo, qualifications, faculty profile. Creating a staff member creates a USER_ACCOUNT with the chosen role(s) through createUserAccount, which emails the credentials.
2. Leave types: unlimited, added by admin. Leave entitlement rules per designation per academic year: allowed days, carry forward, maximum consecutive days, minimum notice, document required, half days, whether exceeding the balance is allowed.
3. Balance creation: when an academic year starts or a staff member joins, create LEAVE_BALANCE rows from the entitlements (a service function plus an admin button).
4. Apply leave screen for staff: shows balance per type, validates the rules (balance, notice, consecutive days, overlap with other leave, document), submits.
5. Approval: the HOD of the department approves first; leaves longer than a configurable number of days (setting) need the Principal. Approved leave adds to availed_days; cancelling or rejecting restores it. Notify the staff member through the outbox.
6. Service functions for other chunks: getApprovedLeaveRanges(staffId, from, to) and isStaffOnLeave(staffId, date).
7. "My profile" and "My leave" pages for staff; a leave calendar for HODs.
8. Permissions and audit as in C1.

OUT OF SCOPE: staff attendance by fingerprint (C17), payroll (C21), timetable (C7).

DONE WHEN: the Super Admin adds a leave type "Casual Leave" with 12 allowed days for lecturers; a faculty member (created here, received credentials by email, logged in) applies for 2 days; the HOD approves; the balance shows 12 allowed, 2 availed; applying for more than the remaining days is blocked or warned according to the rule.

FINISH: run lint, type check and tests (cover each leave rule); manual walkthrough; append a C4 section to docs/BUILD_LOG.md in the hand-off format including the exported leave functions; give me a short summary and verify steps.
```

---
## Stage B: Students

### C5: Admission and student biodata

```text
You are building chunk C5 (Admission and student biodata) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions and helpers (createUserAccount, masters, settings, audit). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Admit students and keep the full biodata the college keeps in its paper docbook. STUDENT is created once and kept for life; each year it gets an ENROLLMENT.

NEEDS: C2 and C3 passed.

COLLEGE DOCBOOK FIELDS (must all be captured): profile photo, name, father's name, mother's name, village or street, post office, district, state, pin, phone, date of birth, category, religion, date of admission; documents (Aadhaar and any others, document types unlimited); previous studies: board, name of school, year of passing, percentage of marks (for each level such as 10th, 12th, GNM).

TABLES YOU OWN:
- ADMISSION_APPLICATION(application_id, programme_id FK, ay_id FK, applicant_name, father_name, mother_name, dob, gender, phone, email, category_id, religion_id, qualification, entrance_score, is_hosteller, status[applied/shortlisted/admitted/rejected via master], applied_on, remarks)
- APPLICATION_DOCUMENT(doc_id, application_id FK, document_type_id master, file_url, verified, verified_by, verified_on, remark)
- STUDENT (see SHARED_TABLES.md; creates the table)
- STUDENT_ADDRESS(address_id, student_id FK, address_type (permanent/current via master), line1, village, post_office, district, state, pin)
- PREVIOUS_EDUCATION(id, student_id FK, level_id master, board_id master, school_name, year_of_passing, marks_obtained, marks_total, percentage)
- GUARDIAN(guardian_id, student_id FK, name, relation_id master, phone, email, address, is_primary)
- STUDENT_DOCUMENT(doc_id, student_id FK, document_type_id master, number_masked_or_encrypted, file_url, verified)
- STUDENT_HEALTH(health_id, student_id FK, checkup_type_id master, checkup_date, result, remarks, file_url)
- ENROLLMENT (see SHARED_TABLES.md; creates the table; includes is_hosteller copied from the application)

BUILD:
1. Application form (multi-step): personal, address, guardians, previous studies, documents, hostel choice (yes or no), submitted by office staff. Auto-save draft. Photo upload with crop.
2. Document types come from the document_type master with no limit; the admin can add types any time. Show required types per programme as a setting (optional).
3. Application list with status filters, a document verification screen (tick verified, add remark), shortlist and admit actions.
4. Admit action (transaction): creates STUDENT with a generated admission number from the numbering.admission_no_pattern setting; copies address, previous education, guardians and documents; creates the first ENROLLMENT for the chosen batch and section with a roll number (auto next number per section, editable); creates the login through createUserAccount with the Student role (credentials by email or, if no email, shown to office staff to hand over). Block admitting beyond the programme's intake seats unless a permitted user overrides with a reason.
5. Student profile page with tabs: biodata, address, previous studies, guardians, documents, health, enrollments. Edit with audit. Student can view own profile (read only) and upload requested documents.
6. Student list: search by name, admission number, roll number, phone; filters by programme, batch, section, status.
7. Sensitive data: Aadhaar and similar numbers stored encrypted or masked; full view needs a permission and is audited.
8. Service functions for others: getStudent(id), getEnrollment(id), getCurrentEnrollment(studentId), listEnrollments({batchId, sectionId, ayId}).
9. Permissions and audit as usual.

OUT OF SCOPE: fees (C10 to C12), leave (C6), bulk import (C23), certificates (C6).

DONE WHEN: one applicant is entered with every docbook field above, documents of two different types (one type newly added), previous studies for two levels, hostel yes; documents are verified; the application is admitted; the student exists with admission number, roll number, an enrollment and a login; the profile shows all details; the student logs in and sees their profile.

FINISH: run lint, type check and tests; manual walkthrough; append a C5 section to docs/BUILD_LOG.md in the hand-off format (note that ENROLLMENT.is_hosteller is the single source for hostel status); give me a short summary and verify steps.
```

### C6: Student leave ledger and docbook print

```text
You are building chunk C6 (Student leave ledger and docbook print) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions. Reuse LEAVE_TYPE, LEAVE_ENTITLEMENT and LEAVE_BALANCE from C4. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: The student leave record the college keeps per year, and the printable docbook that reproduces the paper one.

NEEDS: C5 passed (C4 for the leave tables).

COLLEGE LEAVE FORMAT: for each year (1st year, 2nd year and so on), leave is divided into types (annual, sick, others, and any type the admin adds, with no limit). For each type the docbook shows the date range and days of each leave taken, the total allowed days, and the availed days.

TABLES YOU OWN:
- STUDENT_LEAVE_REQUEST(leave_id, enrollment_id FK, leave_type_id FK, from_date, to_date, days, reason, document_url, status[pending/approved/rejected/cancelled], approved_by, decided_on, decision_note)
- CERTIFICATE_REQUEST(request_id, student_id FK, cert_type_id master (bonafide, TC, conduct, migration, any), purpose, status, requested_on, issued_on, issued_by, serial_no)
Uses LEAVE_ENTITLEMENT (programme_id + year_no per leave type, allowed_days) and LEAVE_BALANCE (enrollment_id, ay_id, leave_type_id, allowed_days, availed_days).

BUILD:
1. Student leave entitlements screen: for each programme year and leave type set allowed days and rules (document needed, allow exceeding, maximum consecutive days).
2. Balance creation: when an enrollment is created or promoted (expose createLeaveBalances(enrollmentId) for C5 and C23 to call), create LEAVE_BALANCE rows from the entitlements. Provide a one-time backfill action for existing enrollments.
3. Leave request by the student or entered by office staff: shows balance per type, validates rules, attaches document. Approval by the class coordinator (batch coordinator), with the Principal for longer leave (setting). Approval adds to availed_days; reject or cancel restores it. Notify the student through the outbox.
4. Service functions for later chunks: getApprovedStudentLeave(enrollmentId, date) and getLeaveLedger(enrollmentId).
5. Docbook print page /students/[id]/docbook using a section registry: each docbook section is a registered component with an order and title, so later chunks add their own (C9 hours, C14 results and summary, C16 clinical). Register now: (1) biodata with photo, address, guardians; (2) previous studies; (3) documents list; (4) leave status per year as a table with columns type, date range, days, total allowed, availed. Print CSS for A4, page breaks per section, college name and logo header, student photo, signature lines. Add a download-as-PDF option if the repo has a PDF approach, otherwise browser print.
6. Certificate requests: student requests, office issues with a numbered certificate from a simple editable template (bonafide at least).
7. Permissions and audit as usual.

OUT OF SCOPE: attendance integration beyond the exported function (C8 uses it), hours and results sections (C9, C14).

DONE WHEN: the admin sets 12 annual, 10 sick and an "Other" type with 5 days for B.Sc year 1; a student requests 3 days of sick leave; the coordinator approves; the ledger shows sick: allowed 10, availed 3, with the date range; the printed docbook shows biodata, previous studies, documents and the leave table for each year in a layout the college confirms matches their paper docbook.

FINISH: run lint, type check and tests; manual walkthrough; append a C6 section to docs/BUILD_LOG.md in the hand-off format, including how later chunks register docbook sections; give me a short summary and verify steps.
```

---

## Stage C: Daily academics

### C7: Offerings, timetable, substitutes (Part A) and assignments (Part B)

```text
You are building chunk C7 of the Nursing College ERP in the existing Next.js repo. It has two parts. Part A must pass its check before Part B starts. Part B can be a follow-up session.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions. Use isStaffOnLeave and getApprovedLeaveRanges from C4. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

NEEDS: C3, C4 and C5 passed.

PART A: OFFERINGS, TIMETABLE, SUBSTITUTES

TABLES YOU OWN:
- COURSE_OFFERING (see SHARED_TABLES.md; creates the table)
- OFFERING_FACULTY(offering_id FK, staff_id FK, role_id master (theory/practical/clinical))
- TIMETABLE_SLOT(slot_id, offering_id FK, section_id FK, room_id FK, staff_id FK, day_of_week, start_time, end_time, slot_type_id master, valid_from, valid_to)
- SUBSTITUTION(sub_id, slot_id FK, sub_date, leave_id FK nullable (staff leave), original_staff_id, substitute_staff_id nullable, status[open/assigned/accepted/declined], reason, requested_on)
- CALENDAR_EVENT(event_id, ay_id FK, title, event_type_id master, start_date, end_date, is_holiday)

BUILD (Part A):
1. Generate offerings: choose batch and semester; the screen lists curriculum courses due and creates a COURSE_OFFERING for each in one action; also single create. Assign one or more faculty per offering with a role, and a coordinator.
2. Timetable builder: weekly grid per section; add a slot by choosing offering, room, faculty, day and times. Clash checks on room, faculty and section for overlapping times within the validity dates, with a clear message. Slot types from a master (theory, lab, clinical, free). Copy a section's timetable to another section.
3. Views: weekly timetable for a section, for a faculty member, for a room. Faculty "My classes today" page and student "Today's timetable" page.
4. Calendar events: holidays, vacations, exam windows, programmes; holidays suppress classes on those dates.
5. Substitutes: when staff leave is approved (call getApprovedLeaveRanges), list every slot that falls within the leave dates that has no cover; for each, suggest faculty who are free at that time and not on leave (prefer those teaching the same course); the office or HOD assigns; the substitute gets a notification through the outbox and can accept or decline; declined returns to open. Show an "uncovered classes" list for today and tomorrow.
6. Service functions for later chunks: getSlotsForDate(sectionId or staffId, date), getSectionEnrollments(sectionId).
7. Permissions and audit.

DONE WHEN (Part A): offerings are generated for a batch; two faculty are assigned; a timetable is built with a deliberate clash rejected; a faculty member logs in and sees today's classes; approving that faculty member's leave produces a list of affected classes with suggested cover; assigning a substitute notifies them.

PART B: LESSON PLANS, STUDY MATERIAL, ASSIGNMENTS

TABLES: LESSON_PLAN(plan_id, offering_id FK, unit_id FK, planned_date, delivered_on, status), STUDY_MATERIAL(material_id, offering_id FK, title, file_url, uploaded_by), ASSIGNMENT(assignment_id, offering_id FK, created_by FK, title, description, assignment_type_id master, due_date, max_marks, file_url), ASSIGNMENT_SUBMISSION(submission_id, assignment_id FK, enrollment_id FK, submitted_on, file_url, marks, feedback, status[submitted/late/graded/resubmit]).

BUILD (Part B): faculty plan lessons against syllabus units and mark delivered, with a progress view per offering for HODs; upload study material visible to the section; create assignments with due dates; students submit files (late flagged automatically); faculty grade with feedback and can ask for resubmission; students and guardians get notifications; assignment marks are available to C14 as an internal component through a service function getAssignmentMarks(enrollmentId, offeringId).

DONE WHEN (Part B): a faculty member posts an assignment; a student submits it late and sees it flagged; the faculty grades it and the student sees marks and feedback.

FINISH: run lint, type check and tests (clash detection and substitute suggestions need unit tests); manual walkthrough of each Done-when check; append a C7 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

### C8: Class attendance

```text
You are building chunk C8 (Class attendance) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions. Use getSlotsForDate and getSectionEnrollments from C7, and getApprovedStudentLeave from C6. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Faculty take attendance for each class; the system gives subject-wise and total attendance per student, shortage lists and exam eligibility. Attendance can later also arrive from attendance sheets (C18) and biometric devices (C17), so every session records how it was taken.

NEEDS: C7 Part A and C6 passed.

TABLES YOU OWN:
- ATTENDANCE_SESSION(session_id, slot_id FK nullable, offering_id FK, section_id FK, session_date, start_time, end_time, duration_hours, taken_by FK staff, session_type_id master (theory/practical), attendance_mode[manual/sheet/biometric], is_locked, locked_at)
- ATTENDANCE_RECORD(record_id, session_id FK, enrollment_id FK, status_id master (present/absent/leave/on_duty and any the admin adds, each flagged counts_as_present), remark)
- ATTENDANCE_SUMMARY(enrollment_id FK, offering_id FK, classes_held, classes_attended, hours_held, hours_attended, percentage, is_eligible, updated_at)

BUILD:
1. "Take attendance": faculty open their class from today's timetable (or create an ad hoc session). The section's enrollment list appears with all students preset to present; the faculty marks absentees. Students with approved leave on that date are pre-marked leave; students with approved on-duty likewise. Save creates the session (duration from the slot) and records.
2. Locking: sessions lock automatically after attendance.lock_after_hours (setting). Editing a locked session needs a permission, a reason, and is audited.
3. Summary calculation: after each save, recompute ATTENDANCE_SUMMARY for affected enrollments per offering (classes and hours; statuses flagged counts_as_present count as attended). Provide total attendance across all offerings for an enrollment and separate theory and practical percentages. Provide a recompute-all admin action.
4. Eligibility: compare against attendance.min_percentage_theory and attendance.min_percentage_practical settings; leave approved days handled by a setting (count_leave_as_present).
5. Views: student dashboard card with subject-wise and total percentage and a low-attendance warning; coordinator shortage list (filters by batch, section, subject, threshold); faculty view of their sessions and any not yet taken; principal summary by batch.
6. Absence alerts: a hook that coordinators can use to select students below the threshold and queue a warning message (the reminder engine arrives in C12; for now queue through the outbox with a template).
7. Service functions for later chunks: getAttendanceSummary(enrollmentId), getAttendanceByOffering(enrollmentId), isEligible(enrollmentId) returning {eligible, reasons}, createAttendanceSession(...) and saveAttendanceRecords(...) usable by C17 and C18.
8. Permissions and audit.

OUT OF SCOPE: fingerprint (C17), sheet reading (C18), hours report (C9).

DONE WHEN: a faculty member takes attendance for one class on two different days; a student with approved leave is pre-marked; percentages on the student dashboard match a hand count; the shortage list shows a student below the threshold; a locked session cannot be edited without permission and the edit is audited.

FINISH: run lint, type check and tests (the percentage maths needs unit tests); manual walkthrough; append a C8 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

### C9: Hours tracking

```text
You are building chunk C9 (Hours tracking) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions. Use curriculum hours (C3), attendance sessions (C8) and the docbook section registry (C6). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Show, for every student, recommended against obtained hours for each subject, by component, per year and in total, exactly as the college docbook does.

COLLEGE FORMAT: for each year, the subjects (theory and practical) with recommended hours and the student's obtained hours in both; totals per year; a total across all years. The final year also lists clinical areas and internship with recommended and obtained hours (clinical hours are filled by C16; leave room for them).

NEEDS: C8 passed.

TABLES YOU OWN:
- STUDENT_HOURS(id, enrollment_id FK, cc_id FK, component_id master hour_component, obtained_hours, source[attendance/manual], reason_for_manual, updated_by, updated_at; UK on enrollment_id + cc_id + component_id)
Reads CURRICULUM_HOURS (recommended), CLINICAL_REQUIREMENT later (C16).

BUILD:
1. Automatic hours: when attendance is saved (C8), add the session's duration_hours to the attended student's obtained hours for that course and the component matching the session type. Provide a recompute function from raw sessions and a recompute-all admin action. Idempotent.
2. Manual entry: office or faculty can enter or adjust obtained hours for a student and subject (for example for hours before the system started), with a mandatory reason, shown as source manual and audited. Bulk entry grid per subject for a section.
3. Student hours report: a table per year with rows for each subject, columns recommended, obtained and shortfall for each component, plus per-year totals and a grand total. Highlight shortfalls.
4. Class report for coordinators: students behind on hours by subject, sortable.
5. Register the docbook section "Hours" with the print layout (years as groups, subjects as rows) through the C6 registry. Leave a placeholder group "Clinical area and internship" that C16 fills.
6. Student dashboard card showing obtained against recommended hours.
7. Service functions: getHoursReport(enrollmentId or studentId), getHoursTotals(studentId).
8. Permissions and audit.

OUT OF SCOPE: clinical hours capture (C16).

DONE WHEN: attendance saved in C8 raises a student's obtained hours; a manual adjustment with a reason appears flagged; the hours report for one student matches the paper docbook for the same subjects and totals, and the printed docbook now includes the Hours section.

FINISH: run lint, type check and tests (idempotent recompute needs unit tests); manual walkthrough; append a C9 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

---
## Stage D: Money

### C10: Fee setup

```text
You are building chunk C10 (Fee setup) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: The Super Admin (or permitted user) fixes the fees for each academic year. Fee heads, amounts and payment plans are unlimited and editable. Some fees apply only to hostellers.

COLLEGE RULES: during admission it is recorded whether the student is a hosteller; the student's total for the course is fixed from that. The fee for the current academic year is fixed by the admin; hostel fees are added when hostel is chosen. Payment can be monthly, quarterly, half-yearly or yearly.

NEEDS: C2 passed.

TABLES YOU OWN:
- FEE_HEAD(head_id, name, applies_to[all/hostellers/day_scholars], is_refundable, is_active)
- FEE_STRUCTURE(structure_id, programme_id FK, ay_id FK, year_no, category_id master nullable, name, is_active)
- FEE_STRUCTURE_ITEM(item_id, structure_id FK, head_id FK, amount, is_one_time (charged once, with the first installment) )
- PAYMENT_PLAN(plan_id, name, months_per_installment, installments_per_year, is_active) seeded with Monthly (1), Quarterly (3), Half-yearly (6), Yearly (12), all editable, more addable
- LATE_FEE_RULE(rule_id, head_id nullable, after_days, fine_per_day, max_fine, is_active)
- SCHOLARSHIP(scholarship_id, name, provider, amount_or_percent, is_percent, criteria, is_active)
- FEE_SETTINGS in SYSTEM_SETTING: fees.first_due_rule (for example admission date plus N days or academic year start), fees.due_day_of_month

BUILD:
1. Fee heads CRUD with the applies_to rule (tuition, exam, lab, library, hostel, uniform, caution deposit, and any the admin adds).
2. Fee structures per programme, academic year and year number (with an optional category variant). Add items by head and amount; hostel-only heads show as such.
3. Payment plans CRUD.
4. Late fee rules.
5. Scholarships CRUD (awarding to students happens in C11).
6. Fee calculator on the structure page: pick programme, year, hosteller yes or no, payment plan; show the total, the installment amounts and the due dates it would generate. This must match what C11 generates, so implement the calculation as one shared function: calculateFeePlan({structureId, isHosteller, planId, startDate}) returning lines, total and installments. Rounding: spread the remainder onto the first installment, never lose paise.
7. Permissions and audit. Duplicating a structure for next year must be one click.

OUT OF SCOPE: invoices, payments, receipts (C11).

DONE WHEN: a fee structure for B.Sc year 1 with tuition, exam and a hostel-only hostel fee shows the right total for a day scholar and a hosteller, and the calculator shows correct quarterly installments for each; the admin adds a new payment plan (for example every 2 months) and sees it work.

FINISH: run lint, type check and tests (the calculation needs thorough unit tests including rounding); manual walkthrough; append a C10 section to docs/BUILD_LOG.md in the hand-off format, naming calculateFeePlan; give me a short summary and verify steps.
```

### C11: Billing and payments

```text
You are building chunk C11 (Billing and payments) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions. Use calculateFeePlan from C10 and ENROLLMENT.is_hosteller from C5. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Charge each student correctly, collect payments (online or cash at the counter), issue receipts automatically, and show dues to students, guardians' reminders (C12) and exams (C13).

NEEDS: C5 and C10 passed.

TABLES YOU OWN:
- STUDENT_FEE_PLAN(id, enrollment_id FK UK, structure_id FK, payment_plan_id FK, chosen_on)
- FEE_INSTALLMENT(installment_id, enrollment_id FK, invoice_id FK, installment_no, due_date, amount, paid_amount, status[due/partial/paid/overdue/waived])
- INVOICE(see SHARED_TABLES.md; creates the table) and INVOICE_LINE(line_id, invoice_id FK, head_id FK nullable, description, amount)
- PAYMENT(payment_id, invoice_id FK, installment_id FK nullable, amount, mode_id master (cash, UPI, card, netbanking, cheque, DD), transaction_ref, paid_on, received_by FK, gateway_status, idempotency_key UK)
- RECEIPT(receipt_id, payment_id FK UK, receipt_no UK, issued_on, print_template_id nullable, reprint_count)
- REFUND(refund_id, payment_id FK, amount, reason, status, requested_by, approved_by, processed_on)
- STUDENT_SCHOLARSHIP(id, enrollment_id FK, scholarship_id FK, sanctioned_amount, disbursed_amount, status)
- CONCESSION(concession_id, enrollment_id FK, head_id nullable, amount, reason, approved_by)

BUILD:
1. Fee plan assignment: when an enrollment is created (hook for C5) or from the student fee page, choose payment plan and generate the invoice and installments using calculateFeePlan with the student's is_hosteller value. Re-generate safely (only unpaid installments) if hostel status or plan changes, with audit.
2. Apply scholarship and concession: reduce the total and installments; show on the invoice.
3. Accountant cash counter screen: search a student by roll number, admission number or name; show the fee summary and unpaid installments; enter amount and mode; save; the receipt prints immediately. Receipt format: school header, receipt number, date, student name, roll, programme and year, items paid, amount in figures and words, mode, balance due, received-by, a print stylesheet for A5 and 80 mm; reprints are counted and marked "Duplicate". The same format is produced for online payments.
4. Payment allocation: oldest unpaid installment first, partial payments allowed; late fine added per LATE_FEE_RULE when paying after the due date (setting to waive with permission and reason). Receipt numbers sequential per academic year using numbering.receipt_no_pattern; no gaps, no reuse.
5. Online payment: define a PaymentGateway interface (create order, verify callback, webhook) with a stub implementation and a clear TODO to plug in the college's chosen gateway; verified payments create the same PAYMENT and RECEIPT records; idempotent by key.
6. Refunds: request, approval, record; reduces the paid amount; audited. Paid entries are never edited; corrections are reversing entries.
7. Student fees page: invoice, installments with status, payments, receipt downloads. Accountant reports: today's collection by mode, overdue list, collection by programme and year, filter by date.
8. Service functions for later chunks: getDues(enrollmentId) returning {totalDue, overdue, nextDue}, createInvoiceLine({enrollmentId, headId, description, amount}) used by hostel, exam, re-evaluation and library fines, and hasClearedDues(enrollmentId).
9. Permissions and audit.

OUT OF SCOPE: reminders (C12), gateway account setup beyond the interface.

DONE WHEN: for a hosteller who chose a quarterly plan, four installments appear with the hostel fee included; a cash payment for the first installment is recorded by the accountant and prints a receipt with a sequential number; paying again partially works; a second student who is not a hosteller shows a lower total; the student sees the updated status.

FINISH: run lint, type check and tests (money maths, allocation, receipt numbering and idempotency need unit tests); manual walkthrough; append a C11 section to docs/BUILD_LOG.md in the hand-off format, naming the exported functions; give me a short summary and verify steps.
```

### C12: Fee reminders

```text
You are building chunk C12 (Fee reminders) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions. Use the outbox, templates and getDues from earlier chunks. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Payment warnings go automatically to both the student and the guardian(s), and can also be triggered manually.

NEEDS: C11 and C1 passed.

TABLES YOU OWN:
- REMINDER_RULE(rule_id, name, days_offset (negative = before due date, positive = after), channels (email, sms), recipient_types (student, guardian_primary, guardian_all), template_code, is_active)
- REMINDER_LOG(log_id, installment_id FK, enrollment_id FK, rule_id FK nullable, trigger[auto/manual], channel, recipient, outbox_id FK, sent_at, status)

BUILD:
1. Rules screen: unlimited rules (for example 7 days before, on due date, 3 days after, 15 days after) each with channels, recipients and a template. Templates use placeholders (student name, installment number, amount, due date, balance, pay link or counter instructions).
2. Daily scheduled job: for each unpaid installment, find rules that match today, and queue messages to the chosen recipients via the outbox. Never send the same rule twice for the same installment. Skip paid, waived and zero-balance items.
3. Manual trigger: from the dues list the accountant selects students (or filters such as overdue by more than 15 days) and sends a reminder now with a chosen template; the send is logged as manual. Preview the recipient count before sending and require a confirmation click.
4. Recipients: the student's email and phone, and guardians marked primary or all; skip missing contacts and show them in a "no contact" list for follow-up.
5. Reminder history per student and per installment. Overdue dashboard for the accountant and Principal.
6. SMS: use the provider interface from C1; if no provider is configured, messages stay queued and the screen says so clearly.
7. Permissions and audit.

OUT OF SCOPE: attendance-shortage warnings (C20 warnings), gateway.

DONE WHEN: an installment becomes due in three days and the scheduled job queues a message to the student and to the primary guardian; running the job again sends nothing new; the accountant manually reminds one overdue student and it appears as manual in the log; the outbox shows both.

FINISH: run lint, type check and tests (duplicate prevention needs a unit test); manual walkthrough; append a C12 section to docs/BUILD_LOG.md in the hand-off format, including how to schedule the job in deployment; give me a short summary and verify steps.
```

---

## Stage E: Exams

### C13: Exams and hall tickets

```text
You are building chunk C13 (Exams and hall tickets) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions. Use isEligible (C8), getDues and hasClearedDues (C11), exam types (C3). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Create exams, schedule papers, assign invigilators, check eligibility and issue hall tickets.

NEEDS: C8, C11 and C3 passed.

TABLES YOU OWN:
- EXAM(exam_id, ay_id FK, batch_id FK, exam_type_id FK, semester_no, year_no, name, start_date, end_date, status[scheduled/ongoing/marks_entry/published])
- EXAM_SCHEDULE(schedule_id, exam_id FK, offering_id FK, room_id FK nullable, exam_date, start_time, duration_min, max_marks_total (read from assessment components), notes)
- INVIGILATION_DUTY(schedule_id FK, staff_id FK, role)
- HALL_TICKET(ticket_id, exam_id FK, enrollment_id FK, ticket_no UK, is_eligible, block_reason, override_by, override_reason, issued_on)

BUILD:
1. Exam creation for a batch, year and semester; schedule each course offering with date, time, room; clash warnings (same student group, same room, same invigilator).
2. Invigilation roster with a fairness view (duties per faculty); notify assigned faculty.
3. Eligibility run: for each enrolled student compute attendance eligibility (isEligible, with reasons per subject), dues clearance (hasClearedDues, with a setting to block on any due or only on overdue) and any other block (disciplinary hold flag, optional). Show the list with reasons.
4. Hall tickets: generate for eligible students with ticket number, photo, name, roll, subjects with dates and times, instructions; a printable page and PDF; students download from their dashboard. Blocked students are listed; the Principal can override with a reason (audited), and the ticket then shows normally.
5. Seating plan (optional simple version): allocate students to rooms by capacity.
6. Exam calendar views for students and faculty; add exam windows to the calendar events from C7.
7. Permissions and audit.

OUT OF SCOPE: marks and results (C14).

DONE WHEN: an exam is scheduled for one batch with three papers; a student below the attendance threshold and a student with overdue fees are both listed as blocked with the right reasons; hall tickets print for the eligible ones; the Principal overrides one student and a ticket is issued, with the override visible in the audit log.

FINISH: run lint, type check and tests; manual walkthrough; append a C13 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

### C14: Marks, results, exam summary

```text
You are building chunk C14 (Marks, results and exam summary) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions. Use assessment components, grade scale and division rules (C3), exams (C13), the docbook section registry (C6), getAssignmentMarks (C7 Part B, optional). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Enter marks per paper and component, compute results, and produce the two views the college keeps: paper-wise results per year, and the exam summary per year.

COLLEGE FORMATS:
Paper-wise result, per year, per paper: internal total and obtained, council total and obtained, then the combined total and obtained. Which papers belong to which year, and their totals, are defined by the college (from the curriculum), and the admin can change them.
Exam summary, one row per year: year, roll number, date of publication, total marks, obtained marks, percentage, division, remarks; plus whether the exam was attempted, and whether the year's exam was repeated due to a back paper (yes or no).

NEEDS: C13 passed (and C3).

TABLES YOU OWN:
- MARK(mark_id, schedule_id FK, enrollment_id FK, component_id FK (ASSESSMENT_COMPONENT), marks_obtained, is_absent, entered_by FK, verified_by FK, is_locked, entered_on; UK on schedule_id + enrollment_id + component_id)
- RESULT(result_id, exam_id FK, enrollment_id FK, grade_id FK nullable, total_marks, obtained_marks, percentage, sgpa, cgpa, division_id FK nullable, remarks, roll_no (as in that exam), status[pass/fail/withheld/pending], published_on)
- EXAM_ATTEMPT(attempt_id, enrollment_id FK, exam_id FK, attempted boolean, attempt_no, is_repeat boolean, reason (for example back paper), repeated_papers json)
- MARKSHEET(marksheet_id, result_id FK UK, serial_no UK, issued_on)

BUILD:
1. Marks entry: faculty choose an exam paper and see a grid of students by assessment component (internal, council and any others); validate against each component's maximum; absent flag; save drafts; second person verifies; lock. Unlocking needs a permission, a reason and audit. Optional: pull internal marks from assignments or internal exams through service functions.
2. Result computation (service function, idempotent): per paper sum components; pass rule configurable by setting (each component must pass, or only the paper total); per exam total, obtained and percentage; grade from the grade scale; division from division rules; sgpa and cgpa if grade points are used; status pass, fail or withheld (for example dues or discipline hold, with a reason in remarks).
3. Back papers: failed papers recorded so the next attempt (C15) can repeat only those; EXAM_ATTEMPT rows created for each year and exam; the summary shows "repeated due to back paper" yes or no.
4. Publish workflow: Exam Cell computes, HOD checks, Principal approves; on publish set published_on and make results visible to students; withhold selected students.
5. Views: (a) paper-wise result per student per year in the college's format; (b) exam summary per student with exactly the columns above; (c) class result sheet and pass percentage; (d) marksheet printable with a serial number from an editable template.
6. Register two docbook sections through the C6 registry: "Results (paper-wise)" grouped by year and "Exam summary" (one row per year with the columns above and attempted and repeat flags).
7. Student results page showing published results only.
8. Permissions and audit (every mark change is audited with old and new values).

OUT OF SCOPE: re-evaluation and supplementary exams (C15).

DONE WHEN: for one batch and year, marks are entered with internal and council components, verified and locked; results compute correct totals, percentage, division and status; a failed student shows back paper; the exam summary prints with all required columns; after publication the student sees the result; the docbook now prints Results and Exam summary sections that match the paper docbook for the same data.

FINISH: run lint, type check and tests (computation rules need thorough unit tests); manual walkthrough; append a C14 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

### C15: Re-evaluation and supplementary exams

```text
You are building chunk C15 (Re-evaluation and supplementary exams) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions. Use marks, results and attempts (C14) and createInvoiceLine and payments (C11). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Students can apply for re-evaluation of a published mark, and register for supplementary (re-sit) exams, with fees collected through the normal billing flow.

NEEDS: C14 and C11 passed.

TABLES YOU OWN:
- REEVALUATION_REQUEST(request_id, mark_id FK, enrollment_id FK, invoice_id FK nullable, request_type_id master (recount, revaluation, photocopy), reason, old_marks, new_marks, status[applied/paid/under_review/changed/unchanged/rejected], applied_on, reviewed_by, decided_on, decision_note)
- SUPPLEMENTARY_REGISTRATION(reg_id, enrollment_id FK, exam_id FK, schedule_id FK, invoice_id FK nullable, status[registered/paid/appeared/cancelled])
- Settings: reeval.window_days, reeval.fee_head, supplementary.fee_head

BUILD:
1. Re-evaluation: within the application window after publication, the student selects papers and a request type; an invoice line is created with createInvoiceLine for the fee; the request becomes active when paid. The Exam Cell reviews, enters new marks if changed; the system records old and new values, recomputes the result and shows the change in history; the student and Principal are notified; the audit log records the unlock and re-lock.
2. Supplementary: failed students (from back papers in C14) register for the re-sit papers; fee invoice created; hall ticket and eligibility follow C13; marks for the supplementary go in through the C14 grid; the result is recomputed with the new attempt, EXAM_ATTEMPT gets attempt_no incremented and is_repeat set; the exam summary shows the repeat.
3. Screens for students and the Exam Cell, including lists and status filters.
4. Permissions and audit.

DONE WHEN: a student applies for revaluation of one paper, pays through the cash counter, the Exam Cell changes the marks, the result recomputes and both old and new marks are visible; a failed student registers for a supplementary, pays, is given a hall ticket, gets marks entered, and the exam summary shows the repeat.

FINISH: run lint, type check and tests; manual walkthrough; append a C15 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

---
## Stage F: Clinical

### C16: Clinical training

```text
You are building chunk C16 (Clinical training) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions. Use enrollments (C5), STUDENT_HOURS and the docbook hours section (C9), staff (C4). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Plan and record hospital rotations, hours, procedures and evaluation, and feed clinical and internship hours into the student's hours record and docbook. The final year includes clinical areas or internship, where subjects and recommended hours are defined and obtained hours are checked.

NEEDS: C5 and C9 passed.

TABLES YOU OWN:
- HOSPITAL(hospital_id, name, hospital_type_id master (own, affiliated, community centre), address, bed_count, mou_valid_till, contact_person, contact_phone)
- CLINICAL_AREA(area_id, hospital_id FK, name, specialty, student_capacity, is_active)
- CLINICAL_REQUIREMENT(id, programme_id FK, year_no, area_or_internship_name or area_id nullable, component_id master hour_component (clinical or internship), recommended_hours)
- PROCEDURE_MASTER(procedure_id, course_id FK nullable, name, category, required_count)
- CLINICAL_POSTING(posting_id, enrollment_id FK, area_id FK, supervisor_staff_id FK, start_date, end_date, shift, hours_required, hours_completed, status)
- CLINICAL_ATTENDANCE(id, posting_id FK, duty_date, hours, status_id master, marked_by FK)
- PROCEDURE_LOG(log_id, posting_id FK, procedure_id FK, performed_on, level_id master (observed, assisted, performed), patient_ref, verified_by FK, remarks)
- CASE_STUDY(case_id, posting_id FK, work_type_id master, title, submitted_on, marks, evaluator_staff_id FK, file_url)
- CLINICAL_EVALUATION(eval_id, posting_id FK, evaluator_staff_id FK, eval_date, score, max_score, comments)
- INTERNSHIP(internship_id, enrollment_id FK, hospital_id FK, supervisor_staff_id FK, start_date, end_date, stipend, evaluation_score, status)

BUILD:
1. Hospitals, areas and requirements CRUD (requirements define, per programme year, each clinical area or internship with recommended hours; the admin defines them all).
2. Rotation planner: assign students (by section or individually) to areas for date ranges with capacity checks and a clash check against the timetable; supervisors assigned; a calendar-style planner with drag or bulk assign if the UI library allows, otherwise forms.
3. Clinical attendance: clinical instructors mark daily duty hours for the posting; hours_completed rolls up.
4. Procedure log: students record procedures; instructors verify; progress against required_count per procedure and course.
5. Case studies and clinical evaluation entry with scores.
6. Internship records for the final year with hours and evaluation.
7. Hours integration: clinical and internship hours obtained roll into STUDENT_HOURS (component clinical or internship) and show against CLINICAL_REQUIREMENT; fill the docbook "Clinical area and internship" group left by C9 with area, recommended hours, obtained hours and the totals.
8. Student view: my postings, hours, procedure progress. Instructor view: my students today.
9. Reports: hospital MoU expiry warning, students behind on clinical hours, procedure completion.
10. Permissions and audit.

DONE WHEN: a student is posted to a ward for two weeks; the instructor marks duty hours and verifies two procedures; the student's clinical hours and procedure progress show against the requirement; the printed docbook shows the final-year clinical and internship hours with recommended, obtained and totals.

FINISH: run lint, type check and tests; manual walkthrough; append a C16 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

---

## Stage G: Automation

### C17: Biometric (fingerprint)

```text
You are building chunk C17 (Biometric attendance) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions. BEFORE CODING, ask me for: the fingerprint device brand and model (or what the college plans to buy), how the device exports punch logs (push to a server, pull by SDK, USB file export, a vendor cloud API), and whether students also punch. Build against a provider interface so the real device adapter can be added once known. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Staff and students enrol their fingerprint on a device; the system records punches and builds staff attendance and student daily campus attendance from them.

NEEDS: C4 and C8 passed.

TABLES YOU OWN:
- BIOMETRIC_DEVICE(device_id, name, brand, model, serial_no, location, ip_or_endpoint, last_sync_at, is_active)
- BIOMETRIC_PERSON(id, person_type[staff/student], staff_id or student_id, device_user_code, finger_count, consent_given_on, consent_document_url, is_active, UK on device_id + device_user_code)
- BIOMETRIC_TEMPLATE(id, person_id FK, finger_index, template_encrypted, device_id): create this table but leave it disabled and unused by default. Prefer keeping templates only on the device; store them in the system only if explicitly enabled by a setting, always encrypted.
- PUNCH_LOG(punch_id, device_id FK, device_user_code, punched_at, direction[in/out/unknown], raw_payload json, processed boolean, UK on device_id + device_user_code + punched_at)
- STAFF_ATTENDANCE(id, staff_id FK, work_date, in_time, out_time, hours_worked, status_id master (present, absent, late, half_day, on_leave, holiday), source[biometric/manual], remarks, UK on staff_id + work_date)
- STUDENT_DAILY_ATTENDANCE(id, enrollment_id FK, att_date, first_in, last_out, status_id master, source, UK on enrollment_id + att_date)

BUILD:
1. Device registry screen and a device adapter interface: ingestPunches(deviceId, punches[]) and a sync job; implement the adapter that matches the college's device once I tell you the model; until then provide a generic HTTP ingest endpoint with a per-device secret and a CSV import for punch files.
2. Enrolment management: map a staff member or student to a device user code; record consent (date and document) because fingerprints are sensitive personal data; an enrolment list showing who is not yet enrolled; a consent form template to print.
3. Processing job: turn punches into daily attendance. Staff: first punch in, last punch out, hours; settings for shift start, late grace, minimum hours for present and half day; leave integration through isStaffOnLeave and holidays from the calendar. Student: first_in and last_out, present if any punch, status by setting.
4. Manual correction by permitted users with a reason, audited; show the source on every row.
5. Views: staff monthly attendance sheet and summary (days present, absent, late, leave), student daily attendance by section, today's punches, devices not synced for more than a set time.
6. Expose service functions: getStaffAttendance(staffId, month), getStudentDailyPresence(enrollmentId, date). Optionally pre-fill class attendance (C8) as a suggestion only if a setting enables it; never overwrite faculty-entered class attendance.
7. Security and privacy: no raw fingerprint images ever stored; restrict who can see punch data; retention setting; audit.
8. Permissions and audit.

DONE WHEN: punches from the real device (or an imported file for one week) produce correct staff attendance with late and absent days; an approved leave day shows as on leave; a manual correction is audited; students' daily presence shows for the week.

FINISH: run lint, type check and tests (the punch-to-attendance rules need unit tests); manual walkthrough with real or sample punches; append a C17 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

### C18: Attendance sheet reading

```text
You are building chunk C18 (Attendance sheet reading) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions. Use createAttendanceSession and saveAttendanceRecords from C8. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build. Before choosing the reading method, ask me whether I prefer an AI vision API or an open-source computer vision library, and which hosting limits apply.

GOAL: Faculty mark absent students with a cross on a paper sheet; they photograph it, the system reads it, shows the result for confirmation, and then saves the class attendance. Accuracy depends on the sheet, so the system prints the sheet.

THE SHEET: system-generated, A4, header with college name, section, subject, date, period and faculty; a table with one row per student in roll-number order, columns for roll number, name, and an empty box to cross if absent; four corner markers and a QR code that encodes a sheet code (which identifies the section, offering and date). Printing is the standard, because handwriting on arbitrary pages is unreliable.

NEEDS: C8 passed.

TABLES YOU OWN:
- ATTENDANCE_SHEET(sheet_id, sheet_code UK, offering_id FK, section_id FK, sheet_date, period, generated_by, image_url, uploaded_by, uploaded_at, status[generated/uploaded/read/confirmed/rejected], session_id FK nullable, reading_method, notes)
- ATTENDANCE_SHEET_ROW(row_id, sheet_id FK, enrollment_id FK, detected_status[absent/present/unclear], confidence, confirmed_status, changed_by_user boolean)

BUILD:
1. Sheet generator: pick a class (from the timetable or by section, offering and date); produce a printable PDF with the layout above, QR code, corner markers, sheet code, and rows for the enrolled students (mark students on approved leave with an "L" label so faculty know). Allow printing a pack for a whole week.
2. Upload: a phone-friendly upload page (camera or file) for one or several photos; check the QR code, find the corner markers, correct perspective and rotation, locate each row's cross box.
3. Reading: detect whether each box is crossed using the approach we agreed, with a confidence for each row; low confidence rows are marked unclear. Never silently guess: unclear rows must be confirmed by a person.
4. Review screen: the photo on one side, the detected list on the other, with unclear rows highlighted at the top; faculty fix any row and confirm. Only on confirm do the system save attendance through saveAttendanceRecords with attendance_mode sheet, applying the same leave and lock rules as C8. The original photo is kept with the session for audit.
5. Reject path: if the sheet cannot be read (bad photo, missing QR), tell the user why and offer manual entry in the C8 grid.
6. Accuracy tracking: record how many rows the faculty corrected per sheet; a report showing reading accuracy over time and per faculty, to decide whether the process works.
7. Permissions and audit.

DONE WHEN: ten real sheets, photographed with an ordinary phone in normal classroom light, are read; unclear rows are flagged rather than guessed; after faculty confirmation the saved attendance matches what the sheet says; the accuracy report shows the correction rate.

FINISH: run lint, type check and tests (include test images and expected rows); manual walkthrough; append a C18 section to docs/BUILD_LOG.md in the hand-off format, including the chosen reading method and its measured accuracy; give me a short summary and verify steps.
```

---

## Stage H: Support

### C19: Library

```text
You are building chunk C19 (Library) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions. Use createInvoiceLine from C11 for fines. Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Replace the paper library register. Books carry serial (accession) numbers; the library shows how many copies exist, how many are present and how many are issued; the librarian records who took a book and when it was returned.

COLLEGE REGISTER: for each issue the librarian writes the borrower's name, roll number, year, and the dates the book was taken and given back.

NEEDS: C1 and C5 passed.

TABLES YOU OWN:
- BOOK_CATEGORY(category_id, name, is_active)
- BOOK(book_id, category_id FK, course_id FK nullable, isbn, title, author, publisher, edition, publication_year, language, is_active)
- BOOK_COPY(copy_id, book_id FK, accession_no UK, rack_location, status_id master (available, issued, lost, damaged, withdrawn), price, purchased_on)
- LIBRARY_MEMBER(member_id, user_id FK, member_type_id master (student, faculty, staff), student_id or staff_id, max_books, valid_till, status)
- BOOK_ISSUE(issue_id, copy_id FK, member_id FK, issued_on, due_on, returned_on, issued_by FK, return_received_by FK, condition_on_return)
- BOOK_RESERVATION(reservation_id, book_id FK, member_id FK, reserved_on, status)
- LIBRARY_FINE(fine_id, issue_id FK, invoice_line_id nullable, amount, reason_id master (overdue, lost, damaged), status)

BUILD:
1. Catalogue: titles and copies with auto-numbered or typed accession numbers; add many copies at once; barcode or QR label sheet printing for copies.
2. Members: created automatically for students and staff (or on first use); limits per member type from settings.
3. Issue counter for the librarian: type or scan a roll number (name, year and programme appear), scan or type the accession number, issue with due date from settings; return screen: scan the copy, mark return and condition; overdue fine calculated and, if the college charges fines, added to the student's invoice through createInvoiceLine.
4. Counts: per title total copies, available, issued, lost; the title list shows the counts. Search by title, author, accession number, category.
5. Register print: the library register in the college's format (name, roll, year, book, accession number, date taken, date given) filterable by date range and member, with print CSS.
6. Reservations when no copy is available; list of overdue books with a reminder action through the outbox.
7. Student and faculty "my books" page.
8. Permissions and audit.

DONE WHEN: a title with five copies is added; the librarian issues one copy to a student by roll number; the title shows 5 total, 4 available, 1 issued; returning it after the due date adds a fine to the invoice; the register print shows the entry with name, roll, year and both dates.

FINISH: run lint, type check and tests; manual walkthrough; append a C19 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

### C20: Communication, discipline, feedback, events

```text
You are building chunk C20 (Communication, discipline, feedback and events) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions. Use the outbox and templates (C1), shortage lists (C8). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Announcements, a notice board, targeted notifications, warnings, grievances, feedback forms and events.

NEEDS: C1 and C5 passed.

TABLES YOU OWN:
- ANNOUNCEMENT(ann_id, published_by FK, kind_id master (announcement, notice, circular), notice_no UK, title, body, priority, is_pinned, attachment_url, publish_at, expires_at, status[draft/pending_approval/published/expired])
- ANNOUNCEMENT_TARGET(target_id, ann_id FK, target_type[all/programme/batch/section/role/person], target_ref_id)
- NOTIFICATION(notif_id, user_id FK, ann_id FK nullable, title, body, channel[app/sms/email], created_at, read_at)
- DISCIPLINARY_ACTION(action_id, enrollment_id FK, issued_by FK, action_type_id master (warning, fine, suspension), category_id master (attendance, conduct, academic, dress code), description, issued_on, acknowledged_on, status, approved_by)
- GRIEVANCE(grievance_id, raised_by FK nullable when anonymous, assigned_to FK, category_id master (ragging, harassment, academic, hostel, other), description, is_anonymous, status, resolved_on, resolution)
- FEEDBACK_FORM(form_id, ay_id FK, title, form_type_id master, is_anonymous, opens_on, closes_on, target_scope), FEEDBACK_QUESTION(question_id, form_id FK, question_text, answer_type[rating/text/choice], sort_order), FEEDBACK_RESPONSE(response_id, form_id FK, user_id nullable for anonymous, target_type, target_id, submitted_on), FEEDBACK_ANSWER(answer_id, response_id FK, question_id FK, rating, comment)
- EVENT(event_id, title, event_type_id master, event_date, venue, description), EVENT_REGISTRATION(reg_id, event_id FK, user_id FK, attended, certificate_url)

BUILD:
1. Announcements: create with a target (all, a programme, batch, section, role, or named people), attachments, scheduling, expiry, approval by the Principal if required by setting; a target resolver that returns the user ids; in-app notification bell and optional SMS and email through the outbox.
2. Notice board: a page listing current notices (pinned first, filtered by what the viewer is allowed to see); a public display mode for a notice screen; notice numbers sequential per academic year.
3. Warnings and disciplinary actions: create against an enrollment manually or from the attendance shortage list (select students, choose a template, issue in bulk); approval chain (faculty or coordinator raises, HOD and Principal approve); notify the student and guardian; student acknowledges; full history on the student profile; optional hold flag that C13 and C14 can read.
4. Grievances: raise (named or anonymous), assign to a committee member, track status; strict access (anonymous reporters never revealed to anyone); a confidential committee view.
5. Feedback: build forms with unlimited questions; target faculty, courses, hospitals, hostel or library; anonymous option (no link between response and user); results dashboard with averages, comments and trends; faculty see only their own aggregated results.
6. Events: create events (CNE, seminar, workshop, sports), registration, attendance, certificate upload or generation.
7. Permissions and audit.

DONE WHEN: a notice reaches only the chosen batch and is hidden from others; a warning issued from the shortage list is approved, notified and appears in the student history; an anonymous feedback form returns aggregated results without revealing respondents; an anonymous grievance is visible to the committee without a name.

FINISH: run lint, type check and tests (targeting and anonymity need unit tests); manual walkthrough; append a C20 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

### C21: Hostel, transport, assets, payroll

```text
You are building chunk C21 (Hostel, transport, assets and payroll) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions. Use ENROLLMENT.is_hosteller (C5), createInvoiceLine (C11), staff and leave (C4) and staff attendance (C17 if built). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Campus services and staff payroll. Hostel and transport charges flow through the normal fee billing, never a separate bill.

NEEDS: C5 and C11 passed (C4; C17 optional for payroll).

TABLES YOU OWN:
- HOSTEL(hostel_id, name, gender_type_id master, warden_staff_id FK, capacity, is_active), HOSTEL_ROOM(room_id, hostel_id FK, room_no, floor, beds), HOSTEL_ALLOCATION(allocation_id, student_id FK, room_id FK, from_date, to_date, status), OUTPASS(outpass_id, allocation_id FK, out_time, expected_in, actual_in, reason, approved_by, status)
- TRANSPORT_ROUTE(route_id, name, vehicle_no, driver_name, driver_phone, is_active), TRANSPORT_ALLOCATION(id, student_id FK, route_id FK, stop_name, from_date, to_date)
- ASSET_CATEGORY(category_id, name), ASSET(asset_id, category_id FK, room_id FK nullable, name, asset_tag UK, purchase_date, cost, status), MAINTENANCE_REQUEST(request_id, asset_id FK, raised_by FK, issue, status, resolved_on, cost)
- PAYROLL(payroll_id, staff_id FK, pay_month, basic, allowances, deductions, leave_without_pay_days, net_pay, status, paid_on), PAYROLL_COMPONENT(id, name, type[earning/deduction], is_percent, value, is_active) so the college defines its own components

BUILD:
1. Hostel: hostels, rooms and beds CRUD; allocate only students whose ENROLLMENT.is_hosteller is true (block otherwise with a message); vacancy view; change room with history; vacate at year end.
2. Hostel fee: not a new bill. The hostel fee is a hostel-only FEE_HEAD from C10 that C11 already adds when is_hosteller is true; show the amount here for reference and flag any hosteller without an allocation and any allocation without the hosteller flag.
3. Outpass: student requests, warden approves, return time recorded, late return flagged, notification to the guardian through the outbox.
4. Transport: routes, stops, allocation with a transport fee head from C10 if the college charges; a route list for drivers.
5. Assets: register with tags, assign to rooms, maintenance requests and status, list by room and category.
6. Payroll: define payroll components; generate monthly payroll per staff from the basic pay and components, with leave without pay days taken from C4 leave and, if available, staff attendance from C17; review, approve and mark paid; payslip print; monthly payroll register. Never edit a paid payroll; corrections are adjustments in the next month.
7. Permissions and audit.

DONE WHEN: a hosteller is allocated a bed and a non-hosteller is blocked; an outpass is requested, approved and returned late and flagged; a month's payroll is generated for three staff with one having leave without pay, approved and a payslip printed.

FINISH: run lint, type check and tests (payroll maths); manual walkthrough; append a C21 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

### C22: Placement, training, alumni, inspections

```text
You are building chunk C22 (Placement, training, alumni and inspections) of the Nursing College ERP in the existing Next.js repo.

SESSION START: Read docs/PROJECT_CONTEXT.md and docs/BUILD_LOG.md and inspect the repo; follow its conventions. Use results (C14), hours and clinical data (C9, C16), staff qualifications (C4). Do not rebuild what the log says exists. Reply with a short plan and assumptions, then build.

GOAL: Placement and training for students, an alumni record, and ready-to-print inspection reports for the council and university.

NEEDS: C5 and C14 passed (C16 for the inspection pack).

TABLES YOU OWN:
- RECRUITER(recruiter_id, name, recruiter_type_id master, contact_person, phone, email, mou_on)
- PLACEMENT_DRIVE(drive_id, recruiter_id FK, ay_id FK, job_role, location, salary_range, programme_id FK, min_percentage, drive_date, last_date, status), PLACEMENT_ROUND(round_id, drive_id FK, round_no, round_type_id master, round_date), PLACEMENT_APPLICATION(application_id, drive_id FK, student_id FK, resume_url, status, applied_on), ROUND_RESULT(id, round_id FK, application_id FK, result, remarks), PLACEMENT_OFFER(offer_id, application_id FK UK, designation, ctc, joining_date, offer_letter_url, accepted)
- TRAINING_PROGRAM(program_id, title, provider, hours, fee, start_date, end_date), TRAINING_ENROLLMENT(id, program_id FK, student_id FK, attendance_pct, result, certificate_no)
- ALUMNI(alumni_id, student_id FK UK, graduation_year, current_employer, designation, location, contact, is_verified)
- INSPECTION(inspection_id, body_id master (INC, State Nursing Council, University), inspection_date, outcome, report_url), INSPECTION_FINDING(finding_id, inspection_id FK, area, observation, action_taken, status, due_date)

BUILD:
1. Recruiters and drives with eligibility (programme, minimum percentage from results); students see only drives they qualify for; apply with resume; rounds and results; offers recorded; placement statistics by batch and recruiter.
2. Training programmes (NCLEX, IELTS, OET, BLS, ACLS, soft skills and any the admin adds): enrol students, attendance, results, certificates; a fee through createInvoiceLine if charged.
3. Alumni: records created when a batch graduates (C23 rollover calls createAlumni); alumni update their own details; search by year, employer and location.
4. Inspections: record visits and findings, assign actions with due dates, track status.
5. Inspection pack: one screen that generates the reports the council and university ask for: faculty list with qualifications and experience; student strength per programme, batch and category; attendance summary; clinical hours per student against requirement; hospital MoU list with validity; results and pass percentage. Print and export to CSV.
6. Permissions and audit.

DONE WHEN: a drive limited to students above 60 percent shows only to those students; an application moves through two rounds to an offer; a training enrolment gives a certificate number; the inspection pack prints with correct counts that match the underlying data.

FINISH: run lint, type check and tests; manual walkthrough; append a C22 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary and verify steps.
```

---

## Stage I: Finish

### C23: Dashboards, import, print formats, year-end, backup, go-live

```text
You are building chunk C23 (Finish) of the Nursing College ERP in the existing Next.js repo. It is large; build it in the order below and commit after each step. If context runs short, stop after a step, log it, and I will start a new session to continue.

SESSION START: Read docs/PROJECT_CONTEXT.md, docs/BUILD_LOG.md and docs/SHARED_TABLES.md and inspect the repo; follow its conventions. You will use functions exported by all earlier chunks; read their sections in BUILD_LOG.md first. Reply with a short plan and assumptions, then build.

NEEDS: all other chunks passed (those marked as skipped in BUILD_LOG.md can be left out).

STEP 1: ROLE DASHBOARDS
Principal: absentees today, attendance shortage count, fee dues and collection, pending approvals (leave, concessions, warnings, results), upcoming exams, staff on leave today, uncovered classes. Accountant: today's collection by mode, overdue list, upcoming dues. Faculty: today's classes, attendance not yet taken, pending marks entry, assignments to grade, my leave balance. Student: today's timetable, attendance by subject and total, hours against recommended, fee dues, leave balance, notices, results. Exam Cell: exams in progress, marks entry progress, results awaiting approval. Librarian and Warden: their daily lists. Dashboards are configurable per role by the Super Admin (which cards show) if the framework allows, otherwise fixed per role with the permission checks.

STEP 2: REPORTS HUB
One page listing all reports by module with filters and export to CSV and PDF; reuse existing report functions.

STEP 3: BULK IMPORT
CSV and Excel import with downloadable templates for students (full docbook biodata and previous studies), guardians, staff, books and copies, opening balances of leave, hours and marks for old years. Each import: upload, validate, show errors per row, dry run, then commit in a transaction; masters referenced by label are matched or reported (option to create missing masters); audit and an import history with the ability to download the error file. Imported students get enrollments for the right years so old docbook data fits.

STEP 4: EDITABLE PRINT FORMATS
Templates stored in the database with placeholders and a preview for: receipt, docbook sections, marksheet, hall ticket, ID card, certificates, payslip. The Super Admin edits layout text, logo, signature blocks, and which columns appear, without code changes. Provide ID card generation with photo and QR (student or staff), batch print.

STEP 5: YEAR-END ROLLOVER WIZARD
A guided process: (1) check all exams published and supplementary done; (2) list pending dues and decide carry forward, waive or hold; (3) propose promote, detain or drop for each enrollment from attendance, hours and results, editable by the Principal with reasons; (4) create the next academic year (copy fee structures, offerings, timetable skeletons on request); (5) create next-year enrollments for promoted students (new roll numbers if needed, leave balances through createLeaveBalances, fee plan through C11), keep detained students in the same year; (6) graduate the final batch: verify clinical and internship hours and final results, set the student status to passed out, create alumni records through createAlumni, issue certificates; (7) lock the old year (atte
ndance, marks, fees read only); everything has a preview and a confirm, runs in a transaction per step, and can be resumed. Nothing is deleted.

STEP 6: BACKUP, SECURITY AND PERFORMANCE
Scripted daily database backup and a tested restore procedure written in docs/OPERATIONS.md; file storage backup; security review: permission check on every route and server action (write an automated check that lists routes without a permission guard), PII masking, rate limits, session settings, dependency audit, secrets handling; add database indexes on enrollment_id, offering_id, dates and status columns used in reports and check slow queries on realistic data volume; error logging and health check endpoint.

STEP 7: HANDOVER
User guides per role (short, with screenshots or step lists), a go-live checklist, a data migration checklist, and a list of settings and masters the college must review before opening.

DONE WHEN: old records for a sample of students are imported and the printed docbooks match the paper ones; each role sees its own dashboard; a receipt format is edited without code and the new format prints; the rollover wizard promotes a test batch, detains one student and graduates a final batch into alumni; a restore from backup works on a clean machine; the route-guard check reports no unguarded routes.

FINISH: run lint, type check and tests; manual walkthrough of each Done-when item; append a C23 section to docs/BUILD_LOG.md in the hand-off format; give me a short summary, the list of remaining known gaps, and the verification steps.
```