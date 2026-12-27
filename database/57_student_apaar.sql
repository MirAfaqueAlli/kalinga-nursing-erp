-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 57 — APAAR ID for students (optional)
-- =============================================================================
-- Additive only.
--
-- student_apaar: a student's APAAR ID (the 12-digit "One Nation One Student"
-- ID), when the college records it. One row per student; clearing the ID sets
-- apaar_id to NULL (rows are never deleted). A separate table instead of a new
-- student column, so the app keeps saving students before this is applied.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE student_apaar (
  student_id  INT UNSIGNED NOT NULL,
  apaar_id    CHAR(12)     NULL,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updated_by  INT UNSIGNED NULL,
  PRIMARY KEY (student_id),
  UNIQUE KEY uk_student_apaar_id (apaar_id),
  CONSTRAINT fk_student_apaar_student FOREIGN KEY (student_id) REFERENCES student (student_id),
  CONSTRAINT fk_student_apaar_user FOREIGN KEY (updated_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
