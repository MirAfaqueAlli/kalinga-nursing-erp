-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 46 — Discipline referrals: a teacher refers a student (e.g. from the
--      attendance shortage list); HOD / Vice-Principal / Principal act on it
-- =============================================================================
-- Additive: one new table and one new disciplinary_category value.
--
--   discipline_referral  status: open | actioned | closed | withdrawn.
--                        open      raised by a teacher who teaches the student
--                                  a short subject or coordinates the batch.
--                        actioned  someone with discipline.action.issue issued
--                                  a disciplinary action from it (action_id).
--                        closed    an issuer decided no action (decision_note).
--                        withdrawn the referring teacher took it back.
--                        details holds the attendance figures at the time of
--                        referral, written by the server.
--   master_value         disciplinary_category 'attendance_shortage'.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE discipline_referral (
  referral_id       INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  enrollment_id     INT UNSIGNED  NOT NULL,
  category_id       INT UNSIGNED  NULL,
  source            VARCHAR(30)   NOT NULL DEFAULT 'attendance_shortage',
  title             VARCHAR(200)  NOT NULL,
  details           TEXT          NULL,
  note              VARCHAR(1000) NULL,
  suggested_type_id INT UNSIGNED  NULL,
  status            VARCHAR(20)   NOT NULL DEFAULT 'open',
  referred_by       INT UNSIGNED  NOT NULL,
  referred_by_staff INT UNSIGNED  NULL,
  decided_by        INT UNSIGNED  NULL,
  decided_at        DATETIME      NULL,
  decision_note     VARCHAR(500)  NULL,
  action_id         INT UNSIGNED  NULL,
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (referral_id),
  KEY idx_dref_status (status),
  KEY idx_dref_enrollment_status (enrollment_id, status),
  KEY idx_dref_referred_by (referred_by),
  CONSTRAINT fk_dref_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_dref_category FOREIGN KEY (category_id) REFERENCES master_value (value_id),
  CONSTRAINT fk_dref_suggested_type FOREIGN KEY (suggested_type_id) REFERENCES master_value (value_id),
  CONSTRAINT fk_dref_referred_by FOREIGN KEY (referred_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_dref_referred_by_staff FOREIGN KEY (referred_by_staff) REFERENCES staff (staff_id),
  CONSTRAINT fk_dref_decided_by FOREIGN KEY (decided_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_dref_action FOREIGN KEY (action_id) REFERENCES disciplinary_action (action_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT IGNORE INTO master_value (master_type_id, code, label, sort_order, is_active)
SELECT master_type_id, 'attendance_shortage', 'Attendance shortage', 15, 1
FROM master_type WHERE code = 'disciplinary_category';
