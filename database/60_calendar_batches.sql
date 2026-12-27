-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 60 — Academic calendar: batches, staff off, exams without classes
-- =============================================================================
-- Additive only.
--
-- calendar_event_batch: the batches an entry is for. An entry without rows is
-- for the whole college.
--
-- calendar_event_option: whether the staff are off too during a vacation
-- (chosen for each vacation; a Holiday is always a day off).
--
-- exam_option: "No classes during this exam", for the exam's own batch.
--
-- Separate tables instead of new columns, so the app keeps working before this
-- is applied.
--
-- The kinds of entry become Holiday, Vacation and Event. Exams come from the
-- Exams pages, so "Exam Window" is switched off, and so is "Other". Nothing is
-- deleted: entries of these kinds keep them.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE calendar_event_batch (
  event_id  INT UNSIGNED NOT NULL,
  batch_id  INT UNSIGNED NOT NULL,
  PRIMARY KEY (event_id, batch_id),
  KEY idx_calendar_event_batch_batch (batch_id),
  CONSTRAINT fk_calendar_event_batch_event FOREIGN KEY (event_id) REFERENCES calendar_event (event_id),
  CONSTRAINT fk_calendar_event_batch_batch FOREIGN KEY (batch_id) REFERENCES batch (batch_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE calendar_event_option (
  event_id   INT UNSIGNED NOT NULL,
  staff_off  TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id),
  CONSTRAINT fk_calendar_event_option_event FOREIGN KEY (event_id) REFERENCES calendar_event (event_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE exam_option (
  exam_id     INT UNSIGNED NOT NULL,
  no_classes  TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (exam_id),
  CONSTRAINT fk_exam_option_exam FOREIGN KEY (exam_id) REFERENCES exam (exam_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

UPDATE master_value v
JOIN master_type t ON t.master_type_id = v.master_type_id
SET v.label = 'Event'
WHERE t.code = 'calendar_event_type' AND v.code = 'programme';

UPDATE master_value v
JOIN master_type t ON t.master_type_id = v.master_type_id
SET v.is_active = 0
WHERE t.code = 'calendar_event_type' AND v.code IN ('exam_window', 'other');
