-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 32 — C16a: Clinical setup masters (hospital, clinical_area, procedure_master)
-- =============================================================================
-- Additive only. Prepares the clinical master tables for admin setup:
--   * hospital: MoU start date, configurable hospital type (master_value FK),
--     phone/email, soft-deactivate flag and audit timestamps.
--   * clinical_area: soft-deactivate flag, audit timestamps, unique name per
--     hospital.
--   * procedure_master: soft-deactivate flag, sort order, audit timestamps,
--     unique procedure name per course.
-- Legacy `hospital.hospital_type` (free text) is kept and synced with
-- `hospital_type_id` by the app, like `room.room_type` / `room.room_type_id`.
--
-- Apply with a DDL-capable user (root / erp_migrator), then run
-- `npm run db:seed` so the `hospital_type` master and permissions exist.

USE nursing_erp;

ALTER TABLE hospital
  ADD COLUMN hospital_type_id INT UNSIGNED NULL AFTER hospital_type,
  ADD COLUMN mou_start_date   DATE         NULL AFTER bed_count,
  ADD COLUMN phone            VARCHAR(20)  NULL AFTER contact_person,
  ADD COLUMN email            VARCHAR(255) NULL AFTER phone,
  ADD COLUMN is_active        TINYINT(1)   NOT NULL DEFAULT 1,
  ADD COLUMN created_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by       INT UNSIGNED NULL,
  ADD KEY idx_hospital_type_master (hospital_type_id),
  ADD KEY idx_hospital_active (is_active),
  ADD KEY idx_hospital_created_by (created_by),
  ADD CONSTRAINT fk_hospital_type_master
    FOREIGN KEY (hospital_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_hospital_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE clinical_area
  ADD COLUMN is_active  TINYINT(1)   NOT NULL DEFAULT 1,
  ADD COLUMN created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by INT UNSIGNED NULL,
  ADD UNIQUE KEY uk_clinical_area_hospital_name (hospital_id, name),
  ADD KEY idx_clinical_area_active (is_active),
  ADD KEY idx_clinical_area_created_by (created_by),
  ADD CONSTRAINT fk_clinical_area_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE procedure_master
  ADD COLUMN sort_order INT          NOT NULL DEFAULT 0,
  ADD COLUMN is_active  TINYINT(1)   NOT NULL DEFAULT 1,
  ADD COLUMN created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD COLUMN created_by INT UNSIGNED NULL,
  ADD UNIQUE KEY uk_procedure_master_course_name (course_id, name),
  ADD KEY idx_procedure_master_active (course_id, is_active, sort_order),
  ADD KEY idx_procedure_master_created_by (created_by),
  ADD CONSTRAINT fk_procedure_master_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);
