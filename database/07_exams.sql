-- =============================================================================
-- Module 6 — Exams, marks, results and re-evaluation
-- =============================================================================
-- Tables: exam_type, exam, exam_schedule, invigilation_duty, hall_ticket,
--         mark, grade_scale, result, reevaluation_request,
--         supplementary_registration, marksheet

USE nursing_erp;

CREATE TABLE exam_type (
  exam_type_id INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  name         VARCHAR(100)   NOT NULL,
  weightage    DECIMAL(5, 2)  NULL,
  PRIMARY KEY (exam_type_id),
  UNIQUE KEY uk_exam_type_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE exam (
  exam_id      INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  ay_id        INT UNSIGNED  NOT NULL,
  batch_id     INT UNSIGNED  NOT NULL,
  exam_type_id INT UNSIGNED  NOT NULL,
  semester_no  TINYINT UNSIGNED NOT NULL,
  name         VARCHAR(255)  NOT NULL,
  start_date   DATE          NULL,
  end_date     DATE          NULL,
  status       VARCHAR(30)   NOT NULL DEFAULT 'scheduled',
  PRIMARY KEY (exam_id),
  KEY idx_exam_ay (ay_id),
  KEY idx_exam_batch (batch_id),
  KEY idx_exam_type (exam_type_id),
  KEY idx_exam_status (status),
  CONSTRAINT fk_exam_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id),
  CONSTRAINT fk_exam_batch
    FOREIGN KEY (batch_id) REFERENCES batch (batch_id),
  CONSTRAINT fk_exam_type
    FOREIGN KEY (exam_type_id) REFERENCES exam_type (exam_type_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE exam_schedule (
  schedule_id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  exam_id      INT UNSIGNED NOT NULL,
  offering_id  INT UNSIGNED NOT NULL,
  room_id      INT UNSIGNED NULL,
  exam_date    DATE         NULL,
  start_time   TIME         NULL,
  duration_min INT UNSIGNED NOT NULL DEFAULT 0,
  max_marks    INT UNSIGNED NOT NULL DEFAULT 0,
  pass_marks   INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (schedule_id),
  KEY idx_exam_schedule_exam (exam_id),
  KEY idx_exam_schedule_offering (offering_id),
  KEY idx_exam_schedule_room (room_id),
  KEY idx_exam_schedule_date (exam_date),
  CONSTRAINT fk_exam_schedule_exam
    FOREIGN KEY (exam_id) REFERENCES exam (exam_id),
  CONSTRAINT fk_exam_schedule_offering
    FOREIGN KEY (offering_id) REFERENCES course_offering (offering_id),
  CONSTRAINT fk_exam_schedule_room
    FOREIGN KEY (room_id) REFERENCES room (room_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE invigilation_duty (
  schedule_id INT UNSIGNED NOT NULL,
  staff_id    INT UNSIGNED NOT NULL,
  role        VARCHAR(30)  NULL,
  PRIMARY KEY (schedule_id, staff_id),
  KEY idx_invigilation_duty_staff (staff_id),
  CONSTRAINT fk_invigilation_duty_schedule
    FOREIGN KEY (schedule_id) REFERENCES exam_schedule (schedule_id),
  CONSTRAINT fk_invigilation_duty_staff
    FOREIGN KEY (staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE hall_ticket (
  ticket_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  exam_id       INT UNSIGNED NOT NULL,
  enrollment_id INT UNSIGNED NOT NULL,
  is_eligible   TINYINT(1)   NOT NULL DEFAULT 1,
  block_reason  VARCHAR(255) NULL,
  issued_on     DATE         NULL,
  PRIMARY KEY (ticket_id),
  UNIQUE KEY uk_hall_ticket (exam_id, enrollment_id),
  KEY idx_hall_ticket_enrollment (enrollment_id),
  CONSTRAINT fk_hall_ticket_exam
    FOREIGN KEY (exam_id) REFERENCES exam (exam_id),
  CONSTRAINT fk_hall_ticket_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE mark (
  mark_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  schedule_id    INT UNSIGNED    NOT NULL,
  enrollment_id  INT UNSIGNED    NOT NULL,
  marks_obtained DECIMAL(5, 2)   NULL,
  is_absent      TINYINT(1)      NOT NULL DEFAULT 0,
  entered_by     INT UNSIGNED    NULL,
  is_locked      TINYINT(1)      NOT NULL DEFAULT 0,
  entered_on     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (mark_id),
  UNIQUE KEY uk_mark (schedule_id, enrollment_id),
  KEY idx_mark_enrollment (enrollment_id),
  KEY idx_mark_entered_by (entered_by),
  CONSTRAINT fk_mark_schedule
    FOREIGN KEY (schedule_id) REFERENCES exam_schedule (schedule_id),
  CONSTRAINT fk_mark_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_mark_entered_by
    FOREIGN KEY (entered_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE grade_scale (
  grade_id    INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  min_pct     DECIMAL(5, 2)  NOT NULL,
  max_pct     DECIMAL(5, 2)  NOT NULL,
  grade       VARCHAR(10)    NOT NULL,
  grade_point DECIMAL(3, 2)  NULL,
  PRIMARY KEY (grade_id),
  KEY idx_grade_scale_range (min_pct, max_pct)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE result (
  result_id     INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  exam_id       INT UNSIGNED    NOT NULL,
  enrollment_id INT UNSIGNED    NOT NULL,
  grade_id      INT UNSIGNED    NULL,
  total_marks   DECIMAL(8, 2)   NULL,
  percentage    DECIMAL(5, 2)   NULL,
  sgpa          DECIMAL(4, 2)   NULL,
  cgpa          DECIMAL(4, 2)   NULL,
  status        VARCHAR(30)     NOT NULL DEFAULT 'pass',
  published_on  DATE            NULL,
  PRIMARY KEY (result_id),
  UNIQUE KEY uk_result (exam_id, enrollment_id),
  KEY idx_result_enrollment (enrollment_id),
  KEY idx_result_grade (grade_id),
  KEY idx_result_status (status),
  CONSTRAINT fk_result_exam
    FOREIGN KEY (exam_id) REFERENCES exam (exam_id),
  CONSTRAINT fk_result_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_result_grade
    FOREIGN KEY (grade_id) REFERENCES grade_scale (grade_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE reevaluation_request (
  request_id     INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  mark_id        BIGINT UNSIGNED NOT NULL,
  enrollment_id  INT UNSIGNED    NOT NULL,
  invoice_id     INT UNSIGNED    NULL,
  request_type   VARCHAR(30)     NOT NULL,
  reason         VARCHAR(255)    NULL,
  old_marks      DECIMAL(5, 2)   NULL,
  new_marks      DECIMAL(5, 2)   NULL,
  status         VARCHAR(30)     NOT NULL DEFAULT 'pending',
  reviewed_by    INT UNSIGNED    NULL,
  decided_on     DATE            NULL,
  PRIMARY KEY (request_id),
  KEY idx_reevaluation_mark (mark_id),
  KEY idx_reevaluation_enrollment (enrollment_id),
  KEY idx_reevaluation_invoice (invoice_id),
  KEY idx_reevaluation_status (status),
  CONSTRAINT fk_reevaluation_mark
    FOREIGN KEY (mark_id) REFERENCES mark (mark_id),
  CONSTRAINT fk_reevaluation_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_reevaluation_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoice (invoice_id),
  CONSTRAINT fk_reevaluation_reviewed_by
    FOREIGN KEY (reviewed_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE supplementary_registration (
  reg_id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id INT UNSIGNED NOT NULL,
  schedule_id   INT UNSIGNED NOT NULL,
  invoice_id    INT UNSIGNED NULL,
  status        VARCHAR(30)  NOT NULL DEFAULT 'registered',
  PRIMARY KEY (reg_id),
  UNIQUE KEY uk_supplementary (enrollment_id, schedule_id),
  KEY idx_supplementary_schedule (schedule_id),
  KEY idx_supplementary_invoice (invoice_id),
  CONSTRAINT fk_supplementary_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_supplementary_schedule
    FOREIGN KEY (schedule_id) REFERENCES exam_schedule (schedule_id),
  CONSTRAINT fk_supplementary_invoice
    FOREIGN KEY (invoice_id) REFERENCES invoice (invoice_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE marksheet (
  marksheet_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  result_id    INT UNSIGNED NOT NULL,
  serial_no    VARCHAR(50)  NOT NULL,
  issued_on    DATE         NULL,
  PRIMARY KEY (marksheet_id),
  UNIQUE KEY uk_marksheet_result (result_id),
  UNIQUE KEY uk_marksheet_serial (serial_no),
  CONSTRAINT fk_marksheet_result
    FOREIGN KEY (result_id) REFERENCES result (result_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
