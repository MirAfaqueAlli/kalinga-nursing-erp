-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 74 — Dues: reminders once every morning, notes of the fees office
-- =============================================================================
-- reminder_run: a row for each day the automatic fee reminders went out, so they
--   go once a day and a missed day is caught up the next time.
-- fee_followup: what a student or parent said about the fees, and the date they
--   promised to pay by.
-- The three fee reminder texts no longer say "pay online". A text the college
-- changed itself is left as it is.
--
-- Only adds tables; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS reminder_run (
  run_date DATE         NOT NULL,
  students INT UNSIGNED NOT NULL DEFAULT 0,
  messages INT UNSIGNED NOT NULL DEFAULT 0,
  ran_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (run_date)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS fee_followup (
  followup_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id  INT UNSIGNED NOT NULL,
  note        VARCHAR(500) NOT NULL,
  promised_on DATE         NULL,
  created_by  INT UNSIGNED NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (followup_id),
  KEY idx_fee_followup_student (student_id, followup_id),
  CONSTRAINT fk_fee_followup_student FOREIGN KEY (student_id) REFERENCES student (student_id),
  CONSTRAINT fk_fee_followup_user    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

UPDATE message_template
SET subject = '{{institution_name}}: fees of {{student_name}}, last date {{due_date}}',
    body = 'Dear {{recipient_name}},\n\nThis is a reminder about the fees of {{student_name}} (Admission No. {{admission_no}}).\n\n{{dues_list}}\n\nTo pay: {{amount}}\n\nPlease pay at the college office.\n\nIf you have paid already, please ignore this message.'
WHERE code = 'fee_reminder_upcoming' AND SHA2(body, 256) = 'af2186425b6d7b71970a440dda2039a1669ad7507f958e0ffb1f341ceb7a7750';

UPDATE message_template
SET subject = '{{institution_name}}: fees of {{student_name}} are overdue',
    body = 'Dear {{recipient_name}},\n\nThe fees of {{student_name}} (Admission No. {{admission_no}}) are overdue.\n\n{{dues_list}}\n\nTo pay: {{amount}}\n\nPlease pay at the college office. A late fine may be added, and the exam hall ticket can be held back until the fees are paid.\n\nIf you have paid already, please ignore this message.'
WHERE code = 'fee_reminder_overdue' AND SHA2(body, 256) = '7673939fab179b004ffee6fe20bfe09a03d4d5fa703c751d3fac2426a2eb6214';

UPDATE message_template
SET subject = NULL,
    body = '{{institution_name}}: {{amount}} of fees to pay for {{student_name}} ({{admission_no}}), last date {{due_date}} ({{days_info}}). Please pay at the college office.'
WHERE code = 'fee_reminder_sms' AND SHA2(body, 256) = '4bee8634e98f64ede6f89706544350390921a871e7d6e9eef5cc9f38c9eb4b04';
