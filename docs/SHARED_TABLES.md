# Shared Tables — FROZEN Contract

> **Status: FROZEN for parallel tracks (updated in C3, 2026-12-05).**
>
> Source of truth: live MySQL 8 DDL (`database/01..17_*.sql`) + Drizzle schema (`src/db/schema.ts`).
>
> Only the owning chunk writes to its tables. Other chunks MUST read via exported service functions and may change shared tables **only via additive migration** recorded in [BUILD_LOG.md](file:///Users/mirafaquealli/Documents/Programming/ERP/docs/BUILD_LOG.md).

---

## 1. USER_ACCOUNT (`user_account`) — Owned by C0/C1 [FROZEN]

| Column | Type | Constraint / Default | Origin |
| :-- | :-- | :-- | :-- |
| `user_id` | `INT UNSIGNED` | PK, `AUTO_INCREMENT` | `01_core_access.sql` |
| `username` | `VARCHAR(100)` | `NOT NULL`, `UNIQUE` | `01_core_access.sql` |
| `email` | `VARCHAR(255)` | `NULL`, `UNIQUE` | `01_core_access.sql` |
| `phone` | `VARCHAR(20)` | `NULL` | `01_core_access.sql` |
| `password_hash` | `VARCHAR(255)` | `NOT NULL` | `01_core_access.sql` |
| `status` | `VARCHAR(30)` | `NOT NULL DEFAULT 'active'` | `01_core_access.sql` |
| `must_change_password` | `TINYINT(1)` | `NOT NULL DEFAULT 0` | `14_user_must_change_password.sql` |
| `last_login` | `DATETIME` | `NULL` | `01_core_access.sql` |
| `password_reset_token` | `VARCHAR(255)` | `NULL`, `KEY` | `15_c1_platform_base.sql` |
| `reset_expires_at` | `DATETIME` | `NULL` | `15_c1_platform_base.sql` |
| `created_at` | `DATETIME` | `NOT NULL DEFAULT CURRENT_TIMESTAMP` | `15_c1_platform_base.sql` |
| `updated_at` | `DATETIME` | `NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP` | `15_c1_platform_base.sql` |

---

## 2. STUDENT (`student`) — Owned by C5 [FROZEN spine; C5 columns applied in `20_c5_admissions_students.sql`]

| Column | Type | Constraint / Default | Status |
| :-- | :-- | :-- | :-- |
| `student_id` | `INT UNSIGNED` | PK, `AUTO_INCREMENT` | Present (`03_students.sql`) |
| `user_id` | `INT UNSIGNED` | `NULL`, `UNIQUE`, FK → `user_account` | Present (`03_students.sql`) |
| `application_id` | `INT UNSIGNED` | `NULL`, FK → `admission_application` | Present (`03_students.sql`) |
| `admission_no` | `VARCHAR(50)` | `NOT NULL`, `UNIQUE` | Present (`03_students.sql`) |
| `council_enrollment_no` | `VARCHAR(100)` | `NULL` | Present (`03_students.sql`) |
| `name` | `VARCHAR(255)` | `NOT NULL` | Present (`03_students.sql`) |
| `father_name` | `VARCHAR(255)` | `NULL` | Present (`20_c5_admissions_students.sql`) |
| `mother_name` | `VARCHAR(255)` | `NULL` | Present (`20_c5_admissions_students.sql`) |
| `gender` / `gender_id` | `VARCHAR(20)` / `INT UNSIGNED` | Legacy `gender` + `gender_id` FK → `master_value` | Present (`03_students.sql` + `20_c5_admissions_students.sql`) |
| `dob` | `DATE` | `NULL` | Present (`03_students.sql`) |
| `blood_group` / `blood_group_id` | `VARCHAR(10)` / `INT UNSIGNED` | Legacy `blood_group` + `blood_group_id` FK → `master_value` | Present (`03_students.sql` + `20_c5_admissions_students.sql`) |
| `category` / `category_id` | `VARCHAR(50)` / `INT UNSIGNED` | Legacy `category` + `category_id` FK → `master_value` | Present (`03_students.sql` + `20_c5_admissions_students.sql`) |
| `religion_id` | `INT UNSIGNED` | `NULL`, FK → `master_value` | Present (`20_c5_admissions_students.sql`) |
| `phone` / `email` | `VARCHAR(20)` / `VARCHAR(255)` | `NULL` | Present (`20_c5_admissions_students.sql`) |
| `photo_url` | `VARCHAR(500)` | `NULL` | Present (`03_students.sql`) |
| `status` | `VARCHAR(30)` | `NOT NULL DEFAULT 'active'` | Present (`03_students.sql`) |
| `admission_date` | `DATE` | `NULL` | Present (`03_students.sql`) |

> Note: Biodata extensions (`STUDENT_ADDRESS`, `PREVIOUS_EDUCATION`, `GUARDIAN`, `STUDENT_DOCUMENT`, `STUDENT_HEALTH`) live in separate tables owned by **C5** (soft-deactivated via `is_active`, never deleted).

---

## 3. ENROLLMENT (`enrollment`) — Owned by C5 [FROZEN spine; `is_hosteller` & `status_id` added in `20_c5_admissions_students.sql`]

| Column | Type | Constraint / Default | Status |
| :-- | :-- | :-- | :-- |
| `enrollment_id` | `INT UNSIGNED` | PK, `AUTO_INCREMENT` | Present (`03_students.sql`) |
| `student_id` | `INT UNSIGNED` | `NOT NULL`, FK → `student` | Present (`03_students.sql`) |
| `batch_id` | `INT UNSIGNED` | `NOT NULL`, FK → `batch` | Present (`03_students.sql`) |
| `ay_id` | `INT UNSIGNED` | `NOT NULL`, FK → `academic_year` | Present (`03_students.sql`) |
| `section_id` | `INT UNSIGNED` | `NULL`, FK → `section` | Present (`03_students.sql`) |
| `year_no` | `TINYINT UNSIGNED` | `NOT NULL` | Present (`03_students.sql`) |
| `semester_no` | `TINYINT UNSIGNED` | `NULL` | Present (`03_students.sql`) |
| `roll_no` | `VARCHAR(50)` | `NULL` | Present (`03_students.sql`) |
| `is_hosteller` | `TINYINT(1)` | `NOT NULL DEFAULT 0` | Present (`20_c5_admissions_students.sql`) — single source for C11 hostel fees |
| `status` / `status_id` | `VARCHAR(30)` / `INT UNSIGNED` | Legacy `status` + `status_id` FK → `master_value` (`enrollment_status`) | Present (`03_students.sql` + `20_c5_admissions_students.sql`) |

---

## 4. COURSE_OFFERING (`course_offering`) — Owned by C7 [FROZEN]

| Column | Type | Constraint / Default | Status |
| :-- | :-- | :-- | :-- |
| `offering_id` | `INT UNSIGNED` | PK, `AUTO_INCREMENT` | Present (`04_academics.sql`) |
| `cc_id` | `INT UNSIGNED` | `NOT NULL`, FK → `curriculum_course` | Present (`04_academics.sql`) |
| `batch_id` | `INT UNSIGNED` | `NOT NULL`, FK → `batch` | Present (`04_academics.sql`) |
| `ay_id` | `INT UNSIGNED` | `NOT NULL`, FK → `academic_year` | Present (`04_academics.sql`) |
| `coordinator_staff_id` | `INT UNSIGNED` | `NULL`, FK → `staff` | Present (`04_academics.sql`) |
| `is_active`, audit cols | `TINYINT(1)` / `DATETIME` | `NOT NULL DEFAULT 1`, `created_at`, `updated_at`, `created_by` | Present (`22_c7a_offerings_timetable.sql`) |

Unique key: `uk_course_offering (cc_id, batch_id, ay_id)`. (Faculty assignments live in `OFFERING_FACULTY`.)

---

## 5. INVOICE (`invoice`) — Owned by C11 [FROZEN]

| Column | Type | Constraint / Default | Status |
| :-- | :-- | :-- | :-- |
| `invoice_id` | `INT UNSIGNED` | PK, `AUTO_INCREMENT` | Present (`08_fees.sql`) |
| `enrollment_id` | `INT UNSIGNED` | `NOT NULL`, FK → `enrollment` | Present (`08_fees.sql`) |
| `invoice_no` | `VARCHAR(50)` | `NOT NULL`, `UNIQUE` | Present (`08_fees.sql`) |
| `issued_on` | `DATE` | `NOT NULL` | Present (`08_fees.sql`) |
| `due_date` | `DATE` | `NULL` | Present (`08_fees.sql`) |
| `total_amount` | `DECIMAL(12,2)` | `NOT NULL DEFAULT 0.00` | Present (`08_fees.sql`) |
| `discount_amount` | `DECIMAL(12,2)` | `NOT NULL DEFAULT 0.00` | Present (`08_fees.sql`) |
| `fine_amount` | `DECIMAL(12,2)` | `NOT NULL DEFAULT 0.00` | Present (`08_fees.sql`) |
| `status` | `VARCHAR(30)` | `NOT NULL DEFAULT 'unpaid'` | Present (`08_fees.sql`) |

Related C11 tables (`06_fees.sql` + `28_c11_billing_payments.sql`): `student_fee_plan`, `fee_installment`, `billing_sequence`, `payment_gateway_order`, `invoice`, `invoice_line` (`head_id` nullable), `payment`, `receipt`, `refund`, `student_scholarship`, `concession`. Exported billing services (`getDues`, `createInvoiceLine`, `hasClearedDues`) live in `src/lib/billing.ts`.

---

## 6. Key Structural Links & Supporting Tables

- `INSTITUTION → DEPARTMENT → PROGRAMME → BATCH → SECTION` (`01_core_access.sql` + `16_c2_college_structure.sql`)
- `PROGRAMME + COURSE → CURRICULUM_COURSE` (`04_academics.sql` + `17_c3_curriculum.sql`)
- `CURRICULUM_COURSE → CURRICULUM_HOURS` (per `hour_component` master) + `ASSESSMENT_COMPONENT` (`17_c3_curriculum.sql`)
- `STAFF → DEPARTMENT` (`02_staff.sql` + `12_foreign_keys.sql`)
- `ACADEMIC_YEAR` (`is_current = 1` single-current year via `getCurrentAcademicYear()`)
- C1 platform tables: `MASTER_TYPE`, `MASTER_VALUE`, `SYSTEM_SETTING`, `MESSAGE_TEMPLATE`, `MESSAGE_OUTBOX` (`15_c1_platform_base.sql`)
- C3 grading/exam config tables: `EXAM_TYPE`, `GRADE_SCALE`, `DIVISION_RULE` (`07_exams.sql` + `17_c3_curriculum.sql`)
- C4 staff & leave tables: `STAFF`, `FACULTY_PROFILE`, `FACULTY_QUALIFICATION`, `LEAVE_TYPE`, `LEAVE_ENTITLEMENT` (shared with C6), `LEAVE_BALANCE` (shared with C6), `STAFF_LEAVE` (`02_staff.sql` + `19_c4_staff_leave.sql`)
- C5 admission & student docbook tables: `ADMISSION_APPLICATION`, `APPLICATION_DOCUMENT`, `STUDENT`, `ENROLLMENT`, `STUDENT_ADDRESS`, `PREVIOUS_EDUCATION`, `GUARDIAN`, `STUDENT_DOCUMENT`, `STUDENT_HEALTH` (`03_students.sql` + `20_c5_admissions_students.sql`), plus cross-cutting masters `address_type`, `relation`, `level`, `application_status`, `checkup_type`, `cert_type`, `payment_mode` (`src/lib/c1-defaults.ts`).
- C6 student leave ledger & certificates tables: `STUDENT_LEAVE_REQUEST` (`05_attendance.sql` + `21_c6_student_leave_docbook.sql`), `CERTIFICATE_REQUEST` (`03_students.sql` + `21_c6_student_leave_docbook.sql`); student `LEAVE_BALANCE` rows created via `createLeaveBalances(enrollmentId)` in `src/lib/student-leave.ts`.
- C7 academics, timetable, substitutes, lesson plans & assignments tables: `COURSE_OFFERING`, `OFFERING_FACULTY`, `TIMETABLE_SLOT` (`section_id` nullable for batch-wise scheduling), `SUBSTITUTION`, `CALENDAR_EVENT`, `LESSON_PLAN`, `STUDY_MATERIAL` (`04_academics.sql` + `22_c7a_offerings_timetable.sql` + `23_c7b_lessons_assignments.sql` + `24_c7_optional_section.sql`); `ASSIGNMENT`, `ASSIGNMENT_SUBMISSION` (`08_assignments.sql` + `23_c7b_lessons_assignments.sql`).
- C8 class attendance tables: `ATTENDANCE_SESSION` (`slot_id` nullable for ad-hoc sessions, `offering_id`, `section_id` nullable, `attendance_mode` ['manual'|'sheet'|'biometric']), `ATTENDANCE_RECORD` (`status_id` FK → `master_value` for `attendance_status` w/ `counts_as_present`), `ATTENDANCE_SUMMARY` (`hours_held`, `hours_attended`, `percentage`, `is_eligible_for_exam`) (`05_attendance.sql` + `25_c8_attendance.sql`; services exported from `src/lib/attendance.ts` for C9, C12, C14, C17, C18).
- C9 hours tracking table: `STUDENT_HOURS` (`id`, `enrollment_id`, `cc_id`, `component_id` FK→`master_value [hour_component]`, `obtained_hours`, `source ['attendance'|'manual']`, `reason_for_manual`, `updated_by`, `updated_at`, `UK(enrollment_id, cc_id, component_id)`) (`26_c9_hours_tracking.sql`; services exported from `src/lib/hours.ts`; Part 5 `subject_hours` Docbook section registered ready).
- C10 fee setup tables & shared calculator: `FEE_HEAD` (`head_id`, `name`, `applies_to ['all'|'hostellers'|'day_scholars']`, `is_refundable`, `is_active`), `FEE_STRUCTURE` (`structure_id`, `programme_id`, `ay_id`, `year_no`, `category_id` FK→`master_value [category]` nullable, `name`, `is_active`), `FEE_STRUCTURE_ITEM` (`item_id`, `structure_id`, `head_id`, `amount`, `is_one_time`, `is_active`), `PAYMENT_PLAN` (`plan_id`, `name`, `months_per_installment`, `installments_per_year`, `is_active`), `LATE_FEE_RULE` (`rule_id`, `head_id` nullable, `after_days`, `fine_per_day`, `max_fine`, `is_active`), `SCHOLARSHIP` (`scholarship_id`, `name`, `provider`, `amount_or_percent`, `is_percent`, `criteria`, `is_active`) (`27_c10_fee_setup.sql`; shared calculator `calculateFeePlan` exported from `src/lib/fees.ts` and pure helpers in `src/lib/fee-calc.ts`; fee due settings `fees.first_due_rule` and `fees.due_day_of_month` in `SYSTEM_SETTING`).
- C11 billing & payment tables & cross-chunk APIs: `STUDENT_FEE_PLAN`, `FEE_INSTALLMENT`, `BILLING_SEQUENCE`, `PAYMENT_GATEWAY_ORDER`, `INVOICE`, `INVOICE_LINE` (`head_id` nullable), `PAYMENT` (`installment_id`, `mode_id`, `idempotency_key` UK, `is_reversal`), `RECEIPT` (`receipt_no` UK, `reprint_count`), `REFUND` (`reversal_payment_id`), `STUDENT_SCHOLARSHIP`, `CONCESSION` (`28_c11_billing_payments.sql`; services `getDues`, `createInvoiceLine`, `hasClearedDues`, `assignOrUpdateStudentFeePlan`, `recordFeePayment`, `syncEnrollmentFeePlanAfterHostellerChange`, `tryAutoAssignDefaultFeePlanForEnrollment` exported from `src/lib/billing.ts`; `PaymentGateway` interface + `StubPaymentGateway` in `src/lib/payment-gateway.ts`).
- C12 fee reminder tables: `REMINDER_RULE` (`rule_id`, `name`, `days_offset`, `channels`, `recipient_types`, `template_code`, `is_active`) and `REMINDER_LOG` (`log_id`, `installment_id` nullable, `enrollment_id`, `rule_id` nullable, `trigger_type ['auto'|'manual']`, `channel`, `recipient_role`, `recipient`, `outbox_id`, `dedup_key` UK, `sent_at`, `status`) (`29_c12_fee_reminders.sql`; services in `src/lib/reminders.ts`; SMS status helper `isSmsProviderConfigured` in `src/lib/messaging/sms-config.ts`).
