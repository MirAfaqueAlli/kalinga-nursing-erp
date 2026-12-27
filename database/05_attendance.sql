-- =============================================================================
-- Module 5 — Attendance: total and subject-wise
-- =============================================================================
-- Tables: attendance_session, attendance_record, student_leave_request,
--         attendance_summary

USE nursing_erp;

CREATE TABLE attendance_session (
  session_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slot_id      INT UNSIGNED NOT NULL,
  session_date DATE         NOT NULL,
  taken_by     INT UNSIGNED NULL,
  session_type VARCHAR(30)  NULL,
  is_locked    TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (session_id),
  UNIQUE KEY uk_attendance_session (slot_id, session_date),
  KEY idx_attendance_session_taken_by (taken_by),
  KEY idx_attendance_session_date (session_date),
  CONSTRAINT fk_attendance_session_slot
    FOREIGN KEY (slot_id) REFERENCES timetable_slot (slot_id),
  CONSTRAINT fk_attendance_session_taken_by
    FOREIGN KEY (taken_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE attendance_record (
  record_id     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id    INT UNSIGNED    NOT NULL,
  enrollment_id INT UNSIGNED    NOT NULL,
  status        VARCHAR(30)     NOT NULL DEFAULT 'present',
  remark        VARCHAR(255)    NULL,
  PRIMARY KEY (record_id),
  UNIQUE KEY uk_attendance_record (session_id, enrollment_id),
  KEY idx_attendance_record_enrollment (enrollment_id),
  KEY idx_attendance_record_status (status),
  CONSTRAINT fk_attendance_record_session
    FOREIGN KEY (session_id) REFERENCES attendance_session (session_id),
  CONSTRAINT fk_attendance_record_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE student_leave_request (
  leave_id      INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  enrollment_id INT UNSIGNED  NOT NULL,
  leave_type    VARCHAR(30)   NOT NULL,
  from_date     DATE          NOT NULL,
  to_date       DATE          NOT NULL,
  reason        VARCHAR(255)  NULL,
  document_url  VARCHAR(500)  NULL,
  status        VARCHAR(30)   NOT NULL DEFAULT 'pending',
  approved_by   INT UNSIGNED  NULL,
  PRIMARY KEY (leave_id),
  KEY idx_student_leave_enrollment (enrollment_id),
  KEY idx_student_leave_status (status),
  KEY idx_student_leave_approved_by (approved_by),
  CONSTRAINT fk_student_leave_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_student_leave_approved_by
    FOREIGN KEY (approved_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE attendance_summary (
  enrollment_id       INT UNSIGNED   NOT NULL,
  offering_id         INT UNSIGNED   NOT NULL,
  classes_held        INT UNSIGNED   NOT NULL DEFAULT 0,
  classes_attended    INT UNSIGNED   NOT NULL DEFAULT 0,
  percentage          DECIMAL(5, 2)  NULL,
  is_eligible_for_exam TINYINT(1)     NOT NULL DEFAULT 1,
  PRIMARY KEY (enrollment_id, offering_id),
  KEY idx_attendance_summary_offering (offering_id),
  CONSTRAINT fk_attendance_summary_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_attendance_summary_offering
    FOREIGN KEY (offering_id) REFERENCES course_offering (offering_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
