-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 44 — Invigilation duty: keep removed duties and record who assigned them
-- =============================================================================
-- Additive: columns on invigilation_duty (created in 07, unused until now).
--
--   invigilation_duty  The exam cell (exams.exam.manage) puts staff on duty for
--                      a paper. role: invigilator | chief | relief.
--                      Removing a duty sets is_active = 0; assigning the same
--                      person again reactivates the row.
--
-- The table is empty on every install so far; existing rows (if any) stay
-- active.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

ALTER TABLE invigilation_duty
  ADD COLUMN is_active  TINYINT(1)   NOT NULL DEFAULT 1 AFTER role,
  ADD COLUMN created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD COLUMN updated_by INT UNSIGNED NULL AFTER created_by,
  ADD KEY idx_invigilation_duty_staff_active (staff_id, is_active),
  ADD CONSTRAINT fk_invigilation_duty_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_invigilation_duty_updated_by
    FOREIGN KEY (updated_by) REFERENCES user_account (user_id);

UPDATE invigilation_duty SET role = 'invigilator' WHERE role IS NULL OR role = '';
