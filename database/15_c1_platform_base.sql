-- =============================================================================
-- Migration C1: Platform base
-- =============================================================================
-- Creates:
--   master_type, master_value, system_setting, message_template, message_outbox
-- Extends (additive):
--   user_account, role, permission, audit_log
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS master_type (
  master_type_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code           VARCHAR(100) NOT NULL,
  name           VARCHAR(150) NOT NULL,
  description    VARCHAR(500) NULL,
  is_system      TINYINT(1)   NOT NULL DEFAULT 0,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (master_type_id),
  UNIQUE KEY uk_master_type_code (code)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS master_value (
  value_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  master_type_id INT UNSIGNED NOT NULL,
  code           VARCHAR(100) NOT NULL,
  label          VARCHAR(150) NOT NULL,
  sort_order     INT          NOT NULL DEFAULT 0,
  is_active      TINYINT(1)   NOT NULL DEFAULT 1,
  extra          JSON         NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (value_id),
  UNIQUE KEY uk_master_value_type_code (master_type_id, code),
  KEY idx_master_value_lookup (master_type_id, is_active, sort_order),
  CONSTRAINT fk_master_value_type
    FOREIGN KEY (master_type_id) REFERENCES master_type (master_type_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS system_setting (
  setting_id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `key`       VARCHAR(150) NOT NULL,
  value       JSON         NOT NULL,
  description VARCHAR(500) NULL,
  module      VARCHAR(100) NOT NULL DEFAULT 'core',
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_id),
  UNIQUE KEY uk_system_setting_key (`key`),
  KEY idx_system_setting_module (module)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS message_template (
  template_id INT UNSIGNED        NOT NULL AUTO_INCREMENT,
  code        VARCHAR(100)        NOT NULL,
  channel     ENUM('email','sms') NOT NULL DEFAULT 'email',
  subject     VARCHAR(255)        NULL,
  body        TEXT                NOT NULL,
  is_active   TINYINT(1)          NOT NULL DEFAULT 1,
  created_at  DATETIME            NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME            NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (template_id),
  UNIQUE KEY uk_message_template_code (code),
  KEY idx_message_template_channel (channel, is_active)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS message_outbox (
  id             BIGINT UNSIGNED                            NOT NULL AUTO_INCREMENT,
  channel        ENUM('email','sms')                        NOT NULL,
  to_address     VARCHAR(255)                               NOT NULL,
  template_code  VARCHAR(100)                               NULL,
  subject        VARCHAR(255)                               NULL,
  body           TEXT                                       NOT NULL,
  status         ENUM('queued','sent','failed','cancelled') NOT NULL DEFAULT 'queued',
  attempts       INT UNSIGNED                               NOT NULL DEFAULT 0,
  error          TEXT                                       NULL,
  related_entity VARCHAR(100)                               NULL,
  related_id     VARCHAR(100)                               NULL,
  created_at     DATETIME                                   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at        DATETIME                                   NULL,
  PRIMARY KEY (id),
  KEY idx_message_outbox_status (status, created_at),
  KEY idx_message_outbox_related (related_entity, related_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE user_account
  ADD COLUMN password_reset_token VARCHAR(128) NULL AFTER must_change_password,
  ADD COLUMN reset_expires_at DATETIME NULL AFTER password_reset_token,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER last_login,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD KEY idx_user_account_reset_token (password_reset_token);

ALTER TABLE role
  ADD COLUMN description VARCHAR(255) NULL AFTER name,
  ADD COLUMN is_super TINYINT(1) NOT NULL DEFAULT 0 AFTER description,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER is_super;

UPDATE role SET is_super = 1 WHERE name = 'Super Admin';

ALTER TABLE permission
  ADD COLUMN description VARCHAR(255) NULL AFTER module;

ALTER TABLE audit_log
  ADD COLUMN ip VARCHAR(45) NULL AFTER new_value;
