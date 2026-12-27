-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 41 — Scholarship self-apply: students apply for a scheme with supporting
--      documents; fee staff approve (award), return for changes or reject
-- =============================================================================
-- Additive. `scholarship` and `student_scholarship` (06, 27, 28) gain nullable
-- or defaulted columns only; one new table for the uploaded documents.
--
--   scholarship          + accepts_applications (0/1), apply_from / apply_until
--                          (DATE, either may be NULL = no bound), income_limit
--                          (annual family income ceiling, NULL = none),
--                          required_documents (one document name per line).
--   student_scholarship  + applied_at / applied_by (NULL for awards made
--                          directly by the office), statement, family_income,
--                          review_note, reviewed_by / reviewed_at, withdrawn_at.
--                          New status values used by applications:
--                          applied | returned | rejected | withdrawn.
--                          Approval moves the row to the existing 'sanctioned'
--                          status through the C11 award, so billing only ever
--                          counts sanctioned / disbursed / active rows.
--   scholarship_application_document NEW: one row per uploaded file; a
--                          replaced file is kept with is_active = 0.
--
-- Apply with a DDL-capable user (root / erp_migrator), then the scholarship
-- seed step for the permission, settings and email template.
-- =============================================================================

USE nursing_erp;

ALTER TABLE scholarship
  ADD COLUMN accepts_applications TINYINT(1)    NOT NULL DEFAULT 0 AFTER criteria,
  ADD COLUMN apply_from           DATE          NULL AFTER accepts_applications,
  ADD COLUMN apply_until          DATE          NULL AFTER apply_from,
  ADD COLUMN income_limit         DECIMAL(12,2) NULL AFTER apply_until,
  ADD COLUMN required_documents   TEXT          NULL AFTER income_limit,
  ADD KEY idx_scholarship_applications (accepts_applications, is_active);

ALTER TABLE student_scholarship
  ADD COLUMN applied_at    DATETIME      NULL AFTER remarks,
  ADD COLUMN applied_by    INT UNSIGNED  NULL AFTER applied_at,
  ADD COLUMN statement     TEXT          NULL AFTER applied_by,
  ADD COLUMN family_income DECIMAL(12,2) NULL AFTER statement,
  ADD COLUMN review_note   VARCHAR(500)  NULL AFTER family_income,
  ADD COLUMN reviewed_by   INT UNSIGNED  NULL AFTER review_note,
  ADD COLUMN reviewed_at   DATETIME      NULL AFTER reviewed_by,
  ADD COLUMN withdrawn_at  DATETIME      NULL AFTER reviewed_at,
  ADD KEY idx_student_scholarship_status (status, scholarship_id),
  ADD CONSTRAINT fk_student_scholarship_applied_by
    FOREIGN KEY (applied_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_student_scholarship_reviewed_by
    FOREIGN KEY (reviewed_by) REFERENCES user_account (user_id);

CREATE TABLE scholarship_application_document (
  doc_id                 INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_scholarship_id INT UNSIGNED NOT NULL,
  doc_name               VARCHAR(150) NOT NULL,
  file_url               VARCHAR(500) NOT NULL,
  uploaded_by            INT UNSIGNED NULL,
  uploaded_at            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_active              TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (doc_id),
  KEY idx_sch_app_doc_application (student_scholarship_id, is_active),
  KEY idx_sch_app_doc_file (file_url(191)),
  CONSTRAINT fk_sch_app_doc_application
    FOREIGN KEY (student_scholarship_id) REFERENCES student_scholarship (id),
  CONSTRAINT fk_sch_app_doc_uploaded_by
    FOREIGN KEY (uploaded_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
