# Nursing College ERP — Human + AI Execution Roadmap (Start → Done)

> **Companion to:** `PROJECT_PLAN.md` (the technical spec for Modules 1–11 / 95 tables).
> This file is the *working agreement*: the ordered steps, **who does what** (**You = Human**, **Me = OpenCode/AI**), the decisions you must approve, and the acceptance checks for every part. We work **one Part per session**, top to bottom, until launch.

---

## 1. Status Snapshot (where we are right now)

| Item | Status | Notes |
| :--- | :--- | :--- |
| MySQL 8 schema (Modules 1–11) | **DONE** | 95 tables, 149 FKs, InnoDB/utf8mb4, FK checks enabled. |
| Live DB verification | **DONE** | Ran end-to-end on `/usr/local/mysql` v26.7.0; smoke-tested circular FK + cross-module spine. |
| DB users | **DONE** | `erp_migrator` (DDL+DML) and `erp_app` (DML only). Passwords live in your secret store / `.env.local` — **not** in this repo. |
| Decisions D1–D12 | **LOCKED** | Defaults accepted; **D10 = AWS (EC2 + Docker, S3 uploads)**. |
| Next.js app | **DONE** | Next.js 16.3.2 + React 19 + Tailwind v4 + Drizzle/`mysql2`, scaffolded in `ERP/`. |
| Part 0 foundation | **DONE (pending your UAT)** | `lint` + `build` green; `/api/health` reads MySQL as `erp_app` (95 tables); shell + dashboard live. |
| Part 1 (Module 1) | **DONE (pending your UAT)** | Login/logout, signed-cookie sessions, RBAC (`requirePermission`), audit log, and Core screens (institution, departments, programmes, academic-years, users, roles, audit-log). |
| Part 2 (Module 3) | **DONE (pending your UAT)** | Staff directory, faculty profiles + qualifications, department-head backfill, staff attendance, leave approval, payroll. Granular RBAC verified. |
| Admin dashboard | **DONE** | Rebuilt from `nursing_college_admin_dashboard.html` (scoped CSS module, same layout/palette). All figures live from the DB with honest empty states — no sample data. Year selector + refresh wired. |
| Modules 1–11 UI/API | **TODO** | Parts 3–11. |
| Portals, exports, deploy | **TODO** | Part 12. |

Legend for task boxes: `[ ]` todo · `[~]` in progress · `[x]` done.

---

## 2. How We Work Together

**Session model**
- One **Part per fresh OpenCode session** (keeps context small, cache-friendly, cheaper).
- At the start of a session I run: "Read `PROJECT_PLAN.md` + `ROADMAP.md`, implement ONLY Part N, verify, stop."
- I read `node_modules/next/dist/docs/` before writing any App Router / Route Handler / caching / middleware code (per `AGENTS.md`).

**Division of labour (applies to every Part)**
- **Me (AI):** write code, SQL, migrations, components, server actions, route handlers, validation, tests, and docs; run `build`/`lint`/`typecheck`; inspect the DB schema; produce diffs; run safe read-only or dev commands.
- **You (Human):** make product/UX decisions, approve schema-affecting or destructive changes, provide third-party credentials (S3, SMS, SMTP, domain), supply real content (logos, fee amounts, programmes, staff data), do manual UAT, and own final deployment/approval.
- **Neither of us** commits secrets. Secrets go in `.env.local` (git-ignored). I never log passwords.

**Per-Part loop**
1. I confirm the Part's scope and any decisions needed.
2. I implement code + migrations + helpers.
3. I run `npm run lint`, `npm run build`, and any Part-specific checks; fix until green.
4. **You review** against the Part's acceptance checklist and click through the UI.
5. I commit only when you say so (small, focused commits with clear messages).
6. We mark the Part **DONE** and move to the next.

**Kickoff prompt template (paste in a new session)**
```text
Read @PROJECT_PLAN.md and @ROADMAP.md, then implement ONLY Part <N>.
Inspect existing files and the MySQL schema in database/ first
(and node_modules/next/dist/docs/ for Next.js APIs).
Run lint + build + the Part <N> acceptance checks, fix until green, then stop and summarize.
```

