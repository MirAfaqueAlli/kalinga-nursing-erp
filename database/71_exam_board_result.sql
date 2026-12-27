-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 71 — The result of a board or university exam
-- =============================================================================
-- The college's own student record writes a final exam as one total for each
-- paper (69 of 100, internal marks included), a roll number given for that exam,
-- and the date the board gave out the result.
--
-- exam_board:          the board's result date of an exam.
-- exam_roll:           a student's roll number for one exam.
-- exam_paper_internal: a paper whose marks are the total with the internal
--                      marks, and which internal part that is (NULL: not any more).
--
-- Only adds tables; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS exam_board (
  exam_id     INT UNSIGNED NOT NULL,
  result_date DATE         NULL,
  updated_by  INT UNSIGNED NULL,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (exam_id),
  CONSTRAINT fk_exam_board_exam FOREIGN KEY (exam_id) REFERENCES exam (exam_id),
  CONSTRAINT fk_exam_board_user FOREIGN KEY (updated_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS exam_roll (
  exam_id       INT UNSIGNED NOT NULL,
  enrollment_id INT UNSIGNED NOT NULL,
  roll_no       VARCHAR(40)  NULL,
  updated_by    INT UNSIGNED NULL,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (exam_id, enrollment_id),
  UNIQUE KEY uk_exam_roll_no (exam_id, roll_no),
  KEY idx_exam_roll_enrollment (enrollment_id),
  CONSTRAINT fk_exam_roll_exam FOREIGN KEY (exam_id) REFERENCES exam (exam_id),
  CONSTRAINT fk_exam_roll_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_exam_roll_user FOREIGN KEY (updated_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS exam_paper_internal (
  schedule_id  INT UNSIGNED NOT NULL,
  component_id INT UNSIGNED NULL,
  PRIMARY KEY (schedule_id),
  KEY idx_exam_paper_internal_component (component_id),
  CONSTRAINT fk_exam_paper_internal_paper FOREIGN KEY (schedule_id) REFERENCES exam_schedule (schedule_id),
  CONSTRAINT fk_exam_paper_internal_part FOREIGN KEY (component_id) REFERENCES assessment_component (component_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
