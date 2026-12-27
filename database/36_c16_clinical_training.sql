-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 36 — C16: Clinical training (rotations, duty attendance, procedure log book)
-- =============================================================================
-- Additive only. The clinical tables from 09 are empty when this runs, but every
-- new column is nullable or has a default so it is safe on existing rows too.
--
--   clinical_rotation  NEW. One posting plan: a group of students from a batch
--                      (optionally one section) in one ward for a date range,
--                      under one supervisor, counting toward one subject's
--                      clinical hours. status: active | cancelled.
--   clinical_posting   + rotation_id (each student's row in a rotation),
--                      audit timestamps. status: active | cancelled.
--   clinical_attendance + hours credited for the day, remarks, audit timestamps.
--                      status holds an `attendance_status` master code.
--   procedure_log      + status pending | verified | rejected | cancelled,
--                      verified_at, review_remark, logged_by, audit timestamps.
--                      performance_level holds a `procedure_level` master code.
--
-- Apply with a DDL-capable user (root / erp_migrator), then run
-- `npm run db:seed` (or the C16 seed step) for the masters and permissions.
-- =============================================================================

USE nursing_erp;

CREATE TABLE clinical_rotation (
  rotation_id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  area_id              INT UNSIGNED  NOT NULL,
  cc_id                INT UNSIGNED  NULL,
  batch_id             INT UNSIGNED  NOT NULL,
  section_id           INT UNSIGNED  NULL,
  supervisor_staff_id  INT UNSIGNED  NULL,
  start_date           DATE          NOT NULL,
  end_date             DATE          NOT NULL,
  shift_code           VARCHAR(50)   NULL,
  hours_per_day        DECIMAL(4,2)  NOT NULL DEFAULT 6.00,
  hours_required       INT UNSIGNED  NOT NULL DEFAULT 0,
  status               VARCHAR(20)   NOT NULL DEFAULT 'active',
  remarks              VARCHAR(500)  NULL,
  created_at           DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by           INT UNSIGNED  NULL,
  PRIMARY KEY (rotation_id),
  KEY idx_clinical_rotation_area_dates (area_id, start_date, end_date),
  KEY idx_clinical_rotation_batch (batch_id, status),
  KEY idx_clinical_rotation_supervisor (supervisor_staff_id, status),
  KEY idx_clinical_rotation_cc (cc_id),
  KEY idx_clinical_rotation_section (section_id),
  KEY idx_clinical_rotation_created_by (created_by),
  CONSTRAINT fk_clinical_rotation_area FOREIGN KEY (area_id) REFERENCES clinical_area (area_id),
  CONSTRAINT fk_clinical_rotation_cc FOREIGN KEY (cc_id) REFERENCES curriculum_course (cc_id),
  CONSTRAINT fk_clinical_rotation_batch FOREIGN KEY (batch_id) REFERENCES batch (batch_id),
  CONSTRAINT fk_clinical_rotation_section FOREIGN KEY (section_id) REFERENCES section (section_id),
  CONSTRAINT fk_clinical_rotation_supervisor FOREIGN KEY (supervisor_staff_id) REFERENCES staff (staff_id),
  CONSTRAINT fk_clinical_rotation_created_by FOREIGN KEY (created_by) REFERENCES user_account (user_id),
  CONSTRAINT chk_clinical_rotation_dates CHECK (end_date >= start_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE clinical_posting
  ADD COLUMN rotation_id INT UNSIGNED NULL AFTER posting_id,
  ADD COLUMN created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by  INT UNSIGNED NULL,
  ADD KEY idx_clinical_posting_rotation (rotation_id),
  ADD KEY idx_clinical_posting_enr_dates (enrollment_id, start_date, end_date),
  ADD KEY idx_clinical_posting_created_by (created_by),
  ADD CONSTRAINT fk_clinical_posting_rotation FOREIGN KEY (rotation_id) REFERENCES clinical_rotation (rotation_id),
  ADD CONSTRAINT fk_clinical_posting_created_by FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE clinical_attendance
  ADD COLUMN hours      DECIMAL(4,2) NOT NULL DEFAULT 0.00 AFTER status,
  ADD COLUMN remarks    VARCHAR(255) NULL AFTER hours,
  ADD COLUMN marked_at  DATETIME     NULL AFTER marked_by,
  ADD COLUMN created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD KEY idx_clinical_attendance_date (duty_date);

ALTER TABLE procedure_log
  ADD COLUMN status        VARCHAR(20)  NOT NULL DEFAULT 'pending' AFTER patient_ref,
  ADD COLUMN verified_at   DATETIME     NULL AFTER verified_by,
  ADD COLUMN review_remark VARCHAR(255) NULL AFTER verified_at,
  ADD COLUMN logged_by     INT UNSIGNED NULL,
  ADD COLUMN created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD KEY idx_procedure_log_status (status),
  ADD KEY idx_procedure_log_logged_by (logged_by),
  ADD CONSTRAINT fk_procedure_log_logged_by FOREIGN KEY (logged_by) REFERENCES user_account (user_id);

-- Rows logged before this migration (none expected) keep their verification.
UPDATE procedure_log SET status = 'verified' WHERE verified_by IS NOT NULL;
