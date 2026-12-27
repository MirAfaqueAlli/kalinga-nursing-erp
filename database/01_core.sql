-- =============================================================================
-- Module 1 — Core: institution, programmes, users and access
-- =============================================================================
-- Tables: institution, department, programme, academic_year, user_account,
--         role, permission, user_role, role_permission, audit_log
-- NOTE: department.head_staff_id FK is added in 12_foreign_keys.sql (circular).

USE nursing_erp;

CREATE TABLE institution (
  institution_id         INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  name                   VARCHAR(255)    NOT NULL,
  council_reg_no         VARCHAR(100)    NULL,
  university_affiliation VARCHAR(255)    NULL,
  address                VARCHAR(500)    NULL,
  phone                  VARCHAR(20)     NULL,
  email                  VARCHAR(255)    NULL,
  logo_url               VARCHAR(500)    NULL,
  PRIMARY KEY (institution_id),
  UNIQUE KEY uk_institution_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE department (
  dept_id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  institution_id  INT UNSIGNED  NOT NULL,
  name            VARCHAR(150)  NOT NULL,
  head_staff_id   INT UNSIGNED  NULL,
  PRIMARY KEY (dept_id),
  UNIQUE KEY uk_department_institution_name (institution_id, name),
  KEY idx_department_head_staff (head_staff_id),
  CONSTRAINT fk_department_institution
    FOREIGN KEY (institution_id) REFERENCES institution (institution_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE programme (
  programme_id     INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  dept_id          INT UNSIGNED  NOT NULL,
  name             VARCHAR(100)  NOT NULL,
  duration_years   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  total_semesters  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  intake_seats     INT UNSIGNED  NOT NULL DEFAULT 0,
  PRIMARY KEY (programme_id),
  KEY idx_programme_dept (dept_id),
  CONSTRAINT fk_programme_department
    FOREIGN KEY (dept_id) REFERENCES department (dept_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE academic_year (
  ay_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  institution_id INT UNSIGNED NOT NULL,
  label         VARCHAR(20)  NOT NULL,
  start_date    DATE         NULL,
  end_date      DATE         NULL,
  is_current    TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (ay_id),
  UNIQUE KEY uk_academic_year_label (institution_id, label),
  KEY idx_academic_year_current (is_current),
  CONSTRAINT fk_academic_year_institution
    FOREIGN KEY (institution_id) REFERENCES institution (institution_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE user_account (
  user_id       INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  username      VARCHAR(100)  NOT NULL,
  password_hash VARCHAR(255)  NOT NULL,
  email         VARCHAR(255)  NULL,
  phone         VARCHAR(20)   NULL,
  status        VARCHAR(30)   NOT NULL DEFAULT 'active',
  last_login    DATETIME      NULL,
  PRIMARY KEY (user_id),
  UNIQUE KEY uk_user_account_username (username),
  UNIQUE KEY uk_user_account_email (email),
  KEY idx_user_account_status (status)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE role (
  role_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name    VARCHAR(100) NOT NULL,
  PRIMARY KEY (role_id),
  UNIQUE KEY uk_role_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE permission (
  permission_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code          VARCHAR(150) NOT NULL,
  module        VARCHAR(100) NULL,
  PRIMARY KEY (permission_id),
  UNIQUE KEY uk_permission_code (code)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE user_role (
  user_id INT UNSIGNED NOT NULL,
  role_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, role_id),
  KEY idx_user_role_role (role_id),
  CONSTRAINT fk_user_role_user
    FOREIGN KEY (user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_user_role_role
    FOREIGN KEY (role_id) REFERENCES role (role_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE role_permission (
  role_id       INT UNSIGNED NOT NULL,
  permission_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  KEY idx_role_permission_permission (permission_id),
  CONSTRAINT fk_role_permission_role
    FOREIGN KEY (role_id) REFERENCES role (role_id),
  CONSTRAINT fk_role_permission_permission
    FOREIGN KEY (permission_id) REFERENCES permission (permission_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE audit_log (
  log_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     INT UNSIGNED    NULL,
  action      VARCHAR(100)    NOT NULL,
  entity_name VARCHAR(100)    NOT NULL,
  entity_id   VARCHAR(100)    NULL,
  old_value   JSON            NULL,
  new_value   JSON            NULL,
  occurred_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (log_id),
  KEY idx_audit_log_user (user_id),
  KEY idx_audit_log_entity (entity_name, entity_id),
  KEY idx_audit_log_occurred_at (occurred_at),
  CONSTRAINT fk_audit_log_user
    FOREIGN KEY (user_id) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
