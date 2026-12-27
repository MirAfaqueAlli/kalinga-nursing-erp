-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 73 — Details for the docbook, and the pass marks a result was published with
-- =============================================================================
-- student_record:        what the college's cumulative record asks for and the
--                        ERP has nowhere else: help, activities, awards, dates.
-- student_record_year:   for each year of study, the remark next to the leave
--                        and the rank a board gave (rank_2: Part-II of a year).
-- curriculum_weeks:      weeks of practical training of a subject.
-- curriculum_year_weeks: weeks of theory of a year.
-- exam_pass_mark:        the pass percentage of the student's category when the
--                        result was published (NULL: the paper's own pass marks).
--
-- Also fills in the GNM weeks as printed on the college's own record, where none
-- were entered yet. Only adds; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS student_record (
  student_id    INT UNSIGNED NOT NULL,
  monetary_help VARCHAR(500) NULL,
  activities    VARCHAR(500) NULL,
  awards        VARCHAR(500) NULL,
  completed_on  DATE         NULL,
  registered_on DATE         NULL,
  updated_by    INT UNSIGNED NULL,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id),
  CONSTRAINT fk_student_record_student FOREIGN KEY (student_id) REFERENCES student (student_id),
  CONSTRAINT fk_student_record_user FOREIGN KEY (updated_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS student_record_year (
  student_id   INT UNSIGNED     NOT NULL,
  year_no      TINYINT UNSIGNED NOT NULL,
  leave_remark VARCHAR(255)     NULL,
  rank_1       VARCHAR(20)      NULL,
  rank_2       VARCHAR(20)      NULL,
  updated_by   INT UNSIGNED     NULL,
  updated_at   DATETIME         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (student_id, year_no),
  CONSTRAINT fk_student_record_year_student FOREIGN KEY (student_id) REFERENCES student (student_id),
  CONSTRAINT fk_student_record_year_user FOREIGN KEY (updated_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS curriculum_weeks (
  cc_id           INT UNSIGNED  NOT NULL,
  practical_weeks DECIMAL(4,1)  NULL,
  PRIMARY KEY (cc_id),
  CONSTRAINT fk_curriculum_weeks_course FOREIGN KEY (cc_id) REFERENCES curriculum_course (cc_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS curriculum_year_weeks (
  programme_id INT UNSIGNED     NOT NULL,
  year_no      TINYINT UNSIGNED NOT NULL,
  theory_weeks DECIMAL(4,1)     NULL,
  PRIMARY KEY (programme_id, year_no),
  CONSTRAINT fk_curriculum_year_weeks_programme FOREIGN KEY (programme_id) REFERENCES programme (programme_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS exam_pass_mark (
  exam_id       INT UNSIGNED NOT NULL,
  enrollment_id INT UNSIGNED NOT NULL,
  pass_pct      DECIMAL(5,2) NULL,
  PRIMARY KEY (exam_id, enrollment_id),
  KEY idx_exam_pass_mark_enrollment (enrollment_id),
  CONSTRAINT fk_exam_pass_mark_exam FOREIGN KEY (exam_id) REFERENCES exam (exam_id),
  CONSTRAINT fk_exam_pass_mark_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollment (enrollment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The weeks of the college's own GNM record; what was entered already stays.
INSERT IGNORE INTO curriculum_weeks (cc_id, practical_weeks)
SELECT cc.cc_id, w.weeks
FROM curriculum_course cc
JOIN course c ON c.course_id = cc.course_id
JOIN programme p ON p.programme_id = cc.programme_id AND p.name = 'GNM'
JOIN (
  SELECT 'GNM103' AS code, 22 AS weeks UNION ALL SELECT 'GNM104', 8
  UNION ALL SELECT 'GNM201', 20 UNION ALL SELECT 'GNM203', 8 UNION ALL SELECT 'GNM204', 8
  UNION ALL SELECT 'GNM301', 14 UNION ALL SELECT 'GNM302', 4
  UNION ALL SELECT 'GNM307', 6 UNION ALL SELECT 'GNM308', 6 UNION ALL SELECT 'GNM309', 2
  UNION ALL SELECT 'GNM310', 8 UNION ALL SELECT 'GNM311', 2
) w ON w.code = CONVERT(c.code USING utf8mb4) COLLATE utf8mb4_0900_ai_ci
WHERE cc.is_active = 1;

INSERT IGNORE INTO curriculum_year_weeks (programme_id, year_no, theory_weeks)
SELECT p.programme_id, y.year_no, y.weeks
FROM programme p
JOIN (SELECT 1 AS year_no, 16 AS weeks UNION ALL SELECT 2, 10) y
WHERE p.name = 'GNM';
