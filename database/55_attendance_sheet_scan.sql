-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 55 — C18: printed attendance sheets read from a photo (OMR)
-- =============================================================================
-- Additive only.
--
-- attendance_sheet: one printed register for one class (offering, optional
-- timetable slot and section) on one date. The roster is frozen at print time
-- (ordered list of enrollment id, roll no, name) because the boxes on paper are
-- positioned by that order. Each page carries a code strip with sheet_id and
-- the page number, so a photo identifies its own class.
--
-- attendance_sheet_scan: one uploaded photo / scan of one page. `result` holds
-- what was read (ink and mark per box, box corners in the stored image) so the
-- teacher can review it against the photo. Nothing is written to the register
-- until the teacher saves; the saved session is then linked (status 'applied').
-- Scans are never deleted.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE attendance_sheet (
  sheet_id        INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  offering_id     INT UNSIGNED  NOT NULL,
  slot_id         INT UNSIGNED  NULL,
  section_id      INT UNSIGNED  NULL,
  session_id      INT UNSIGNED  NULL,      -- register that existed when printed, if any
  session_date    DATE          NOT NULL,
  start_time      TIME          NULL,      -- ad-hoc classes: rebuilds the take page link
  end_time        TIME          NULL,
  session_type    VARCHAR(30)   NULL,
  heading         VARCHAR(600)  NOT NULL,  -- title and two detail lines, newline-separated
  roster          JSON          NOT NULL,  -- [{enrollmentId, rollNo, name}] in print order
  student_count   INT UNSIGNED  NOT NULL,
  page_count      TINYINT UNSIGNED NOT NULL,
  layout_version  TINYINT UNSIGNED NOT NULL DEFAULT 1,
  printed_by      INT UNSIGNED  NULL,
  printed_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (sheet_id),
  KEY idx_attendance_sheet_target (offering_id, session_date),
  KEY idx_attendance_sheet_slot (slot_id, session_date),
  CONSTRAINT fk_attendance_sheet_offering FOREIGN KEY (offering_id) REFERENCES course_offering (offering_id),
  CONSTRAINT fk_attendance_sheet_slot FOREIGN KEY (slot_id) REFERENCES timetable_slot (slot_id),
  CONSTRAINT fk_attendance_sheet_section FOREIGN KEY (section_id) REFERENCES section (section_id),
  CONSTRAINT fk_attendance_sheet_session FOREIGN KEY (session_id) REFERENCES attendance_session (session_id),
  CONSTRAINT fk_attendance_sheet_printed_by FOREIGN KEY (printed_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE attendance_sheet_scan (
  scan_id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  sheet_id        INT UNSIGNED  NOT NULL,
  page_no         TINYINT UNSIGNED NOT NULL,   -- 0-based
  image_file      VARCHAR(120)  NOT NULL,      -- file name under UPLOAD_DIR/attendance-sheets
  result          JSON          NOT NULL,      -- {width, height, markers, boxes:[{slot, ink, mark, corners}]}
  absent_count    SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  unclear_count   SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  status          ENUM('read', 'applied') NOT NULL DEFAULT 'read',
  session_id      INT UNSIGNED  NULL,          -- register the teacher saved from this scan
  uploaded_by     INT UNSIGNED  NULL,
  uploaded_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  applied_by      INT UNSIGNED  NULL,
  applied_at      DATETIME      NULL,
  PRIMARY KEY (scan_id),
  KEY idx_attendance_sheet_scan_sheet (sheet_id, page_no),
  KEY idx_attendance_sheet_scan_session (session_id),
  CONSTRAINT fk_attendance_sheet_scan_sheet FOREIGN KEY (sheet_id) REFERENCES attendance_sheet (sheet_id),
  CONSTRAINT fk_attendance_sheet_scan_session FOREIGN KEY (session_id) REFERENCES attendance_session (session_id),
  CONSTRAINT fk_attendance_sheet_scan_uploaded_by FOREIGN KEY (uploaded_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_attendance_sheet_scan_applied_by FOREIGN KEY (applied_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
