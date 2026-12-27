-- =============================================================================
-- Migration C9: Student instruction & clinical hours tracking
-- =============================================================================
-- Creates:
--   student_hours(id, enrollment_id, cc_id, component_id, obtained_hours,
--                 source ['attendance'|'manual'], reason_for_manual, updated_by,
--                 created_at, updated_at)
--   UK: (enrollment_id, cc_id, component_id)
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS student_hours (
  id                INT UNSIGNED                  NOT NULL AUTO_INCREMENT,
  enrollment_id     INT UNSIGNED                  NOT NULL,
  cc_id             INT UNSIGNED                  NOT NULL,
  component_id      INT UNSIGNED                  NOT NULL,
  obtained_hours    DECIMAL(7, 2)                 NOT NULL DEFAULT 0.00,
  source            ENUM('attendance', 'manual')  NOT NULL DEFAULT 'attendance',
  reason_for_manual VARCHAR(500)                  NULL,
  updated_by        INT UNSIGNED                  NULL,
  created_at        DATETIME                      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME                      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_student_hours_enr_cc_comp (enrollment_id, cc_id, component_id),
  KEY idx_student_hours_cc_comp (cc_id, component_id),
  KEY idx_student_hours_enrollment (enrollment_id),
  CONSTRAINT fk_student_hours_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_student_hours_cc
    FOREIGN KEY (cc_id) REFERENCES curriculum_course (cc_id),
  CONSTRAINT fk_student_hours_comp
    FOREIGN KEY (component_id) REFERENCES master_value (value_id),
  CONSTRAINT fk_student_hours_updated_by
    FOREIGN KEY (updated_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
