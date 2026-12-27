-- =============================================================================
-- Migration C12: Fee reminders & automated / manual reminder log
-- =============================================================================
-- Creates:
--   reminder_rule, reminder_log
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS reminder_rule (
  rule_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name            VARCHAR(150) NOT NULL,
  days_offset     INT          NOT NULL DEFAULT 0,
  channels        JSON         NOT NULL,
  recipient_types JSON         NOT NULL,
  template_code   VARCHAR(100) NOT NULL,
  is_active       TINYINT(1)   NOT NULL DEFAULT 1,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by      INT UNSIGNED NULL,
  PRIMARY KEY (rule_id),
  UNIQUE KEY uk_reminder_rule_name (name),
  KEY idx_reminder_rule_active (is_active, days_offset),
  CONSTRAINT fk_reminder_rule_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS reminder_log (
  log_id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  installment_id INT UNSIGNED    NULL,
  enrollment_id  INT UNSIGNED    NOT NULL,
  rule_id        INT UNSIGNED    NULL,
  trigger_type   ENUM('auto', 'manual') NOT NULL DEFAULT 'auto',
  channel        ENUM('email', 'sms')   NOT NULL DEFAULT 'email',
  recipient_role VARCHAR(40)     NOT NULL DEFAULT 'student',
  recipient_name VARCHAR(255)    NULL,
  recipient      VARCHAR(255)    NOT NULL,
  outbox_id      BIGINT UNSIGNED NULL,
  dedup_key      VARCHAR(180)    NULL,
  sent_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status         VARCHAR(30)     NOT NULL DEFAULT 'queued',
  created_by     INT UNSIGNED    NULL,
  PRIMARY KEY (log_id),
  UNIQUE KEY uk_reminder_log_dedup (dedup_key),
  KEY idx_reminder_log_installment_rule (installment_id, rule_id, trigger_type),
  KEY idx_reminder_log_enrollment (enrollment_id, sent_at),
  KEY idx_reminder_log_outbox (outbox_id),
  CONSTRAINT fk_reminder_log_installment
    FOREIGN KEY (installment_id) REFERENCES fee_installment (installment_id),
  CONSTRAINT fk_reminder_log_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_reminder_log_rule
    FOREIGN KEY (rule_id) REFERENCES reminder_rule (rule_id),
  CONSTRAINT fk_reminder_log_outbox
    FOREIGN KEY (outbox_id) REFERENCES message_outbox (id),
  CONSTRAINT fk_reminder_log_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
