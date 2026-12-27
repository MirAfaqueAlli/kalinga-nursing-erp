-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 48 — C16c: Health and vaccination clearance for clinical postings
-- =============================================================================
-- Additive only. student_health (03, extended in 20) holds a student's
-- checkups and vaccinations. Clearance reads it: which checkup types are
-- required before a clinical posting, how many doses and for how long a
-- record stays valid are set on the `checkup_type` master (extra JSON).
--
--   student_health  + outcome      satisfactory | unsatisfactory | pending.
--                                  Existing rows become 'satisfactory'.
--                   + valid_until  expiry printed on a certificate; when empty
--                                  the type's valid_months applies.
--                   + key (student_id, checkup_type_id, is_active) for the
--                                  clearance lookups.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

ALTER TABLE student_health
  ADD COLUMN outcome     VARCHAR(20) NOT NULL DEFAULT 'satisfactory' AFTER result,
  ADD COLUMN valid_until DATE        NULL AFTER outcome,
  ADD KEY idx_student_health_clearance (student_id, checkup_type_id, is_active);
