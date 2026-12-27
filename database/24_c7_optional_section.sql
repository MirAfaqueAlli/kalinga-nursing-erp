-- =============================================================================
-- Migration C7: Make timetable_slot.section_id optional (batch-wise default)
-- =============================================================================
-- Allows weekly timetable slots to target an entire batch (section_id IS NULL)
-- or a specific section/division whenever a batch is split into sections.
-- =============================================================================

USE nursing_erp;

ALTER TABLE timetable_slot
  MODIFY COLUMN section_id INT UNSIGNED NULL;