---

## 3. Decisions To Lock Before Part 0

Reply "**defaults**" to accept all, or tell me which to change. I will not scaffold until these are locked.

| # | Decision | Recommended default | Your call |
| :- | :--- | :--- | :--- |
| D1 | App location | New Next.js app **inside `ERP/`** (sibling to `database/`) — root repo is a different project (`sdh`). | |
| D2 | Framework/runtime | **Next.js 16.3.2 (App Router) + React 19 + TypeScript**, pinned to match tested versions. | |
| D3 | ORM / DB driver | **Drizzle ORM + `mysql2`**, introspected from the live schema (`drizzle-kit pull`). | |
| D4 | Auth | **Custom session** (bcrypt/argon2 + HTTP-only signed cookie) mapped to `USER_ACCOUNT`/`ROLE`/`PERMISSION`. (Auth.js credentials is the alternative.) | |
| D5 | UI | **Tailwind CSS v4 + shadcn/ui + lucide-react**, responsive sidebar shell. | |
| D6 | Validation/forms | **Zod** + **react-hook-form**. | |
| D7 | File storage | **Local `uploads/`** for dev; **AWS S3** for prod (office uses AWS) behind one storage abstraction. | ✔ S3 (AWS) |
| D8 | PDF / Excel | PDF: server-side render (`@react-pdf` or headless) for receipts, hall tickets, marksheets, certificates, payslips. Excel: `xlsx`. | |
| D9 | Notifications (SMS/email) | **Email via nodemailer** now; SMS gateway stubbed behind an interface. | |
| D10 | Deployment target | **AWS (office-managed)** — plan for **EC2 + Docker + nginx + HTTPS**; prod MySQL on **RDS** (or the same EC2), uploads on **S3**, cron on the EC2 host (or EventBridge). Exact AWS services confirmed at Part 12. | ✔ AWS (EC2/Docker) |
| D11 | Timezone / locale | **Asia/Kolkata**, currency **INR**, date `DD-MM-YYYY`. | |
| D12 | Branding | App name + logo + primary color (can supply later; placeholder now). | |

---

## 4. The Plan — Part by Part (You vs Me)

Each Part lists **What I do**, **What you do**, **Done-when**, and a **Kickoff** line. Parts map 1:1 to `PROJECT_PLAN.md`.

---

### Part 0 — Scaffold, DB Access, Core Shell  `[x]`
**Goal:** Next.js app running in `ERP/`, connected to MySQL as `erp_app`, with a UI shell and green build.

> **Status:** DONE — scaffolded (Next 16.3.2), Drizzle introspected 95 tables into `src/db/schema.ts`, singleton pool + `withTransaction`, env validation, `/api/health` (returns `ok` / 95 tables), responsive shell + dashboard. `lint` + `build` green. Awaiting your quick browser UAT before Part 1.

**Me (AI)**
- [ ] Scaffold App Router app in `ERP/` (pin `next@16.3.2`, `react@19.2.8`), TypeScript, Tailwind v4, ESLint.
- [ ] Read `node_modules/next/dist/docs/` and record any breaking-change notes for later Parts.
- [ ] Add deps: `mysql2`, `drizzle-orm`, `drizzle-kit`, `zod`, `bcryptjs`, `react-hook-form`, `@hookform/resolvers`, `lucide-react`, shadcn init.
- [ ] `drizzle-kit pull` → typed schema; singleton `mysql2` pool; `withTransaction()` helper; `db` module.
- [ ] `.env.example` (no secrets) + env validation at startup; wire `.env.local` to `erp_app`.
- [ ] Health route (`/api/health`) that reads a table; base layout shell (sidebar, topbar, breadcrumbs, toaster).
- [ ] `npm run lint` + `npm run build` green.

**You (Human)**
- [ ] Confirm decisions D1–D12 (Section 3).
- [ ] Confirm `erp_app` credentials in `.env.local` (already created) and that local MySQL is running.
- [ ] Review the empty shell + health page in the browser.

