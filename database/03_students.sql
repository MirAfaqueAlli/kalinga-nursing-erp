-- =============================================================================
-- Module 2 — Admissions and students
-- =============================================================================
-- Tables: admission_application, application_document, student, guardian,
--         student_document, student_health, batch, section, enrollment,
--         certificate_request, alumni

USE nursing_erp;

CREATE TABLE admission_application (
  application_id INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  programme_id   INT UNSIGNED    NOT NULL,
  ay_id          INT UNSIGNED    NOT NULL,
  applicant_name VARCHAR(255)    NOT NULL,
  dob            DATE            NULL,
  qualification  VARCHAR(255)    NULL,
  entrance_score DECIMAL(5, 2)   NULL,
  status         VARCHAR(30)     NOT NULL DEFAULT 'applied',
  applied_on     DATE            NOT NULL,
  PRIMARY KEY (application_id),
  KEY idx_admission_application_programme (programme_id),
  KEY idx_admission_application_ay (ay_id),
  KEY idx_admission_application_status (status),
  CONSTRAINT fk_admission_application_programme
    FOREIGN KEY (programme_id) REFERENCES programme (programme_id),
  CONSTRAINT fk_admission_application_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE application_document (
  doc_id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  application_id INT UNSIGNED  NOT NULL,
  doc_type       VARCHAR(100)  NOT NULL,
  file_url       VARCHAR(500)  NULL,
  verified       TINYINT(1)    NOT NULL DEFAULT 0,
  PRIMARY KEY (doc_id),
  KEY idx_application_document_application (application_id),
  CONSTRAINT fk_application_document_application
    FOREIGN KEY (application_id) REFERENCES admission_application (application_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE student (
  student_id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id              INT UNSIGNED NULL,
  application_id       INT UNSIGNED NULL,
  admission_no         VARCHAR(50)  NOT NULL,
  council_enrollment_no VARCHAR(100) NULL,
  name                 VARCHAR(255) NOT NULL,
  gender               VARCHAR(20)  NULL,
  dob                  DATE         NULL,
  blood_group          VARCHAR(5)   NULL,
  category             VARCHAR(50)  NULL,
  photo_url            VARCHAR(500) NULL,
  status               VARCHAR(30)  NOT NULL DEFAULT 'active',
  admission_date       DATE         NULL,
  PRIMARY KEY (student_id),
  UNIQUE KEY uk_student_admission_no (admission_no),
  UNIQUE KEY uk_student_user (user_id),
  KEY idx_student_application (application_id),
  KEY idx_student_status (status),
  CONSTRAINT fk_student_user
    FOREIGN KEY (user_id) REFERENCES user_account (user_id),
  CONSTRAINT fk_student_application
    FOREIGN KEY (application_id) REFERENCES admission_application (application_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE guardian (
  guardian_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id  INT UNSIGNED NOT NULL,
  name        VARCHAR(255) NOT NULL,
  relation    VARCHAR(50)  NULL,
  phone       VARCHAR(20)  NULL,
  address     VARCHAR(500) NULL,
  is_primary  TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (guardian_id),
  KEY idx_guardian_student (student_id),
  CONSTRAINT fk_guardian_student
    FOREIGN KEY (student_id) REFERENCES student (student_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE student_document (
  doc_id     INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED  NOT NULL,
  doc_type   VARCHAR(100)  NOT NULL,
  file_url   VARCHAR(500)  NULL,
  verified   TINYINT(1)    NOT NULL DEFAULT 0,
  PRIMARY KEY (doc_id),
  KEY idx_student_document_student (student_id),
  CONSTRAINT fk_student_document_student
    FOREIGN KEY (student_id) REFERENCES student (student_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE student_health (
  health_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id    INT UNSIGNED NOT NULL,
  checkup_type  VARCHAR(100) NOT NULL,
  checkup_date  DATE         NULL,
  result        VARCHAR(255) NULL,
  remarks       TEXT         NULL,
  PRIMARY KEY (health_id),
  KEY idx_student_health_student (student_id),
  CONSTRAINT fk_student_health_student
    FOREIGN KEY (student_id) REFERENCES student (student_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE batch (
  batch_id            INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  programme_id        INT UNSIGNED     NOT NULL,
  start_year          SMALLINT UNSIGNED NOT NULL,
  end_year            SMALLINT UNSIGNED NOT NULL,
  name                VARCHAR(150)     NOT NULL,
  coordinator_staff_id INT UNSIGNED    NULL,
  PRIMARY KEY (batch_id),
  KEY idx_batch_programme (programme_id),
  KEY idx_batch_coordinator (coordinator_staff_id),
  CONSTRAINT fk_batch_programme
    FOREIGN KEY (programme_id) REFERENCES programme (programme_id),
  CONSTRAINT fk_batch_coordinator
    FOREIGN KEY (coordinator_staff_id) REFERENCES staff (staff_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE section (
  section_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id   INT UNSIGNED NOT NULL,
  name       VARCHAR(50)  NOT NULL,
  capacity   INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (section_id),
  UNIQUE KEY uk_section_batch_name (batch_id, name),
  CONSTRAINT fk_section_batch
    FOREIGN KEY (batch_id) REFERENCES batch (batch_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE enrollment (
  enrollment_id INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  student_id    INT UNSIGNED  NOT NULL,
  batch_id      INT UNSIGNED  NOT NULL,
  ay_id         INT UNSIGNED  NOT NULL,
  section_id    INT UNSIGNED  NULL,
  year_no       TINYINT UNSIGNED NOT NULL,
  semester_no   TINYINT UNSIGNED NOT NULL,
  roll_no       VARCHAR(50)   NULL,
  status        VARCHAR(30)   NOT NULL DEFAULT 'active',
  PRIMARY KEY (enrollment_id),
  UNIQUE KEY uk_enrollment_batch_roll (batch_id, roll_no),
  KEY idx_enrollment_student (student_id),
  KEY idx_enrollment_ay (ay_id),
  KEY idx_enrollment_section (section_id),
  KEY idx_enrollment_status (status),
  CONSTRAINT fk_enrollment_student
    FOREIGN KEY (student_id) REFERENCES student (student_id),
  CONSTRAINT fk_enrollment_batch
    FOREIGN KEY (batch_id) REFERENCES batch (batch_id),
  CONSTRAINT fk_enrollment_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id),
  CONSTRAINT fk_enrollment_section
    FOREIGN KEY (section_id) REFERENCES section (section_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE certificate_request (
  request_id   INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id   INT UNSIGNED NOT NULL,
  cert_type    VARCHAR(100) NOT NULL,
  status       VARCHAR(30)  NOT NULL DEFAULT 'pending',
  requested_on DATE         NULL,
  issued_on    DATE         NULL,
  PRIMARY KEY (request_id),
  KEY idx_certificate_request_student (student_id),
  KEY idx_certificate_request_status (status),
  CONSTRAINT fk_certificate_request_student
    FOREIGN KEY (student_id) REFERENCES student (student_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE alumni (
  alumni_id          INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  student_id         INT UNSIGNED     NOT NULL,
  graduation_year    SMALLINT UNSIGNED NULL,
  current_employer   VARCHAR(255)     NULL,
  designation        VARCHAR(150)     NULL,
  contact            VARCHAR(100)     NULL,
  PRIMARY KEY (alumni_id),
  UNIQUE KEY uk_alumni_student (student_id),
  CONSTRAINT fk_alumni_student
    FOREIGN KEY (student_id) REFERENCES student (student_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
