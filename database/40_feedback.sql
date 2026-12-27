-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 40 — Feedback forms (faculty, course, clinical, hostel, general), filled by
--      students, optionally anonymously
-- =============================================================================
-- Additive. The four feedback tables (from 11) are empty when this runs; every
-- new column is nullable or has a default.
--
--   feedback_form       + batch_id / year_no (audience narrowing within ay_id),
--                         instructions, status (draft | published | closed),
--                         created_by, published_at/_by, closed_at/_by,
--                         created_at / updated_at.
--                         form_type: general | course | faculty | clinical | hostel.
--   feedback_question   + sort_order, is_required, is_active.
--                         answer_type: rating (1–5) | text.
--   feedback_response   user_id becomes NULLable: anonymous forms store no user
--                         on the response (and only the date in submitted_on).
--                         target_type / target_id: none / 0, offering, staff, area.
--   feedback_submission NEW: who has submitted which (form, target) — stops a
--                         second submission without tying the answers to a user.
--
-- Apply with a DDL-capable user (root / erp_migrator), then the feedback seed
-- step for permissions and settings.
-- =============================================================================

USE nursing_erp;

ALTER TABLE feedback_form
  ADD COLUMN batch_id     INT UNSIGNED NULL AFTER ay_id,
  ADD COLUMN year_no      TINYINT UNSIGNED NULL AFTER batch_id,
  ADD COLUMN instructions TEXT         NULL AFTER title,
  ADD COLUMN status       VARCHAR(20)  NOT NULL DEFAULT 'draft' AFTER closes_on,
  ADD COLUMN created_by   INT UNSIGNED NULL,
  ADD COLUMN published_at DATETIME     NULL,
  ADD COLUMN published_by INT UNSIGNED NULL,
  ADD COLUMN closed_at    DATETIME     NULL,
  ADD COLUMN closed_by    INT UNSIGNED NULL,
  ADD COLUMN created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ADD KEY idx_feedback_form_status (status, ay_id),
  ADD KEY idx_feedback_form_batch (batch_id),
  ADD CONSTRAINT fk_feedback_form_batch FOREIGN KEY (batch_id) REFERENCES batch (batch_id),
  ADD CONSTRAINT fk_feedback_form_created_by FOREIGN KEY (created_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_feedback_form_published_by FOREIGN KEY (published_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_feedback_form_closed_by FOREIGN KEY (closed_by) REFERENCES user_account (user_id);

ALTER TABLE feedback_question
  ADD COLUMN sort_order  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN is_required TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN is_active   TINYINT(1) NOT NULL DEFAULT 1,
  ADD KEY idx_feedback_question_order (form_id, is_active, sort_order);

ALTER TABLE feedback_response
  MODIFY COLUMN user_id INT UNSIGNED NULL;

CREATE TABLE feedback_submission (
  submission_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  form_id       INT UNSIGNED NOT NULL,
  user_id       INT UNSIGNED NOT NULL,
  target_type   VARCHAR(20)  NOT NULL DEFAULT 'none',
  target_id     INT UNSIGNED NOT NULL DEFAULT 0,
  submitted_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (submission_id),
  UNIQUE KEY uk_feedback_submission (form_id, user_id, target_type, target_id),
  KEY idx_feedback_submission_user (user_id),
  CONSTRAINT fk_feedback_submission_form FOREIGN KEY (form_id) REFERENCES feedback_form (form_id),
  CONSTRAINT fk_feedback_submission_user FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
