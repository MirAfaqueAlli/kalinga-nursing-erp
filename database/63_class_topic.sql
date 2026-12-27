-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 63 — What was taught in each class
-- =============================================================================
-- Nothing is removed and no data is changed.
--
-- class_topic: one row per class that has attendance: the unit of the syllabus,
-- the topic in the teacher's own words, or both. A class without a row has no
-- topic written yet.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE class_topic (
  session_id   INT UNSIGNED  NOT NULL,           -- the class (attendance_session)
  unit_id      INT UNSIGNED  NULL,               -- NULL: the subject has no such unit
  topic        VARCHAR(255)  NULL,
  written_by   INT UNSIGNED  NULL,
  created_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (session_id),
  KEY idx_class_topic_unit (unit_id),
  CONSTRAINT fk_class_topic_session FOREIGN KEY (session_id) REFERENCES attendance_session (session_id),
  CONSTRAINT fk_class_topic_unit FOREIGN KEY (unit_id) REFERENCES syllabus_unit (unit_id),
  CONSTRAINT fk_class_topic_written_by FOREIGN KEY (written_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
