-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 65 — Lesson plans: topics of each unit, and which class taught them
-- =============================================================================
-- Additive only. Nothing is removed and no data is changed.
-- Run it once: a second run stops with "Duplicate column name" and changes nothing.
--
-- syllabus_unit: a unit can belong to a part of the subject ("Anatomy",
-- "Physiology"), knows how many of its hours are practical, and lists what the
-- syllabus prints under it, one topic per line. `needs_check` marks units that
-- were prepared for the college and that nobody has confirmed yet.
--
-- lesson_plan: one row per topic a teacher plans for a subject of a batch, with
-- the number of classes it needs. Dates are worked out from the timetable, so
-- `planned_date` is no longer filled. `delivered_on` is only for topics that
-- were taught in a class whose attendance is not in the ERP.
--
-- class_lesson: the planned topics taught in a class. A topic can take several
-- classes and a class can cover several topics.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

ALTER TABLE syllabus_unit
  ADD COLUMN part            VARCHAR(80)   NULL AFTER course_id,
  ADD COLUMN sort_order      INT UNSIGNED  NOT NULL DEFAULT 0 AFTER unit_no,   -- the order of the parts
  ADD COLUMN practical_hours INT UNSIGNED  NOT NULL DEFAULT 0 AFTER hours,     -- of `hours`
  ADD COLUMN content         TEXT          NULL AFTER learning_outcome,        -- one topic per line
  ADD COLUMN needs_check     TINYINT(1)    NOT NULL DEFAULT 0 AFTER content;

ALTER TABLE lesson_plan
  ADD COLUMN kind        VARCHAR(20)       NOT NULL DEFAULT 'theory' AFTER topic,   -- 'theory' or 'practical'
  ADD COLUMN classes     TINYINT UNSIGNED  NOT NULL DEFAULT 1 AFTER kind,
  ADD COLUMN sort_order  INT UNSIGNED      NOT NULL DEFAULT 0 AFTER classes,
  ADD COLUMN objectives  TEXT              NULL AFTER remarks,
  ADD COLUMN method      VARCHAR(255)      NULL AFTER objectives,
  ADD COLUMN aids        VARCHAR(255)      NULL AFTER method,
  ADD COLUMN evaluation  VARCHAR(500)      NULL AFTER aids,
  ADD COLUMN books       VARCHAR(500)      NULL AFTER evaluation;

CREATE TABLE class_lesson (
  session_id   INT UNSIGNED  NOT NULL,           -- the class (attendance_session)
  plan_id      INT UNSIGNED  NOT NULL,           -- the topic (lesson_plan)
  created_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (session_id, plan_id),
  KEY idx_class_lesson_plan (plan_id),
  CONSTRAINT fk_class_lesson_session FOREIGN KEY (session_id) REFERENCES attendance_session (session_id),
  CONSTRAINT fk_class_lesson_plan FOREIGN KEY (plan_id) REFERENCES lesson_plan (plan_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
