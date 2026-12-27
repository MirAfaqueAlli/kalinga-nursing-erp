-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 30 — assessment_component: name -> exam_type_id
-- =============================================================================
-- Replaces the free-text `name` column with a proper reference to the global
-- `exam_type` list (Grading -> Exam Types). The per-subject marks (max/pass)
-- stay on assessment_component; the label now comes from exam_type.
--
-- Backfill maps existing names to exam types by exact match, then falls back
-- to the lowest exam_type_id for anything unmatched (safe to review manually).

USE nursing_erp;

-- 1. Add the new column as nullable, populate it, then tighten to NOT NULL.
ALTER TABLE assessment_component
  ADD COLUMN exam_type_id INT UNSIGNED NULL AFTER cc_id;

-- 2. Backfill exact name matches against exam_type.
UPDATE assessment_component ac
  JOIN exam_type et ON et.name = ac.name
  SET ac.exam_type_id = et.exam_type_id;

-- 3. Fallback for any unmatched names (lowest exam_type_id).
UPDATE assessment_component
  SET exam_type_id = (
    SELECT exam_type_id FROM exam_type ORDER BY exam_type_id LIMIT 1
  )
  WHERE exam_type_id IS NULL;

-- 4. Tighten the column, drop the old name column + unique key, add the new key.
ALTER TABLE assessment_component
  DROP INDEX uk_assessment_component_cc_name,
  DROP COLUMN name,
  MODIFY exam_type_id INT UNSIGNED NOT NULL,
  ADD UNIQUE KEY uk_assessment_component_cc_type (cc_id, exam_type_id),
  ADD CONSTRAINT fk_assessment_component_exam_type
    FOREIGN KEY (exam_type_id) REFERENCES exam_type (exam_type_id);
