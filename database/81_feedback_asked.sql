-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 81 — Who was asked on a feedback form
-- =============================================================================
-- feedback_asked  one row for each student and each teacher or subject they were asked
--                 about, kept when the form is published and while it is open. The counts
--                 of an old form ("48 of 60") then stay as they were when a teacher
--                 changes or a student leaves later. It holds no answers.
--
-- Only adds; safe to run again. Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS feedback_asked (
  form_id     INT UNSIGNED NOT NULL,
  user_id     INT UNSIGNED NOT NULL,
  target_type VARCHAR(20)  NOT NULL DEFAULT 'none',
  target_id   INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (form_id, user_id, target_type, target_id),
  KEY idx_feedback_asked_user (user_id),
  CONSTRAINT fk_feedback_asked_form FOREIGN KEY (form_id) REFERENCES feedback_form (form_id),
  CONSTRAINT fk_feedback_asked_user FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
