-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 33 — Admissions: one student per application
-- =============================================================================
-- Additive only. Enforces the rule "an application can become a student only
-- once" in the database, not just in application code. MySQL UNIQUE allows
-- many NULLs, so students created without an application are unaffected.
-- Fails (and changes nothing) if duplicates already exist; check first with:
--   SELECT application_id, COUNT(*) FROM student
--   WHERE application_id IS NOT NULL GROUP BY application_id HAVING COUNT(*) > 1;
-- =============================================================================

USE nursing_erp;

ALTER TABLE student
  ADD UNIQUE KEY uk_student_application (application_id);
