-- =============================================================================
-- Migration C4: Staff and staff leave
-- =============================================================================
-- Creates:
--   leave_entitlement, leave_balance
-- Extends (additive):
--   staff                 : gender, gender_id, dob, phone, email, address, photo_url, staff_type_id, audit cols
--   faculty_profile       : created_at, updated_at
--   faculty_qualification : file_url, is_active, audit cols
--   leave_type            : applies_to, applies_to_id (FK -> master_value), is_active, audit cols
--   staff_leave           : ay_id, days, half_day, half_day_slot, reason, document_url,
--                           requires_principal, hod_approved_by, hod_decided_on,
--                           decided_on, decision_note, audit cols
-- Note: department.head_staff_id -> staff (12_foreign_keys.sql) and
--       batch.coordinator_staff_id -> staff (03_students.sql) already exist.
-- =============================================================================

USE nursing_erp;

ALTER TABLE staff
  ADD COLUMN gender VARCHAR(20) NULL AFTER name,
  ADD COLUMN gender_id INT UNSIGNED NULL AFTER gender,
  ADD COLUMN dob DATE NULL AFTER gender_id,
  ADD COLUMN phone VARCHAR(20) NULL AFTER dob,
  ADD COLUMN email VARCHAR(255) NULL AFTER phone,
  ADD COLUMN address VARCHAR(500) NULL AFTER email,
  ADD COLUMN photo_url VARCHAR(500) NULL AFTER address,
  ADD COLUMN staff_type_id INT UNSIGNED NULL AFTER staff_type,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER status,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_staff_type_master (staff_type_id),
  ADD KEY idx_staff_gender_master (gender_id),
  ADD CONSTRAINT fk_staff_type_master
    FOREIGN KEY (staff_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_staff_gender_master
    FOREIGN KEY (gender_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_staff_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

UPDATE staff s
INNER JOIN master_type mt ON mt.code = 'staff_type'
INNER JOIN master_value mv
  ON mv.master_type_id = mt.master_type_id
  AND (
    LOWER(mv.code) = LOWER(REPLACE(TRIM(s.staff_type), ' ', '_'))
    OR LOWER(mv.label) = LOWER(TRIM(s.staff_type))
  )
SET s.staff_type_id = mv.value_id
WHERE s.staff_type IS NOT NULL AND s.staff_type_id IS NULL;

ALTER TABLE faculty_profile
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

ALTER TABLE faculty_qualification
  ADD COLUMN file_url VARCHAR(500) NULL AFTER year_passed,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER file_url,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_faculty_qual_active (staff_id, is_active),
  ADD CONSTRAINT fk_faculty_qual_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE leave_type
  ADD COLUMN applies_to VARCHAR(30) NOT NULL DEFAULT 'staff' AFTER days_per_year,
  ADD COLUMN applies_to_id INT UNSIGNED NULL AFTER applies_to,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER applies_to_id,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_leave_type_active (is_active, applies_to_id),
  ADD CONSTRAINT fk_leave_type_applies_master
    FOREIGN KEY (applies_to_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_leave_type_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

UPDATE leave_type lt
INNER JOIN master_type mt ON mt.code = 'leave_applies_to'
INNER JOIN master_value mv
  ON mv.master_type_id = mt.master_type_id
  AND LOWER(mv.code) = LOWER(TRIM(lt.applies_to))
SET lt.applies_to_id = mv.value_id
WHERE lt.applies_to_id IS NULL;

CREATE TABLE IF NOT EXISTS leave_entitlement (
  id                   INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  leave_type_id        INT UNSIGNED     NOT NULL,
  ay_id                INT UNSIGNED     NOT NULL,
  designation_id       INT UNSIGNED     NULL,
  programme_id         INT UNSIGNED     NULL,
  year_no              TINYINT UNSIGNED NULL,
  allowed_days         DECIMAL(5, 2)    NOT NULL DEFAULT 0.00,
  carry_forward_days   DECIMAL(5, 2)    NOT NULL DEFAULT 0.00,
  max_consecutive_days DECIMAL(5, 2)    NULL,
  min_notice_days      INT UNSIGNED     NOT NULL DEFAULT 0,
  requires_document    TINYINT(1)       NOT NULL DEFAULT 0,
  half_day_allowed     TINYINT(1)       NOT NULL DEFAULT 0,
  allow_exceed         TINYINT(1)       NOT NULL DEFAULT 0,
  is_active            TINYINT(1)       NOT NULL DEFAULT 1,
  created_at           DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by           INT UNSIGNED     NULL,
  PRIMARY KEY (id),
  KEY idx_leave_entitlement_staff (ay_id, designation_id, leave_type_id, is_active),
  KEY idx_leave_entitlement_student (ay_id, programme_id, year_no, leave_type_id),
  CONSTRAINT fk_leave_entitlement_type
    FOREIGN KEY (leave_type_id) REFERENCES leave_type (leave_type_id),
  CONSTRAINT fk_leave_entitlement_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id),
  CONSTRAINT fk_leave_entitlement_designation
    FOREIGN KEY (designation_id) REFERENCES designation (designation_id),
  CONSTRAINT fk_leave_entitlement_programme
    FOREIGN KEY (programme_id) REFERENCES programme (programme_id),
  CONSTRAINT fk_leave_entitlement_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS leave_balance (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  person_type   VARCHAR(20)   NOT NULL,
  staff_id      INT UNSIGNED  NULL,
  enrollment_id INT UNSIGNED  NULL,
  ay_id         INT UNSIGNED  NOT NULL,
  leave_type_id INT UNSIGNED  NOT NULL,
  allowed_days  DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  availed_days  DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by    INT UNSIGNED  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_leave_balance_staff (person_type, staff_id, ay_id, leave_type_id),
  UNIQUE KEY uk_leave_balance_student (person_type, enrollment_id, ay_id, leave_type_id),
  KEY idx_leave_balance_ay (ay_id, leave_type_id),
  CONSTRAINT fk_leave_balance_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id),
  CONSTRAINT fk_leave_balance_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_leave_balance_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id),
  CONSTRAINT fk_leave_balance_type
    FOREIGN KEY (leave_type_id) REFERENCES leave_type (leave_type_id),
  CONSTRAINT fk_leave_balance_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE staff_leave
  ADD COLUMN ay_id INT UNSIGNED NULL AFTER leave_type_id,
  ADD COLUMN days DECIMAL(5, 2) NOT NULL DEFAULT 1.00 AFTER to_date,
  ADD COLUMN half_day TINYINT(1) NOT NULL DEFAULT 0 AFTER days,
  ADD COLUMN half_day_slot VARCHAR(20) NULL AFTER half_day,
  ADD COLUMN reason TEXT NULL AFTER half_day_slot,
  ADD COLUMN document_url VARCHAR(500) NULL AFTER reason,
  ADD COLUMN requires_principal TINYINT(1) NOT NULL DEFAULT 0 AFTER approved_by,
  ADD COLUMN hod_approved_by INT UNSIGNED NULL AFTER requires_principal,
  ADD COLUMN hod_decided_on DATETIME NULL AFTER hod_approved_by,
  ADD COLUMN decided_on DATETIME NULL AFTER hod_decided_on,
  ADD COLUMN decision_note VARCHAR(500) NULL AFTER decided_on,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER decision_note,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_staff_leave_ay (ay_id, status),
  ADD KEY idx_staff_leave_dates (staff_id, status, from_date, to_date),
  ADD KEY idx_staff_leave_hod_approved_by (hod_approved_by),
  ADD CONSTRAINT fk_staff_leave_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id),
  ADD CONSTRAINT fk_staff_leave_hod_approved_by
    FOREIGN KEY (hod_approved_by) REFERENCES staff (staff_id),
  ADD CONSTRAINT fk_staff_leave_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

UPDATE staff_leave sl
SET sl.days = CASE
  WHEN sl.half_day = 1 THEN 0.50
  ELSE GREATEST(1, DATEDIFF(sl.to_date, sl.from_date) + 1)
END;
