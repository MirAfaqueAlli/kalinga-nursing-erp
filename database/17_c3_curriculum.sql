-- =============================================================================
-- Migration C3: Curriculum
-- =============================================================================
-- Creates:
--   curriculum_hours, assessment_component, division_rule
-- Extends (additive):
--   course             : course_type_id (FK -> master_value), is_active, audit cols
--   curriculum_course  : semester_no NULL, sort_order, is_active, audit cols
--   syllabus_unit      : is_active, audit cols
--   exam_type          : is_active, audit cols
--   grade_scale        : is_active, audit cols
-- =============================================================================

USE nursing_erp;

ALTER TABLE course
  ADD COLUMN course_type_id INT UNSIGNED NULL AFTER course_type,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER clinical_hours,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_course_type_master (course_type_id),
  ADD KEY idx_course_active (is_active),
  ADD CONSTRAINT fk_course_type_master
    FOREIGN KEY (course_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_course_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

UPDATE course c
INNER JOIN master_type mt ON mt.code = 'course_type'
INNER JOIN master_value mv
  ON mv.master_type_id = mt.master_type_id
  AND (
    LOWER(mv.code) = LOWER(REPLACE(TRIM(c.course_type), ' ', '_'))
    OR LOWER(mv.label) = LOWER(TRIM(c.course_type))
  )
SET c.course_type_id = mv.value_id
WHERE c.course_type IS NOT NULL AND c.course_type_id IS NULL;

ALTER TABLE curriculum_course
  MODIFY COLUMN semester_no TINYINT UNSIGNED NULL,
  ADD COLUMN sort_order INT NOT NULL DEFAULT 0 AFTER is_elective,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER sort_order,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER pass_marks,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_curriculum_course_order (programme_id, year_no, is_active, sort_order),
  ADD CONSTRAINT fk_curriculum_course_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE syllabus_unit
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER learning_outcome,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_syllabus_unit_active (course_id, is_active, unit_no),
  ADD CONSTRAINT fk_syllabus_unit_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

CREATE TABLE IF NOT EXISTS curriculum_hours (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  cc_id             INT UNSIGNED NOT NULL,
  component_id      INT UNSIGNED NOT NULL,
  recommended_hours INT UNSIGNED NOT NULL DEFAULT 0,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by        INT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_curriculum_hours_cc_comp (cc_id, component_id),
  KEY idx_curriculum_hours_comp (component_id),
  CONSTRAINT fk_curriculum_hours_cc
    FOREIGN KEY (cc_id) REFERENCES curriculum_course (cc_id),
  CONSTRAINT fk_curriculum_hours_comp
    FOREIGN KEY (component_id) REFERENCES master_value (value_id),
  CONSTRAINT fk_curriculum_hours_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS assessment_component (
  component_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  cc_id        INT UNSIGNED NOT NULL,
  name         VARCHAR(100) NOT NULL,
  max_marks    INT UNSIGNED NOT NULL DEFAULT 0,
  pass_marks   INT UNSIGNED NOT NULL DEFAULT 0,
  sort_order   INT          NOT NULL DEFAULT 0,
  is_active    TINYINT(1)   NOT NULL DEFAULT 1,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by   INT UNSIGNED NULL,
  PRIMARY KEY (component_id),
  UNIQUE KEY uk_assessment_component_cc_name (cc_id, name),
  KEY idx_assessment_component_order (cc_id, is_active, sort_order),
  CONSTRAINT fk_assessment_component_cc
    FOREIGN KEY (cc_id) REFERENCES curriculum_course (cc_id),
  CONSTRAINT fk_assessment_component_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE exam_type
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER weightage,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_exam_type_active (is_active),
  ADD CONSTRAINT fk_exam_type_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE grade_scale
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER grade_point,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_grade_scale_active (is_active),
  ADD CONSTRAINT fk_grade_scale_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

CREATE TABLE IF NOT EXISTS division_rule (
  rule_id    INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  min_pct    DECIMAL(5, 2) NOT NULL,
  label      VARCHAR(100)  NOT NULL,
  sort_order INT           NOT NULL DEFAULT 0,
  is_active  TINYINT(1)    NOT NULL DEFAULT 1,
  created_at DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by INT UNSIGNED  NULL,
  PRIMARY KEY (rule_id),
  UNIQUE KEY uk_division_rule_label (label),
  KEY idx_division_rule_order (is_active, min_pct, sort_order),
  CONSTRAINT fk_division_rule_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

-- Backfill curriculum_hours from legacy course.{theory,lab,clinical}_hours if present
INSERT IGNORE INTO curriculum_hours (cc_id, component_id, recommended_hours)
SELECT cc.cc_id, mv.value_id, c.theory_hours
FROM curriculum_course cc
INNER JOIN course c ON c.course_id = cc.course_id
INNER JOIN master_type mt ON mt.code = 'hour_component'
INNER JOIN master_value mv ON mv.master_type_id = mt.master_type_id AND mv.code = 'theory'
WHERE c.theory_hours > 0;

INSERT IGNORE INTO curriculum_hours (cc_id, component_id, recommended_hours)
SELECT cc.cc_id, mv.value_id, c.lab_hours
FROM curriculum_course cc
INNER JOIN course c ON c.course_id = cc.course_id
INNER JOIN master_type mt ON mt.code = 'hour_component'
INNER JOIN master_value mv ON mv.master_type_id = mt.master_type_id AND mv.code = 'practical'
WHERE c.lab_hours > 0;

INSERT IGNORE INTO curriculum_hours (cc_id, component_id, recommended_hours)
SELECT cc.cc_id, mv.value_id, c.clinical_hours
FROM curriculum_course cc
INNER JOIN course c ON c.course_id = cc.course_id
INNER JOIN master_type mt ON mt.code = 'hour_component'
INNER JOIN master_value mv ON mv.master_type_id = mt.master_type_id AND mv.code = 'clinical'
WHERE c.clinical_hours > 0;

-- Backfill assessment_component from legacy curriculum_course.{internal_max,external_max}
INSERT IGNORE INTO assessment_component (cc_id, name, max_marks, pass_marks, sort_order)
SELECT cc.cc_id, 'Internal', COALESCE(cc.internal_max, 0), 0, 10
FROM curriculum_course cc
WHERE cc.internal_max IS NOT NULL AND cc.internal_max > 0;

INSERT IGNORE INTO assessment_component (cc_id, name, max_marks, pass_marks, sort_order)
SELECT cc.cc_id, 'Council', COALESCE(cc.external_max, 0), COALESCE(cc.pass_marks, 0), 20
FROM curriculum_course cc
WHERE cc.external_max IS NOT NULL AND cc.external_max > 0;
