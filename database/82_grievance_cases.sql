-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 82 — Grievances: who it is about, paper letters, photos
-- =============================================================================
-- grievance_case  one row per grievance:
--                 received_on     the day it was written, or a letter came in
--                 opened_on       the day the waiting days count from (again after a reopening)
--                 about_*         the staff member it is about: they never see it.
--                                 about_head = 1: about the Principal, only the super admins see it
--                 entered_by      the office person who typed a paper letter in; from_* says who
--                                 wrote it (all empty: the letter had no name). When the writer has
--                                 no login, grievance.raised_by holds the office person too.
-- grievance_file  photos and scanned letters
-- grievance.case.enter  the Office Staff type in paper letters; they can't read the cases
--
-- Only adds; safe to run again. Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS grievance_case (
  grievance_id    INT UNSIGNED NOT NULL,
  received_on     DATE         NOT NULL,
  opened_on       DATE         NOT NULL,
  about_staff_id  INT UNSIGNED NULL,
  about_user_id   INT UNSIGNED NULL,
  about_head      TINYINT(1)   NOT NULL DEFAULT 0,
  entered_by      INT UNSIGNED NULL,
  from_student_id INT UNSIGNED NULL,
  from_staff_id   INT UNSIGNED NULL,
  from_name       VARCHAR(150) NULL,
  PRIMARY KEY (grievance_id),
  KEY idx_grievance_case_received (received_on),
  KEY idx_grievance_case_about_staff (about_staff_id),
  KEY idx_grievance_case_about_user (about_user_id),
  KEY idx_grievance_case_entered (entered_by),
  KEY idx_grievance_case_student (from_student_id),
  KEY idx_grievance_case_staff (from_staff_id),
  CONSTRAINT fk_grievance_case_grievance   FOREIGN KEY (grievance_id) REFERENCES grievance (grievance_id),
  CONSTRAINT fk_grievance_case_about_staff FOREIGN KEY (about_staff_id) REFERENCES staff (staff_id),
  CONSTRAINT fk_grievance_case_about_user  FOREIGN KEY (about_user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_grievance_case_entered     FOREIGN KEY (entered_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_grievance_case_student     FOREIGN KEY (from_student_id) REFERENCES student (student_id),
  CONSTRAINT fk_grievance_case_staff       FOREIGN KEY (from_staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS grievance_file (
  file_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  grievance_id INT UNSIGNED NOT NULL,
  update_id    INT UNSIGNED NULL,
  file_url     VARCHAR(255) NOT NULL,
  PRIMARY KEY (file_id),
  UNIQUE KEY uk_grievance_file_url (file_url),
  KEY idx_grievance_file_grievance (grievance_id),
  KEY idx_grievance_file_update (update_id),
  CONSTRAINT fk_grievance_file_grievance FOREIGN KEY (grievance_id) REFERENCES grievance (grievance_id),
  CONSTRAINT fk_grievance_file_update    FOREIGN KEY (update_id) REFERENCES grievance_update (update_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

-- Grievances from before (times are kept in UTC, the days are India's).
INSERT IGNORE INTO grievance_case (grievance_id, received_on, opened_on)
SELECT grievance_id, DATE(DATE_ADD(created_at, INTERVAL 330 MINUTE)), DATE(DATE_ADD(created_at, INTERVAL 330 MINUTE))
FROM grievance;

INSERT INTO permission (code, module, description)
SELECT 'grievance.case.enter', 'grievance', 'Type in a grievance that came on paper (without seeing the other grievances)'
WHERE NOT EXISTS (SELECT 1 FROM permission WHERE code = 'grievance.case.enter');

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code = 'grievance.case.enter'
WHERE r.name IN ('Principal', 'Vice-Principal', 'Office Staff') OR r.is_super = 1;
