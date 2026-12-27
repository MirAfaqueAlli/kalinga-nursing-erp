-- =============================================================================
-- Migration C5: Admission and student biodata (docbook)
-- =============================================================================
-- Creates:
--   student_address, previous_education
-- Extends (additive):
--   admission_application : father_name, mother_name, gender, gender_id, phone, email,
--                           category_id, religion_id, photo_url, is_hosteller, status_id,
--                           remarks, draft_data, intake_override_reason, audit cols
--   application_document  : doc_type_id (FK -> master_value), document_number_enc,
--                           document_number_masked, verified_by, verified_on, remark,
--                           is_active, audit cols
--   student               : father_name, mother_name, gender_id, blood_group_id,
--                           category_id, religion_id, phone, email, audit cols
--   guardian              : relation_id (FK -> master_value), email, is_active, audit cols
--   student_document      : doc_type_id (FK -> master_value), number_masked_or_encrypted,
--                           number_masked, remarks, is_active, audit cols
--   student_health        : checkup_type_id (FK -> master_value), file_url, is_active, audit cols
--   enrollment            : is_hosteller (SINGLE SOURCE for hostel status / C11),
--                           status_id (FK -> master_value), audit cols
-- =============================================================================

USE nursing_erp;

ALTER TABLE admission_application
  ADD COLUMN father_name VARCHAR(255) NULL AFTER applicant_name,
  ADD COLUMN mother_name VARCHAR(255) NULL AFTER father_name,
  ADD COLUMN gender VARCHAR(20) NULL AFTER dob,
  ADD COLUMN gender_id INT UNSIGNED NULL AFTER gender,
  ADD COLUMN phone VARCHAR(20) NULL AFTER gender_id,
  ADD COLUMN email VARCHAR(255) NULL AFTER phone,
  ADD COLUMN category_id INT UNSIGNED NULL AFTER email,
  ADD COLUMN religion_id INT UNSIGNED NULL AFTER category_id,
  ADD COLUMN photo_url VARCHAR(500) NULL AFTER entrance_score,
  ADD COLUMN is_hosteller TINYINT(1) NOT NULL DEFAULT 0 AFTER photo_url,
  ADD COLUMN status_id INT UNSIGNED NULL AFTER status,
  ADD COLUMN remarks VARCHAR(500) NULL AFTER applied_on,
  ADD COLUMN draft_data JSON NULL AFTER remarks,
  ADD COLUMN intake_override_reason VARCHAR(500) NULL AFTER draft_data,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER intake_override_reason,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_admission_app_gender (gender_id),
  ADD KEY idx_admission_app_category (category_id),
  ADD KEY idx_admission_app_religion (religion_id),
  ADD KEY idx_admission_app_status_master (status_id),
  ADD CONSTRAINT fk_admission_app_gender
    FOREIGN KEY (gender_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_admission_app_category
    FOREIGN KEY (category_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_admission_app_religion
    FOREIGN KEY (religion_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_admission_app_status_master
    FOREIGN KEY (status_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_admission_app_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE application_document
  ADD COLUMN doc_type_id INT UNSIGNED NULL AFTER doc_type,
  ADD COLUMN document_number_enc TEXT NULL AFTER file_url,
  ADD COLUMN document_number_masked VARCHAR(100) NULL AFTER document_number_enc,
  ADD COLUMN verified_by INT UNSIGNED NULL AFTER verified,
  ADD COLUMN verified_on DATETIME NULL AFTER verified_by,
  ADD COLUMN remark VARCHAR(500) NULL AFTER verified_on,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER remark,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_app_doc_type_master (doc_type_id),
  ADD KEY idx_app_doc_active (application_id, is_active),
  ADD CONSTRAINT fk_app_doc_type_master
    FOREIGN KEY (doc_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_app_doc_verified_by
    FOREIGN KEY (verified_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_app_doc_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE student
  ADD COLUMN father_name VARCHAR(255) NULL AFTER name,
  ADD COLUMN mother_name VARCHAR(255) NULL AFTER father_name,
  ADD COLUMN gender_id INT UNSIGNED NULL AFTER gender,
  ADD COLUMN blood_group_id INT UNSIGNED NULL AFTER blood_group,
  ADD COLUMN category_id INT UNSIGNED NULL AFTER category,
  ADD COLUMN religion_id INT UNSIGNED NULL AFTER category_id,
  ADD COLUMN phone VARCHAR(20) NULL AFTER religion_id,
  ADD COLUMN email VARCHAR(255) NULL AFTER phone,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER admission_date,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_student_gender_master (gender_id),
  ADD KEY idx_student_blood_master (blood_group_id),
  ADD KEY idx_student_category_master (category_id),
  ADD KEY idx_student_religion_master (religion_id),
  ADD CONSTRAINT fk_student_gender_master
    FOREIGN KEY (gender_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_student_blood_master
    FOREIGN KEY (blood_group_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_student_category_master
    FOREIGN KEY (category_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_student_religion_master
    FOREIGN KEY (religion_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_student_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

CREATE TABLE IF NOT EXISTS student_address (
  address_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id      INT UNSIGNED NOT NULL,
  address_type    VARCHAR(50)  NULL,
  address_type_id INT UNSIGNED NULL,
  line1           VARCHAR(255) NULL,
  village         VARCHAR(150) NULL,
  post_office     VARCHAR(150) NULL,
  district        VARCHAR(150) NULL,
  state           VARCHAR(100) NULL,
  pin             VARCHAR(20)  NULL,
  is_active       TINYINT(1)   NOT NULL DEFAULT 1,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by      INT UNSIGNED NULL,
  PRIMARY KEY (address_id),
  KEY idx_student_address_student (student_id, is_active),
  KEY idx_student_address_type (address_type_id),
  CONSTRAINT fk_student_address_student
    FOREIGN KEY (student_id) REFERENCES student (student_id),
  CONSTRAINT fk_student_address_type_master
    FOREIGN KEY (address_type_id) REFERENCES master_value (value_id),
  CONSTRAINT fk_student_address_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS previous_education (
  id              INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  student_id      INT UNSIGNED     NOT NULL,
  level_id        INT UNSIGNED     NULL,
  board_id        INT UNSIGNED     NULL,
  school_name     VARCHAR(255)     NOT NULL,
  year_of_passing SMALLINT UNSIGNED NULL,
  marks_obtained  DECIMAL(7, 2)    NULL,
  marks_total     DECIMAL(7, 2)    NULL,
  percentage      DECIMAL(5, 2)    NULL,
  is_active       TINYINT(1)       NOT NULL DEFAULT 1,
  created_at      DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by      INT UNSIGNED     NULL,
  PRIMARY KEY (id),
  KEY idx_prev_edu_student (student_id, is_active),
  KEY idx_prev_edu_level (level_id),
  KEY idx_prev_edu_board (board_id),
  CONSTRAINT fk_prev_edu_student
    FOREIGN KEY (student_id) REFERENCES student (student_id),
  CONSTRAINT fk_prev_edu_level_master
    FOREIGN KEY (level_id) REFERENCES master_value (value_id),
  CONSTRAINT fk_prev_edu_board_master
    FOREIGN KEY (board_id) REFERENCES master_value (value_id),
  CONSTRAINT fk_prev_edu_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE guardian
  ADD COLUMN relation_id INT UNSIGNED NULL AFTER relation,
  ADD COLUMN email VARCHAR(255) NULL AFTER phone,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER is_primary,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_guardian_relation_master (relation_id),
  ADD KEY idx_guardian_active (student_id, is_active),
  ADD CONSTRAINT fk_guardian_relation_master
    FOREIGN KEY (relation_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_guardian_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE student_document
  ADD COLUMN doc_type_id INT UNSIGNED NULL AFTER doc_type,
  ADD COLUMN number_masked_or_encrypted VARCHAR(500) NULL AFTER doc_type_id,
  ADD COLUMN number_masked VARCHAR(100) NULL AFTER number_masked_or_encrypted,
  ADD COLUMN remarks VARCHAR(500) NULL AFTER verified,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER remarks,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_student_doc_type_master (doc_type_id),
  ADD KEY idx_student_doc_active (student_id, is_active),
  ADD CONSTRAINT fk_student_doc_type_master
    FOREIGN KEY (doc_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_student_doc_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE student_health
  ADD COLUMN checkup_type_id INT UNSIGNED NULL AFTER checkup_type,
  ADD COLUMN file_url VARCHAR(500) NULL AFTER remarks,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER file_url,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_student_health_type_master (checkup_type_id),
  ADD KEY idx_student_health_active (student_id, is_active),
  ADD CONSTRAINT fk_student_health_type_master
    FOREIGN KEY (checkup_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_student_health_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE enrollment
  ADD COLUMN is_hosteller TINYINT(1) NOT NULL DEFAULT 0 AFTER roll_no,
  ADD COLUMN status_id INT UNSIGNED NULL AFTER status,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER status_id,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_enrollment_hosteller (is_hosteller, status),
  ADD KEY idx_enrollment_status_master (status_id),
  ADD CONSTRAINT fk_enrollment_status_master
    FOREIGN KEY (status_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_enrollment_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

-- Backfill existing master FKs if matching rows already exist
UPDATE student s
INNER JOIN master_type mt ON mt.code = 'gender'
INNER JOIN master_value mv
  ON mv.master_type_id = mt.master_type_id
  AND (LOWER(mv.code) = LOWER(TRIM(s.gender)) OR LOWER(mv.label) = LOWER(TRIM(s.gender)))
SET s.gender_id = mv.value_id
WHERE s.gender IS NOT NULL AND s.gender_id IS NULL;

UPDATE student s
INNER JOIN master_type mt ON mt.code = 'category'
INNER JOIN master_value mv
  ON mv.master_type_id = mt.master_type_id
  AND (LOWER(mv.code) = LOWER(TRIM(s.category)) OR LOWER(mv.label) = LOWER(TRIM(s.category)))
SET s.category_id = mv.value_id
WHERE s.category IS NOT NULL AND s.category_id IS NULL;

UPDATE student s
INNER JOIN master_type mt ON mt.code = 'blood_group'
INNER JOIN master_value mv
  ON mv.master_type_id = mt.master_type_id
  AND (LOWER(mv.code) = LOWER(TRIM(s.blood_group)) OR LOWER(mv.label) = LOWER(TRIM(s.blood_group)))
SET s.blood_group_id = mv.value_id
WHERE s.blood_group IS NOT NULL AND s.blood_group_id IS NULL;

UPDATE enrollment e
INNER JOIN master_type mt ON mt.code = 'enrollment_status'
INNER JOIN master_value mv
  ON mv.master_type_id = mt.master_type_id
  AND LOWER(mv.code) = LOWER(TRIM(e.status))
SET e.status_id = mv.value_id
WHERE e.status_id IS NULL;
