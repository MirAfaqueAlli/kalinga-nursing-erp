-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 47 — C16b: Clinical evaluations and case studies
-- =============================================================================
-- Additive only. Both tables come from 09 and are empty when this runs; every
-- new column is nullable or has a default so it is safe on existing rows too.
--
--   case_study          A student's written or presented clinical work for one
--                       posting (care plan, case study, presentation…).
--                       work_type holds a `clinical_work_type` master code.
--                       status: submitted | returned | marked | withdrawn.
--                       + file, student note, max marks, feedback, who marked
--                       it and when, who submitted it, audit timestamps.
--   clinical_evaluation The supervisor's evaluation of a posting (score out of
--                       max). One per posting. evaluator_staff_id becomes
--                       optional (an HOD or Principal login may have no staff
--                       record); recorded_by always holds the user.
--
-- Apply with a DDL-capable user (root / erp_migrator), then run the C16b seed
-- step for the master, permissions and settings.
-- =============================================================================

USE nursing_erp;

ALTER TABLE case_study
  ADD COLUMN status        VARCHAR(20)   NOT NULL DEFAULT 'submitted' AFTER title,
  ADD COLUMN file_url      VARCHAR(500)  NULL AFTER status,
  ADD COLUMN student_note  VARCHAR(1000) NULL AFTER file_url,
  ADD COLUMN max_marks     DECIMAL(5,2)  NULL AFTER marks,
  ADD COLUMN feedback      VARCHAR(1000) NULL AFTER evaluator_staff_id,
  ADD COLUMN marked_at     DATETIME      NULL AFTER feedback,
  ADD COLUMN marked_by     INT UNSIGNED  NULL AFTER marked_at,
  ADD COLUMN submitted_by  INT UNSIGNED  NULL AFTER marked_by,
  ADD COLUMN created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD KEY idx_case_study_status (status),
  ADD KEY idx_case_study_file (file_url(191)),
  ADD KEY idx_case_study_marked_by (marked_by),
  ADD KEY idx_case_study_submitted_by (submitted_by),
  ADD CONSTRAINT fk_case_study_marked_by FOREIGN KEY (marked_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_case_study_submitted_by FOREIGN KEY (submitted_by) REFERENCES user_account (user_id);

ALTER TABLE clinical_evaluation
  MODIFY COLUMN evaluator_staff_id INT UNSIGNED NULL,
  ADD COLUMN recorded_by INT UNSIGNED NULL AFTER comments,
  ADD COLUMN created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD UNIQUE KEY uk_clinical_evaluation_posting (posting_id),
  ADD KEY idx_clinical_evaluation_recorded_by (recorded_by),
  ADD CONSTRAINT fk_clinical_evaluation_recorded_by FOREIGN KEY (recorded_by) REFERENCES user_account (user_id);
