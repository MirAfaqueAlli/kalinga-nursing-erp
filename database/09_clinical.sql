-- =============================================================================
-- Module 8 — Clinical training
-- =============================================================================
-- Tables: hospital, clinical_area, clinical_posting, clinical_attendance,
--         procedure_master, procedure_log, case_study, clinical_evaluation

USE nursing_erp;

CREATE TABLE hospital (
  hospital_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name            VARCHAR(255) NOT NULL,
  hospital_type   VARCHAR(50)  NULL,
  address         VARCHAR(500) NULL,
  bed_count       INT UNSIGNED NOT NULL DEFAULT 0,
  mou_valid_till  DATE         NULL,
  contact_person  VARCHAR(255) NULL,
  PRIMARY KEY (hospital_id),
  UNIQUE KEY uk_hospital_name (name)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE clinical_area (
  area_id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  hospital_id      INT UNSIGNED NOT NULL,
  name             VARCHAR(150) NOT NULL,
  specialty        VARCHAR(150) NULL,
  student_capacity INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (area_id),
  KEY idx_clinical_area_hospital (hospital_id),
  CONSTRAINT fk_clinical_area_hospital
    FOREIGN KEY (hospital_id) REFERENCES hospital (hospital_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE clinical_posting (
  posting_id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id        INT UNSIGNED NOT NULL,
  area_id              INT UNSIGNED NOT NULL,
  supervisor_staff_id  INT UNSIGNED NULL,
  start_date           DATE         NULL,
  end_date             DATE         NULL,
  shift                VARCHAR(30)  NULL,
  hours_required       INT UNSIGNED NOT NULL DEFAULT 0,
  hours_completed      INT UNSIGNED NOT NULL DEFAULT 0,
  status               VARCHAR(30)  NOT NULL DEFAULT 'active',
  PRIMARY KEY (posting_id),
  KEY idx_clinical_posting_enrollment (enrollment_id),
  KEY idx_clinical_posting_area (area_id),
  KEY idx_clinical_posting_supervisor (supervisor_staff_id),
  KEY idx_clinical_posting_status (status),
  CONSTRAINT fk_clinical_posting_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_clinical_posting_area
    FOREIGN KEY (area_id) REFERENCES clinical_area (area_id),
  CONSTRAINT fk_clinical_posting_supervisor
    FOREIGN KEY (supervisor_staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE clinical_attendance (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  posting_id INT UNSIGNED NOT NULL,
  duty_date  DATE         NOT NULL,
  status     VARCHAR(30)  NOT NULL DEFAULT 'present',
  marked_by  INT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_clinical_attendance (posting_id, duty_date),
  KEY idx_clinical_attendance_marked_by (marked_by),
  CONSTRAINT fk_clinical_attendance_posting
    FOREIGN KEY (posting_id) REFERENCES clinical_posting (posting_id),
  CONSTRAINT fk_clinical_attendance_marked_by
    FOREIGN KEY (marked_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE procedure_master (
  procedure_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id      INT UNSIGNED NOT NULL,
  name           VARCHAR(255) NOT NULL,
  category       VARCHAR(100) NULL,
  required_count INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (procedure_id),
  KEY idx_procedure_master_course (course_id),
  CONSTRAINT fk_procedure_master_course
    FOREIGN KEY (course_id) REFERENCES course (course_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE procedure_log (
  log_id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  posting_id       INT UNSIGNED    NOT NULL,
  procedure_id     INT UNSIGNED    NOT NULL,
  performed_on     DATE            NULL,
  performance_level VARCHAR(30)    NULL,
  patient_ref      VARCHAR(150)    NULL,
  verified_by      INT UNSIGNED    NULL,
  remarks          VARCHAR(255)    NULL,
  PRIMARY KEY (log_id),
  KEY idx_procedure_log_posting (posting_id),
  KEY idx_procedure_log_procedure (procedure_id),
  KEY idx_procedure_log_verified_by (verified_by),
  CONSTRAINT fk_procedure_log_posting
    FOREIGN KEY (posting_id) REFERENCES clinical_posting (posting_id),
  CONSTRAINT fk_procedure_log_procedure
    FOREIGN KEY (procedure_id) REFERENCES procedure_master (procedure_id),
  CONSTRAINT fk_procedure_log_verified_by
    FOREIGN KEY (verified_by) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE case_study (
  case_id             INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  posting_id          INT UNSIGNED  NOT NULL,
  work_type           VARCHAR(50)   NULL,
  title               VARCHAR(255)  NOT NULL,
  submitted_on        DATE          NULL,
  marks               DECIMAL(5, 2) NULL,
  evaluator_staff_id  INT UNSIGNED  NULL,
  PRIMARY KEY (case_id),
  KEY idx_case_study_posting (posting_id),
  KEY idx_case_study_evaluator (evaluator_staff_id),
  CONSTRAINT fk_case_study_posting
    FOREIGN KEY (posting_id) REFERENCES clinical_posting (posting_id),
  CONSTRAINT fk_case_study_evaluator
    FOREIGN KEY (evaluator_staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE clinical_evaluation (
  eval_id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  posting_id         INT UNSIGNED  NOT NULL,
  evaluator_staff_id INT UNSIGNED  NOT NULL,
  eval_date          DATE          NULL,
  score              DECIMAL(6, 2) NULL,
  max_score          DECIMAL(6, 2) NULL,
  comments           TEXT          NULL,
  PRIMARY KEY (eval_id),
  KEY idx_clinical_evaluation_posting (posting_id),
  KEY idx_clinical_evaluation_evaluator (evaluator_staff_id),
  CONSTRAINT fk_clinical_evaluation_posting
    FOREIGN KEY (posting_id) REFERENCES clinical_posting (posting_id),
  CONSTRAINT fk_clinical_evaluation_evaluator
    FOREIGN KEY (evaluator_staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
