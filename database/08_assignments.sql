-- =============================================================================
-- Module 7 — Assignments
-- =============================================================================
-- Tables: assignment, assignment_submission

USE nursing_erp;

CREATE TABLE assignment (
  assignment_id   INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  offering_id     INT UNSIGNED  NOT NULL,
  created_by      INT UNSIGNED  NOT NULL,
  title           VARCHAR(255)  NOT NULL,
  description     TEXT          NULL,
  assignment_type VARCHAR(50)   NULL,
  due_date        DATE          NULL,
  max_marks       INT UNSIGNED  NOT NULL DEFAULT 0,
  file_url        VARCHAR(500)  NULL,
  PRIMARY KEY (assignment_id),
  KEY idx_assignment_offering (offering_id),
  KEY idx_assignment_created_by (created_by),
  KEY idx_assignment_due_date (due_date),
  CONSTRAINT fk_assignment_offering
    FOREIGN KEY (offering_id) REFERENCES course_offering (offering_id),
  CONSTRAINT fk_assignment_created_by
    FOREIGN KEY (created_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE assignment_submission (
  submission_id INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  assignment_id INT UNSIGNED   NOT NULL,
  enrollment_id INT UNSIGNED   NOT NULL,
  submitted_on  DATETIME       NULL,
  file_url      VARCHAR(500)   NULL,
  marks         DECIMAL(5, 2)  NULL,
  feedback      TEXT           NULL,
  status        VARCHAR(30)    NOT NULL DEFAULT 'submitted',
  PRIMARY KEY (submission_id),
  UNIQUE KEY uk_assignment_submission (assignment_id, enrollment_id),
  KEY idx_assignment_submission_enrollment (enrollment_id),
  KEY idx_assignment_submission_status (status),
  CONSTRAINT fk_assignment_submission_assignment
    FOREIGN KEY (assignment_id) REFERENCES assignment (assignment_id),
  CONSTRAINT fk_assignment_submission_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
