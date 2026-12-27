-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 34 — Admissions: merit lists and Principal approval
-- =============================================================================
-- Additive only. The admissions officer ranks applicants by entrance score,
-- shortlists them, and submits a merit list (one "round"). The Principal
-- approves or rejects each entry, or returns the list. Approved applications
-- move to status "approved" and can then be admitted (student, login,
-- enrollment, fee invoice).
--
--   merit_list        one submitted list per programme + academic year + round
--   merit_list_entry  ranked applications on a list, with the Principal's
--                     decision per entry
--
-- Apply with a DDL-capable user (root / erp_migrator), then `npm run db:seed`
-- for the new permissions and the "approved" application status.
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS merit_list (
  merit_list_id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  programme_id           INT UNSIGNED NOT NULL,
  ay_id                  INT UNSIGNED NOT NULL,
  round_no               TINYINT UNSIGNED NOT NULL DEFAULT 1,
  status                 VARCHAR(20) NOT NULL DEFAULT 'submitted', -- submitted | approved | returned
  seats_available        INT UNSIGNED NULL,                        -- snapshot when submitted
  prepared_by            INT UNSIGNED NOT NULL,
  submitted_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  submit_remark          VARCHAR(500) NULL,
  decided_by             INT UNSIGNED NULL,
  decided_at             DATETIME NULL,
  decision_remark        VARCHAR(500) NULL,
  intake_override_reason VARCHAR(500) NULL,
  created_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (merit_list_id),
  KEY idx_merit_list_intake (programme_id, ay_id, status),
  CONSTRAINT fk_merit_list_programme FOREIGN KEY (programme_id) REFERENCES programme (programme_id),
  CONSTRAINT fk_merit_list_ay FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id),
  CONSTRAINT fk_merit_list_prepared_by FOREIGN KEY (prepared_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_merit_list_decided_by FOREIGN KEY (decided_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS merit_list_entry (
  entry_id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  merit_list_id   INT UNSIGNED NOT NULL,
  application_id  INT UNSIGNED NOT NULL,
  rank_no         INT UNSIGNED NOT NULL,
  entrance_score  DECIMAL(5,2) NULL,                 -- snapshot when submitted
  decision        VARCHAR(20) NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  remark          VARCHAR(500) NULL,
  PRIMARY KEY (entry_id),
  UNIQUE KEY uk_merit_entry_application (merit_list_id, application_id),
  UNIQUE KEY uk_merit_entry_rank (merit_list_id, rank_no),
  KEY idx_merit_entry_application (application_id),
  CONSTRAINT fk_merit_entry_list FOREIGN KEY (merit_list_id) REFERENCES merit_list (merit_list_id),
  CONSTRAINT fk_merit_entry_application FOREIGN KEY (application_id) REFERENCES admission_application (application_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
