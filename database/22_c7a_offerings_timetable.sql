-- =============================================================================
-- Migration C7 (Part A): Course offerings, timetable, substitutes & calendar
-- =============================================================================
-- Extends (additive):
--   course_offering  : is_active, created_at, updated_at, created_by
--   offering_faculty : role_id (FK -> master_value), is_active, created_at, updated_at, created_by
--   timetable_slot   : slot_type_id (FK -> master_value), is_active, created_at, updated_at, created_by
--   substitution     : leave_id (FK -> staff_leave), original_staff_id (FK -> staff),
--                      status, requested_on, decided_on, uk_substitution_slot_date, audit cols
--   calendar_event   : event_type_id (FK -> master_value), is_holiday, description, is_active, audit cols
-- =============================================================================

USE nursing_erp;

ALTER TABLE course_offering
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER coordinator_staff_id,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_course_offering_active (batch_id, ay_id, is_active),
  ADD CONSTRAINT fk_course_offering_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE offering_faculty
  ADD COLUMN role_id INT UNSIGNED NULL AFTER role,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER role_id,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_offering_faculty_role_master (role_id),
  ADD CONSTRAINT fk_offering_faculty_role_master
    FOREIGN KEY (role_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_offering_faculty_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE timetable_slot
  ADD COLUMN slot_type_id INT UNSIGNED NULL AFTER slot_type,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER valid_to,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_timetable_slot_type_master (slot_type_id),
  ADD KEY idx_timetable_slot_active (section_id, day_of_week, is_active),
  ADD CONSTRAINT fk_timetable_slot_type_master
    FOREIGN KEY (slot_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_timetable_slot_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE substitution
  ADD COLUMN leave_id INT UNSIGNED NULL AFTER sub_date,
  ADD COLUMN original_staff_id INT UNSIGNED NULL AFTER leave_id,
  ADD COLUMN status VARCHAR(30) NOT NULL DEFAULT 'open' AFTER substitute_staff_id,
  ADD COLUMN requested_on DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER reason,
  ADD COLUMN decided_on DATETIME NULL AFTER requested_on,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER decided_on,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD UNIQUE KEY uk_substitution_slot_date (slot_id, sub_date),
  ADD KEY idx_substitution_leave (leave_id),
  ADD KEY idx_substitution_original (original_staff_id),
  ADD KEY idx_substitution_status_date (status, sub_date),
  ADD CONSTRAINT fk_substitution_leave
    FOREIGN KEY (leave_id) REFERENCES staff_leave (leave_id),
  ADD CONSTRAINT fk_substitution_original_staff
    FOREIGN KEY (original_staff_id) REFERENCES staff (staff_id),
  ADD CONSTRAINT fk_substitution_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

ALTER TABLE calendar_event
  ADD COLUMN event_type_id INT UNSIGNED NULL AFTER event_type,
  ADD COLUMN description VARCHAR(500) NULL AFTER end_date,
  ADD COLUMN is_holiday TINYINT(1) NOT NULL DEFAULT 0 AFTER description,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER is_holiday,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER is_active,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_calendar_event_type_master (event_type_id),
  ADD KEY idx_calendar_event_holiday (is_holiday, start_date, end_date, is_active),
  ADD CONSTRAINT fk_calendar_event_type_master
    FOREIGN KEY (event_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_calendar_event_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

UPDATE substitution sub
INNER JOIN timetable_slot ts ON ts.slot_id = sub.slot_id
SET sub.original_staff_id = ts.staff_id
WHERE sub.original_staff_id IS NULL AND ts.staff_id IS NOT NULL;
