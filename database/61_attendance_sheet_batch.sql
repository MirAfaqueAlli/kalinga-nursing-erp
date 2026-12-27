-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 61 — Paper attendance sheets printed in bulk for a batch
-- =============================================================================
-- Nothing is removed and no data is changed.
--
-- attendance_sheet_set: sheets printed together for a batch (or one of its
-- sections). The students are kept as they were printed, because the boxes on
-- the paper follow that order.
--
-- attendance_sheet: one paper copy, with its own number. A copy is no longer
-- printed for a class and day, so these columns may now be empty; the class is
-- known when the photo of the sheet is saved (attendance_sheet_scan.session_id).
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE attendance_sheet_set (
  set_id          INT UNSIGNED      NOT NULL AUTO_INCREMENT,
  batch_id        INT UNSIGNED      NOT NULL,
  section_id      INT UNSIGNED      NULL,      -- NULL: the whole batch
  title           VARCHAR(255)      NOT NULL,  -- printed at the top
  roster          JSON              NOT NULL,  -- [{enrollmentId, rollNo, name}] in print order
  student_count   INT UNSIGNED      NOT NULL,
  page_count      TINYINT UNSIGNED  NOT NULL,
  copies          SMALLINT UNSIGNED NOT NULL,
  printed_by      INT UNSIGNED      NULL,
  printed_at      DATETIME          NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (set_id),
  KEY idx_attendance_sheet_set_batch (batch_id),
  CONSTRAINT fk_attendance_sheet_set_batch FOREIGN KEY (batch_id) REFERENCES batch (batch_id),
  CONSTRAINT fk_attendance_sheet_set_section FOREIGN KEY (section_id) REFERENCES section (section_id),
  CONSTRAINT fk_attendance_sheet_set_printed_by FOREIGN KEY (printed_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

ALTER TABLE attendance_sheet
  ADD COLUMN set_id INT UNSIGNED NULL AFTER sheet_id,
  MODIFY COLUMN offering_id   INT UNSIGNED     NULL,
  MODIFY COLUMN session_date  DATE             NULL,
  MODIFY COLUMN heading       VARCHAR(600)     NULL,
  MODIFY COLUMN roster        JSON             NULL,
  MODIFY COLUMN student_count INT UNSIGNED     NULL,
  MODIFY COLUMN page_count    TINYINT UNSIGNED NULL,
  ADD KEY idx_attendance_sheet_set (set_id),
  ADD CONSTRAINT fk_attendance_sheet_set FOREIGN KEY (set_id) REFERENCES attendance_sheet_set (set_id);