**Done-when:** `npm run build` passes; `/api/health` returns OK reading MySQL through `erp_app`; shell renders on desktop + mobile.

**Kickoff:** `Implement Part 0 only from ROADMAP.md.`

---

### Part 1 — Auth, RBAC, Audit Log, Institution Core (Module 1)  `[x]`
**Goal:** Real login, roles/permissions enforced everywhere, and master-data admin screens.

**Me (AI)**
- [ ] Idempotent seed: `ROLE`s, `PERMISSION` codes (`module:action`), `ROLE_PERMISSION`, `INSTITUTION`, bootstrap admin `USER_ACCOUNT`.
- [ ] Password hashing, login/logout, signed HTTP-only session cookie, `status` gate, `last_login`.
- [ ] Guards: `getCurrentUser`, `requireAuth`, `requirePermission('module:action')`.
- [ ] `recordAudit(...)` service + before/after JSON snapshots.
- [ ] Screens: Institution profile, Departments, Programmes, Academic Years (single `is_current`), Users/Role-Permission matrix, filterable Audit Log.
- [ ] Lint + build green; unauthorized=403, unauthenticated=redirect.

**You (Human)**
- [ ] Decide bootstrap admin username/password (or accept generated one from `.env`).
- [ ] Confirm the permission code list (I'll propose `<module>:<action>` for all 11 modules).
- [ ] UAT: log in as Admin, create/edit masters, confirm audit rows appear; try a forbidden route and confirm 403.

**Done-when:** All Module 1 CRUD works with RBAC + audit; checklist in `PROJECT_PLAN.md` Part 1 passes.

**Kickoff:** `Implement Part 1 only.`

---

### Part 2 — Staff, Faculty, Attendance, Leave, Payroll (Module 3)  `[x]`
**Goal:** Staff directory + faculty profiles + attendance/leave/payroll.

**Me (AI)**
- [ ] Masters: Designations, Leave Types.
- [ ] Staff CRUD + optional linked login; Faculty Profile + multi-row Qualifications editor.
- [ ] Backfill Department `head_staff_id` selector.
- [ ] Staff attendance grid + monthly summary; leave request/approval with yearly quota check.
- [ ] Monthly payroll run + printable payslip; audited.

**You (Human)**
- [ ] Provide a few sample employee records + real designation/leave-type lists (or approve seeds).
- [ ] Confirm salary component model (basic/allowances/deductions) and payslip layout.
- [ ] UAT: create staff with login, approve leave, run payroll, print payslip.

**Done-when:** Staff/faculty/attendance/leave/payroll work; `head_staff_id` assignable; build green.

**Kickoff:** `Implement Part 2 only.`

---

### Part 3 — Admissions, Students, Batches, Enrollment (Module 2)  `[ ]`
**Goal:** Application → Student → Enrollment spine, plus promotion engine and certificates.

**Me (AI)**
- [ ] Batches/Sections CRUD (capacity checks).
- [ ] Admissions pipeline + document upload/verify; transactional **Admit Student** (creates `STUDENT` + login + first `ENROLLMENT`).
- [ ] Student profile: guardians (one primary), documents, health records.
- [ ] Promotion/Detention engine (new-year rows, history preserved).
- [ ] Certificates (bonafide/TC/conduct/migration) PDF; Alumni conversion.

**You (Human)**
- [ ] Confirm admission flow steps and required documents per programme.
- [ ] Supply certificate templates/letterhead + numbering scheme.
- [ ] UAT: admit a test applicant end-to-end; promote a batch; issue a certificate PDF.

**Done-when:** Atomic admit works; promotion preserves history; certificate PDFs generated; build green.

**Kickoff:** `Implement Part 3 only.`

---

### Part 4 — Academics, Curriculum, Offerings, Timetable (Module 4)  `[ ]`
**Goal:** Courses, curriculum, offerings, timetable with clash detection, syllabus/material, calendar.

**Me (AI)**
- [ ] Course + Syllabus Units CRUD; Curriculum builder (per programme/year/semester, marks rules).
- [ ] Course Offerings + `OFFERING_FACULTY` (role: theory/practical/clinical).
- [ ] Lesson Plans, Study Material upload.
- [ ] Rooms; weekly Timetable builder with **room/staff/section clash detection**; substitutions; calendar.
- [ ] Faculty-scoped timetable view.

**You (Human)**
- [ ] Provide programme→course mapping or approve a starter curriculum.
- [ ] Confirm slot times (periods/day) and clash rules.
- [ ] UAT: build a timetable, attempt a deliberate double-booking (must be rejected).

**Done-when:** Clash detection works; faculty see only their offerings; build green.

**Kickoff:** `Implement Part 4 only.`

---

### Part 5 — Attendance & Eligibility Rollups (Module 5)  `[ ]`
**Goal:** Fast attendance marking + accurate subject/total percentages + leave + shortage reports.

**Me (AI)**
- [ ] Session + marking grid (default present; absent/leave/on-duty + remarks); lock sessions.
- [ ] Student leave requests + approval.
- [ ] Transactional rollup into `ATTENDANCE_SUMMARY` (recompute on save/leave change; configurable on-duty rule).
- [ ] Student subject/total view; faculty/Principal shortage report; audit on locked-session edits.

**You (Human)**
- [ ] Confirm the minimum-attendance policy (e.g., 75%) and whether "on duty" counts.
- [ ] UAT: mark a session, watch summary change; edit a locked session and confirm audit entry.

**Done-when:** Saving updates percentages immediately; locked edits audited; build green.

**Kickoff:** `Implement Part 5 only.`

---

### Part 6 — Fees, Scholarships, Invoices, Payments (Module 9)  `[ ]`
**Goal:** One billing flow for everything; invoices, receipts, refunds, fines.

**Me (AI)**
- [ ] Fee Heads, Structures + installment items, Late-fee rules.
- [ ] Scholarships/Concessions (approval + audit).
- [ ] Bulk invoice generator; reusable `addChargeToStudentInvoice()`; `hasPendingDues()`.
- [ ] Payments (cash/UPI/card/netbanking/DD) → status transitions → numbered receipts (PDF); refunds; audits.

**You (Human)**
- [ ] Provide real fee amounts per programme/year/installment and fine rules.
- [ ] Confirm invoice/receipt numbering format + receipt layout.
- [ ] UAT: generate invoices for a batch, take partial + full payment, print receipt, process a refund.

**Done-when:** Status math correct; unique receipts; billing helpers exported for Parts 7 & 10; build green.

**Kickoff:** `Implement Part 6 only.`

---

### Part 7 — Exams, Hall Tickets, Marks, Results, Re-eval (Module 6)  `[ ]`
**Goal:** Exams → hall tickets (eligibility) → marks → results/marksheets → re-eval.

**Me (AI)**
- [ ] Exam Types + Grade Scale; Exam + Schedules + Invigilation (clash checks).
- [ ] Hall ticket engine (attendance + dues gating, `block_reason`), printable PDF.
- [ ] Marks grid (lock), Result calculator (pass/fail/withheld, SGPA/CGPA), Marksheet PDF.
- [ ] Locked-marks enforcement via Re-evaluation (old/new marks, fee invoice, recompute, audit); Supplementary registration + invoice.

**You (Human)**
- [ ] Confirm grading/weightage rules and marksheet format.
- [ ] UAT: block a ticket for dues/shortage with reason; attempt direct edit of locked marks (must be rejected); run re-eval.

**Done-when:** Eligibility gating, locked-marks rule, and re-eval recompute all work; build green.

**Kickoff:** `Implement Part 7 only.`

---

### Part 8 — Assignments & Submissions (Module 7)  `[ ]`
**Goal:** Faculty set work; students submit; faculty grade.

**Me (AI)**
- [ ] Assignment builder per offering (type, due date, max marks, attachment).
- [ ] Submission upload with auto `late` flag; grading (marks/feedback/status); internal-assessment CSV summary.

**You (Human)**
- [ ] Confirm upload limits/file types.
- [ ] UAT: submit before and after due date; grade and view feedback as student.

**Done-when:** Late detection + grading + feedback work; build green.

**Kickoff:** `Implement Part 8 only.`

---

### Part 9 — Clinical Training & Digital Logbook (Module 8)  `[ ]`
**Goal:** Hospital rotations, hours, procedure logbook, evaluations — the nursing core.

**Me (AI)**
- [ ] Hospitals (MoU expiry alert) + Clinical Areas (capacity) + Procedure Master (`required_count`).
- [ ] Postings with supervisor filter (`is_clinical_instructor`), capacity + health-clearance warnings, hours tracking.
- [ ] Daily clinical attendance; procedure log with instructor verification; completed-vs-required matrix; case studies + evaluations.

**You (Human)**
- [ ] Provide affiliated hospitals, areas, and procedure lists with required counts.
- [ ] Confirm health-clearance requirement rules.
- [ ] UAT: assign postings, log/verify procedures, see progress matrix, enter evaluation.

**Done-when:** Logbook progress vs required is accurate; supervisors verify; build green.

**Kickoff:** `Implement Part 9 only.`

---

### Part 10 — Library (Module 10)  `[ ]`
**Goal:** Catalog, circulation, reservations, fines into the central billing flow.

**Me (AI)**
- [ ] Categories/Books/Copies (`accession_no`, status); reading-list link to courses.
- [ ] Members; issue/return with `max_books` + atomic copy status; reservations queue.
- [ ] Overdue/lost/damaged fines → `INVOICE`/`INVOICE_LINE` via the Part 6 helper.

**You (Human)**
- [ ] Confirm loan period, `max_books` per role, fine-per-day.
- [ ] UAT: issue beyond limit (blocked); return overdue → fine invoice created.

**Done-when:** Limit enforced; fines billed centrally; build green.

**Kickoff:** `Implement Part 10 only.`

---

### Part 11 — Communication, Discipline, Grievance, Feedback, Events (Module 11)  `[ ]`
**Goal:** Targeted notices, warnings, anonymous grievances/feedback, events.

**Me (AI)**
- [ ] Announcements + multi-target rules + notification fan-out (app/email) + unread badge/read tracking.
- [ ] Disciplinary actions (optional fine invoice); Grievance portal (anonymous + assignment + resolution).
- [ ] Feedback forms/questions/responses + anonymous-safe storage + analytics; Events + registrations/certificates.

**You (Human)**
- [ ] Confirm targeting rules, escalation/committee roles, and anonymity guarantees.
- [ ] UAT: targeted notice reaches only intended group; anonymous feedback hides identity in admin views.

**Done-when:** Targeting + anonymity + notifications work; build green.

**Kickoff:** `Implement Part 11 only.`

---

### Part 12 — Portals, Council Exports, Security Hardening, Deploy  `[ ]`
**Goal:** Role dashboards, inspection reports, security pass, production launch.

**Me (AI)**
- [ ] Role-tailored dashboards (Admin/Principal, Faculty/Clinical, Student, Accountant/Librarian).
- [ ] Council/university export reports (faculty roster, hospital MoUs + procedure matrix, attendance/result ledgers, audit trail) as CSV/PDF.
- [ ] IDOR/RBAC audit on **every** action/route; pagination + index review; empty/error states; clean build.
- [ ] Production prep: env validation, `mysqldump` backup script/cron, `next start`/Docker, HTTPS checklist.

**You (Human)**
- [ ] Choose deployment target (D10) and provide domain + server/host access + prod DB credentials.
- [ ] Provide real branding/assets and sign-off on dashboards + report formats.
- [ ] Run the IDOR test matrix with me (Student cannot read another student's records).
- [ ] Approve go-live.

**Done-when:** `npm run build` clean; all 11 modules work end-to-end against MySQL; IDOR tests 403/404; deployed and smoke-tested in prod.

**Kickoff:** `Implement Part 12 only.`

---

## 5. Cross-Cutting Standards (I uphold these every Part)

- **DB access:** all writes through the singleton pool; multi-step mutations in `withTransaction`.
- **Validation:** every input validated with Zod on the server (never trust the client).
- **AuthZ:** every Page/Server Action/Route Handler calls `requireAuth` + `requirePermission`; ownership checks for student-owned data.
- **Audit:** sensitive changes (marks, fees, attendance, payroll, concessions) write `AUDIT_LOG` with before/after.
- **Types:** no `any` in new code; Drizzle-inferred types end-to-end.
- **Quality gate:** `npm run lint` + `npm run build` must pass before a Part is declared done.
- **Tests:** unit tests for money/marks/attendance math; integration checks for the Part's acceptance list.
- **Secrets:** `.env.local` only; `.env.example` kept current; no secrets in git or logs.
- **Migrations:** schema changes go through `database/` + Drizzle; never hand-edit prod DB.

---

## 6. What I Need From You (standing checklist)

- [ ] Lock decisions D1–D12 (Section 3) — or reply "defaults".
- [ ] Confirm local MySQL running + `erp_app` creds in `.env.local`.
- [ ] Real data/content when a Part needs it (programmes, fees, staff, hospitals, grading rules, templates, branding).
- [ ] Third-party accounts when needed (S3/R2, SMTP, SMS, domain).
- [ ] Approve schema-affecting/destructive changes before I run them.
- [ ] Do UAT + sign off each Part.
- [ ] Approve each git commit and the final deployment.

---

## 7. Milestones

| Milestone | Reached when | Parts |
| :--- | :--- | :--- |
| **M0 — Foundation** | App runs, DB connected, auth works | 0–1 |
| **M1 — People** | Staff + Students + Enrollment live | 2–3 |
| **M2 — Teaching** | Courses, timetable, attendance, exams | 4–7 |
| **M3 — Nursing & Support** | Clinical, assignments, library | 8–10 |
| **M4 — Engagement** | Communication/grievance/feedback/events | 11 |
| **M5 — Production** | Dashboards, exports, security, deployed | 12 |

---

## 8. Definition of Done (whole system)

- [ ] All 95 tables used by working screens; zero Module 12/13 leakage.
- [ ] Every module passes its `PROJECT_PLAN.md` acceptance checklist.
- [ ] Auth + RBAC enforced; IDOR tests fail safely (403/404).
- [ ] Sensitive changes audited; money/marks/attendance math tested.
- [ ] `npm run lint` + `npm run build` clean; no TypeScript errors.
- [ ] Council/university inspection exports produce valid CSV/PDF.
- [ ] Backups + env validation + HTTPS in place.
- [ ] You sign off go-live.

---

## 9. Risks & Open Items

- **Version drift:** Next.js 16 has breaking changes — I always consult `node_modules/next/dist/docs/` before coding.
- **Two MySQL installs** (`/usr/local/mysql` vs XAMPP): only one may bind `:3306` — we use `/usr/local/mysql`.
- **Scope creep:** Modules 12 & 13 are out of scope; new requests should be logged, not absorbed mid-Part.
- **Prod file uploads:** local `uploads/` is dev-only; prod uses **AWS S3** (ties to D7/D10).
- **Cron features** (fee reminders, MoU expiry, backups): run as **system cron on the AWS EC2 host** (or EventBridge) — no Vercel scheduler needed.

---

## 10. Immediate Next Action

1. ~~You: reply **"defaults"** (or list changes) to lock Section 3.~~ **Done — locked (D10 = AWS).**
2. ~~Me: start **Part 0**.~~ **Done — app runs, DB connected, build green.**
3. ~~Me: start **Part 1**.~~ **Done — auth/RBAC/audit + Core screens live (verified).**
4. ~~Me: start **Part 2**.~~ **Done — staff/faculty/attendance/leave/payroll live; 6 departments, 7 designations, 5 leave types seeded.**
5. **You now:** run `npm run dev`, sign in as `admin`, open **Staff & Faculty** → add a staff member (try one with a login + qualifications), mark attendance for today, record + approve leave, and run payroll for the current month. Then say **"go"** for **Part 3** (Admissions, Students, Batches & Enrollment — the enrollment spine).
