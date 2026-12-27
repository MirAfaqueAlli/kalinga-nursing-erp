-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 90 — Columns the live database got without a file
-- =============================================================================
-- department.head_user_id            the head is a login, not a staff record
-- previous_education.board_name      the board as typed
-- admission_application.submitted_via, index on email, applicant_login_code
--                                    from the first admissions build; unused now
--
-- A database that has them already (the college's own) isn't changed. On a new
-- one department.head_staff_id is replaced, and a head already set is kept.
-- Safe to run again.
-- =============================================================================

USE nursing_erp;

-- department.head_user_id ------------------------------------------------------
SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'department' AND column_name = 'head_user_id');
SET @q = IF(@has = 0, 'ALTER TABLE department ADD COLUMN head_user_id INT UNSIGNED NULL AFTER name', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @old = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'department' AND column_name = 'head_staff_id');
SET @q = IF(@old = 1, 'UPDATE department d JOIN staff s ON s.staff_id = d.head_staff_id SET d.head_user_id = s.user_id WHERE d.head_user_id IS NULL', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @fk = (SELECT COUNT(*) FROM information_schema.table_constraints
           WHERE table_schema = DATABASE() AND table_name = 'department' AND constraint_name = 'fk_department_head_staff');
SET @q = IF(@fk = 1, 'ALTER TABLE department DROP FOREIGN KEY fk_department_head_staff', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @q = IF(@old = 1, 'ALTER TABLE department DROP INDEX idx_department_head_staff, DROP COLUMN head_staff_id', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @ix = (SELECT COUNT(*) FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = 'department' AND index_name = 'idx_department_head_staff');
SET @q = IF(@ix = 0, 'ALTER TABLE department ADD KEY idx_department_head_staff (head_user_id)', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @fk = (SELECT COUNT(*) FROM information_schema.table_constraints
           WHERE table_schema = DATABASE() AND table_name = 'department' AND constraint_name = 'fk_department_head_user');
SET @q = IF(@fk = 0, 'ALTER TABLE department ADD CONSTRAINT fk_department_head_user FOREIGN KEY (head_user_id) REFERENCES user_account (user_id)', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

-- previous_education.board_name ------------------------------------------------
SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'previous_education' AND column_name = 'board_name');
SET @q = IF(@has = 0, 'ALTER TABLE previous_education ADD COLUMN board_name VARCHAR(255) NULL AFTER board_id', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

-- admission_application --------------------------------------------------------
SET @has = (SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'admission_application' AND column_name = 'submitted_via');
SET @q = IF(@has = 0, 'ALTER TABLE admission_application ADD COLUMN submitted_via VARCHAR(10) NOT NULL DEFAULT ''office'' AFTER status', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

SET @ix = (SELECT COUNT(*) FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = 'admission_application' AND index_name = 'idx_app_email');
SET @q = IF(@ix = 0, 'ALTER TABLE admission_application ADD KEY idx_app_email (email)', 'DO 0');
PREPARE s FROM @q; EXECUTE s; DEALLOCATE PREPARE s;

CREATE TABLE IF NOT EXISTS applicant_login_code (
  code_id     INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  email       VARCHAR(255)     NOT NULL,
  code_hash   CHAR(64)         NOT NULL,
  expires_at  DATETIME         NOT NULL,
  attempts    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  consumed_at DATETIME         NULL,
  request_ip  VARCHAR(45)      NULL,
  created_at  DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (code_id),
  KEY idx_applicant_code_email (email, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
