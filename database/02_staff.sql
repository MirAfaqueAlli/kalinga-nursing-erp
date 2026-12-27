-- =============================================================================
-- Module 3 — Staff and faculty
-- =============================================================================
-- Tables: designation, staff, faculty_profile, faculty_qualification,
--         staff_attendance, leave_type, staff_leave, payroll
-- Placed before students because batch.coordinator_staff_id references staff.

USE nursing_erp;

CREATE TABLE designation (
  designation_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title          VARCHAR(150) NOT NULL,
  category       VARCHAR(100) NULL,
  PRIMARY KEY (designation_id),
  UNIQUE KEY uk_designation_title (title)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE staff (
  staff_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        INT UNSIGNED NULL,
  dept_id        INT UNSIGNED NOT NULL,
  designation_id INT UNSIGNED NOT NULL,
  employee_code  VARCHAR(50)  NOT NULL,
  name           VARCHAR(255) NOT NULL,
  staff_type     VARCHAR(30)  NOT NULL DEFAULT 'teaching',
  join_date      DATE         NULL,
  status         VARCHAR(30)  NOT NULL DEFAULT 'active',
  PRIMARY KEY (staff_id),
  UNIQUE KEY uk_staff_employee_code (employee_code),
  UNIQUE KEY uk_staff_user (user_id),
  KEY idx_staff_dept (dept_id),
  KEY idx_staff_designation (designation_id),
  KEY idx_staff_status (status),
  CONSTRAINT fk_staff_user
    FOREIGN KEY (user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_staff_department
    FOREIGN KEY (dept_id) REFERENCES department (dept_id),
  CONSTRAINT fk_staff_designation
    FOREIGN KEY (designation_id) REFERENCES designation (designation_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE faculty_profile (
  staff_id                INT UNSIGNED NOT NULL,
  council_faculty_reg_no  VARCHAR(100) NULL,
  specialization          VARCHAR(150) NULL,
  experience_years        INT UNSIGNED NOT NULL DEFAULT 0,
  is_clinical_instructor  TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (staff_id),
  CONSTRAINT fk_faculty_profile_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE faculty_qualification (
  qual_id     INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  staff_id    INT UNSIGNED  NOT NULL,
  degree      VARCHAR(200)  NOT NULL,
  university  VARCHAR(255)  NULL,
  year_passed SMALLINT UNSIGNED NULL,
  PRIMARY KEY (qual_id),
  KEY idx_faculty_qualification_staff (staff_id),
  CONSTRAINT fk_faculty_qualification_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE staff_attendance (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  staff_id   INT UNSIGNED NOT NULL,
  work_date  DATE         NOT NULL,
  in_time    TIME         NULL,
  out_time   TIME         NULL,
  status     VARCHAR(30)  NOT NULL DEFAULT 'present',
  PRIMARY KEY (id),
  UNIQUE KEY uk_staff_attendance (staff_id, work_date),
  CONSTRAINT fk_staff_attendance_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE leave_type (
  leave_type_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(100) NOT NULL,
  days_per_year INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (leave_type_id),
  UNIQUE KEY uk_leave_type_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE staff_leave (
  leave_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  staff_id      INT UNSIGNED NOT NULL,
  leave_type_id INT UNSIGNED NOT NULL,
  from_date     DATE         NOT NULL,
  to_date       DATE         NOT NULL,
  status        VARCHAR(30)  NOT NULL DEFAULT 'pending',
  approved_by   INT UNSIGNED NULL,
  PRIMARY KEY (leave_id),
  KEY idx_staff_leave_staff (staff_id),
  KEY idx_staff_leave_type (leave_type_id),
  KEY idx_staff_leave_status (status),
  KEY idx_staff_leave_approved_by (approved_by),
  CONSTRAINT fk_staff_leave_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id),
  CONSTRAINT fk_staff_leave_type
    FOREIGN KEY (leave_type_id) REFERENCES leave_type (leave_type_id),
  CONSTRAINT fk_staff_leave_approved_by
    FOREIGN KEY (approved_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE payroll (
  payroll_id  INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  staff_id    INT UNSIGNED    NOT NULL,
  pay_month   CHAR(7)         NOT NULL,
  basic       DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  allowances  DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  deductions  DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  net_pay     DECIMAL(12, 2)  NOT NULL DEFAULT 0,
  paid_on     DATE            NULL,
  PRIMARY KEY (payroll_id),
  UNIQUE KEY uk_payroll_staff_month (staff_id, pay_month),
  CONSTRAINT fk_payroll_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
