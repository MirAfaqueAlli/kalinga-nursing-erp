-- =============================================================================
-- Migration C3 fix: widen grade_scale.grade_point
-- =============================================================================
-- The original column was DECIMAL(3,2), which caps at 9.99, but a standard
-- 10-point grade scale needs 10.00 (grade "O"). Seed data for C3 inserts 10.
-- Widening to DECIMAL(4,2) allows 0.00–99.99.

USE nursing_erp;

ALTER TABLE grade_scale
  MODIFY COLUMN grade_point DECIMAL(4, 2) NULL;
