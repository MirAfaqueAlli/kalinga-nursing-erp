-- =============================================================================
-- Migration C2: College structure
-- =============================================================================
-- Extends (additive):
--   institution   : website (logo_url already exists in live DB)
--   department    : is_active
--   programme     : is_active
--   batch         : is_active
--   section       : is_active
--   room          : room_type_id (FK -> master_value), is_active
--   designation   : is_active
-- =============================================================================

USE nursing_erp;

ALTER TABLE institution
  ADD COLUMN website VARCHAR(500) NULL AFTER email;

ALTER TABLE department
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER head_staff_id,
  ADD KEY idx_department_active (is_active);

ALTER TABLE programme
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER intake_seats,
  ADD KEY idx_programme_active (is_active);

ALTER TABLE batch
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER coordinator_staff_id,
  ADD KEY idx_batch_active (is_active);

ALTER TABLE section
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER capacity,
  ADD KEY idx_section_active (is_active);

ALTER TABLE room
  ADD COLUMN room_type_id INT UNSIGNED NULL AFTER room_type,
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER capacity,
  ADD KEY idx_room_type_master (room_type_id),
  ADD KEY idx_room_active (is_active),
  ADD CONSTRAINT fk_room_type_master
    FOREIGN KEY (room_type_id) REFERENCES master_value (value_id);

-- Backfill room.room_type_id for any existing rows matching room_type master
UPDATE room r
INNER JOIN master_type mt ON mt.code = 'room_type'
INNER JOIN master_value mv
  ON mv.master_type_id = mt.master_type_id
  AND (
    LOWER(mv.code) = LOWER(REPLACE(TRIM(r.room_type), ' ', '_'))
    OR LOWER(mv.label) = LOWER(TRIM(r.room_type))
  )
SET r.room_type_id = mv.value_id
WHERE r.room_type IS NOT NULL AND r.room_type_id IS NULL;

ALTER TABLE designation
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER category,
  ADD KEY idx_designation_active (is_active);
