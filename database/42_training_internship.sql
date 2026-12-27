-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 42 — Add-on training (TRAINING_PROGRAM / TRAINING_ENROLLMENT: BLS, ACLS,
--      NCLEX, IELTS, OET …) and the mandatory final-year INTERNSHIP record
-- =============================================================================
-- Additive: three new tables, nothing existing changes. Placement (recruiters,
-- drives, offers) stays out of scope.
--
--   training_program     A programme students register for. status:
--                        draft | open (registration open) | closed (registration
--                        closed) | completed | cancelled. seats = 0 means no
--                        limit; fee = 0 means free. Optional eligibility by
--                        programme and minimum year.
--   training_enrollment  One row per student per programme. status:
--                        registered (seat confirmed) | waitlisted | cancelled
--                        (by the student) | withdrawn (by staff, or programme
--                        cancelled) | completed | not_completed. The fee is one
--                        C11 invoice line (invoice_line_id); a reversal is a C11
--                        concession (fee_reversal_concession_id).
--   internship           One row per final-year enrollment: the internship
--                        course (curriculum_course with internship hours),
--                        period, required hours, mentor. status: active |
--                        completed | discontinued. Hours done come from C16
--                        duty attendance on rotations for that course (read,
--                        never copied here).
--
-- Apply with a DDL-capable user (root / erp_migrator), then the training seed
-- step for permissions, masters and settings.
-- =============================================================================

USE nursing_erp;

CREATE TABLE training_program (
  program_id          INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  title               VARCHAR(200)     NOT NULL,
  category_id         INT UNSIGNED     NULL,
  provider            VARCHAR(150)     NULL,
  description         TEXT             NULL,
  trainer             VARCHAR(150)     NULL,
  venue               VARCHAR(200)     NULL,
  schedule            VARCHAR(255)     NULL,
  start_date          DATE             NOT NULL,
  end_date            DATE             NOT NULL,
  total_hours         DECIMAL(6,1)     NOT NULL DEFAULT 0,
  seats               INT UNSIGNED     NOT NULL DEFAULT 0,
  fee                 DECIMAL(12,2)    NOT NULL DEFAULT 0,
  programme_id        INT UNSIGNED     NULL,
  min_year_no         TINYINT UNSIGNED NULL,
  registration_closes DATE             NULL,
  gives_certificate   TINYINT(1)       NOT NULL DEFAULT 1,
  status              VARCHAR(20)      NOT NULL DEFAULT 'draft',
  cancel_reason       VARCHAR(500)     NULL,
  published_at        DATETIME         NULL,
  published_by        INT UNSIGNED     NULL,
  created_by          INT UNSIGNED     NULL,
  created_at          DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (program_id),
  KEY idx_training_program_status (status, start_date),
  CONSTRAINT fk_training_program_category  FOREIGN KEY (category_id)  REFERENCES master_value (value_id),
  CONSTRAINT fk_training_program_programme FOREIGN KEY (programme_id) REFERENCES programme (programme_id),
  CONSTRAINT fk_training_program_published FOREIGN KEY (published_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_training_program_created   FOREIGN KEY (created_by)   REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE training_enrollment (
  id                        INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  program_id                INT UNSIGNED  NOT NULL,
  student_id                INT UNSIGNED  NOT NULL,
  enrollment_id             INT UNSIGNED  NOT NULL,
  status                    VARCHAR(20)   NOT NULL DEFAULT 'registered',
  registered_at             DATETIME      NOT NULL,
  registered_by             INT UNSIGNED  NULL,
  confirmed_at              DATETIME      NULL,
  fee_amount                DECIMAL(12,2) NOT NULL DEFAULT 0,
  invoice_line_id           INT UNSIGNED  NULL,
  fee_reversal_concession_id INT UNSIGNED NULL,
  cancelled_at              DATETIME      NULL,
  cancelled_by              INT UNSIGNED  NULL,
  cancel_reason             VARCHAR(500)  NULL,
  outcome_note              VARCHAR(255)  NULL,
  outcome_at                DATETIME      NULL,
  outcome_by                INT UNSIGNED  NULL,
  certificate_no            VARCHAR(40)   NULL,
  certificate_issued_on     DATE          NULL,
  created_at                DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_training_enrollment (program_id, student_id),
  UNIQUE KEY uk_training_enrollment_certificate (certificate_no),
  KEY idx_training_enrollment_status (program_id, status, registered_at),
  KEY idx_training_enrollment_student (student_id),
  CONSTRAINT fk_training_enrollment_program    FOREIGN KEY (program_id)    REFERENCES training_program (program_id),
  CONSTRAINT fk_training_enrollment_student    FOREIGN KEY (student_id)    REFERENCES student (student_id),
  CONSTRAINT fk_training_enrollment_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_training_enrollment_registered FOREIGN KEY (registered_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_training_enrollment_cancelled  FOREIGN KEY (cancelled_by)  REFERENCES user_account (user_id),
  CONSTRAINT fk_training_enrollment_outcome    FOREIGN KEY (outcome_by)    REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE internship (
  internship_id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  enrollment_id          INT UNSIGNED  NOT NULL,
  cc_id                  INT UNSIGNED  NOT NULL,
  start_date             DATE          NOT NULL,
  end_date               DATE          NOT NULL,
  hours_required         INT UNSIGNED  NOT NULL DEFAULT 0,
  mentor_staff_id        INT UNSIGNED  NULL,
  status                 VARCHAR(20)   NOT NULL DEFAULT 'active',
  extension_count        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  extension_reason       VARCHAR(500)  NULL,
  performance_code       VARCHAR(50)   NULL,
  remarks                VARCHAR(500)  NULL,
  completed_on           DATE          NULL,
  certificate_no         VARCHAR(40)   NULL,
  certificate_issued_on  DATE          NULL,
  discontinued_reason    VARCHAR(500)  NULL,
  created_by             INT UNSIGNED  NULL,
  updated_by             INT UNSIGNED  NULL,
  created_at             DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (internship_id),
  UNIQUE KEY uk_internship_enrollment (enrollment_id),
  UNIQUE KEY uk_internship_certificate (certificate_no),
  KEY idx_internship_status (status, end_date),
  KEY idx_internship_mentor (mentor_staff_id),
  CONSTRAINT fk_internship_enrollment FOREIGN KEY (enrollment_id)   REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_internship_cc         FOREIGN KEY (cc_id)           REFERENCES curriculum_course (cc_id),
  CONSTRAINT fk_internship_mentor     FOREIGN KEY (mentor_staff_id) REFERENCES staff (staff_id),
  CONSTRAINT fk_internship_created    FOREIGN KEY (created_by)      REFERENCES user_account (user_id),
  CONSTRAINT fk_internship_updated    FOREIGN KEY (updated_by)      REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
