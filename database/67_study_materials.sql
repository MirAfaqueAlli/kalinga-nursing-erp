-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 67 — Study materials by unit, with links; Assignments taken out of the ERP
-- =============================================================================
-- study_material: a material can belong to a unit of the syllabus (none: the
-- whole subject), can be a link instead of a file, and keeps the name and size
-- of its file.
--
-- The Assignments section was removed on 24/12/2026 (not needed). Only its
-- permissions go from the roles; its tables stay as they are.
--
-- Run it once: a second run stops with "Duplicate column name" and changes nothing.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

ALTER TABLE study_material
  ADD COLUMN unit_id    INT UNSIGNED  NULL AFTER offering_id,
  ADD COLUMN link_url   VARCHAR(500)  NULL AFTER file_url,
  ADD COLUMN file_name  VARCHAR(255)  NULL AFTER link_url,
  ADD COLUMN file_size  INT UNSIGNED  NULL AFTER file_name,   -- bytes
  ADD KEY idx_study_material_unit (unit_id),
  ADD CONSTRAINT fk_study_material_unit FOREIGN KEY (unit_id) REFERENCES syllabus_unit (unit_id);

DELETE rp
FROM role_permission rp
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code LIKE 'assignments.assignment.%'
   OR p.code LIKE 'assignments.submission.%'
   OR p.code = 'assignments.material.deactivate';

DELETE FROM permission
WHERE code LIKE 'assignments.assignment.%'
   OR code LIKE 'assignments.submission.%'
   OR code = 'assignments.material.deactivate';
