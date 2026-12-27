-- =============================================================================
-- Migration C8: Class attendance sessions, records, and summaries
-- =============================================================================
-- Extends (additive):
--   attendance_session : slot_id nullable (for ad-hoc sessions), offering_id,
--                        section_id (nullable for whole-batch), start_time,
--                        end_time, duration_hours, session_type_id (master_value),
--                        attendance_mode, locked_at, locked_by, unlock_reason,
--                        remarks, is_active, audit columns
--   attendance_record  : status_id (master_value), updated_by, created_at, updated_at
--   attendance_summary : hours_held, hours_attended, updated_at
-- =============================================================================

USE nursing_erp;

ALTER TABLE attendance_session
  MODIFY COLUMN slot_id INT UNSIGNED NULL,
  ADD COLUMN offering_id INT UNSIGNED NULL AFTER slot_id,
  ADD COLUMN section_id INT UNSIGNED NULL AFTER offering_id,
  ADD COLUMN start_time TIME NULL AFTER session_date,
  ADD COLUMN end_time TIME NULL AFTER start_time,
  ADD COLUMN duration_hours DECIMAL(4, 2) NOT NULL DEFAULT 1.00 AFTER end_time,
  ADD COLUMN session_type_id INT UNSIGNED NULL AFTER session_type,
  ADD COLUMN attendance_mode ENUM('manual', 'sheet', 'biometric') NOT NULL DEFAULT 'manual' AFTER session_type_id,
  ADD COLUMN locked_at DATETIME NULL AFTER is_locked,
  ADD COLUMN locked_by INT UNSIGNED NULL AFTER locked_at,
  ADD COLUMN unlock_reason VARCHAR(500) NULL AFTER locked_by,
  ADD COLUMN remarks VARCHAR(500) NULL AFTER unlock_reason,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER remarks,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_attendance_session_offering (offering_id, session_date, is_active),
  ADD KEY idx_attendance_session_section (section_id),
  ADD KEY idx_attendance_session_type_master (session_type_id),
  ADD KEY idx_attendance_session_mode (attendance_mode),
  ADD CONSTRAINT fk_attendance_session_offering
    FOREIGN KEY (offering_id) REFERENCES course_offering (offering_id),
  ADD CONSTRAINT fk_attendance_session_section
    FOREIGN KEY (section_id) REFERENCES section (section_id),
  ADD CONSTRAINT fk_attendance_session_type_master
    FOREIGN KEY (session_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_attendance_session_locked_by
    FOREIGN KEY (locked_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_attendance_session_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

-- Backfill offering_id, section_id, and times for any pre-existing slot-backed sessions
UPDATE attendance_session s
INNER JOIN timetable_slot ts ON ts.slot_id = s.slot_id
SET
  s.offering_id = COALESCE(s.offering_id, ts.offering_id),
  s.section_id = COALESCE(s.section_id, ts.section_id),
  s.start_time = COALESCE(s.start_time, ts.start_time),
  s.end_time = COALESCE(s.end_time, ts.end_time)
WHERE s.slot_id IS NOT NULL;

ALTER TABLE attendance_session
  MODIFY COLUMN offering_id INT UNSIGNED NOT NULL;

ALTER TABLE attendance_record
  ADD COLUMN status_id INT UNSIGNED NULL AFTER status,
  ADD COLUMN updated_by INT UNSIGNED NULL AFTER remark,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER updated_by,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD KEY idx_attendance_record_status_master (status_id),
  ADD CONSTRAINT fk_attendance_record_status_master
    FOREIGN KEY (status_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_attendance_record_updated_by
    FOREIGN KEY (updated_by) REFERENCES user_account (user_id);

ALTER TABLE attendance_summary
  ADD COLUMN hours_held DECIMAL(6, 2) NOT NULL DEFAULT 0.00 AFTER classes_attended,
  ADD COLUMN hours_attended DECIMAL(6, 2) NOT NULL DEFAULT 0.00 AFTER hours_held,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER is_eligible_for_exam;
