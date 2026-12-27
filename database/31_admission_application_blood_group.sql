-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 31 — admission_application.blood_group
-- =============================================================================
-- Collect blood group at application time (instead of at admit/registration),
-- so it is already known when the student is admitted.

USE nursing_erp;

ALTER TABLE admission_application
  ADD COLUMN blood_group VARCHAR(5) NULL AFTER gender_id;
