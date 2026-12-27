-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 85 — Teachers see the students they teach, not every student
-- =============================================================================
-- student.profile.taught  a short card of the students in the batches one
--                         teaches; the full record of the batch one coordinates
--
-- Faculty and Clinical Instructor get it instead of the rights to see every
-- student, print every docbook and open Batches, Institution and the vaccination
-- list (the user, 27/12/2026). The admin can change this in Core, Roles.
--
-- Changes rights of two roles, no other data; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

INSERT INTO permission (code, module, description)
SELECT 'student.profile.taught', 'student', 'See the students of batches you teach, and the full record of batches you coordinate'
WHERE NOT EXISTS (SELECT 1 FROM permission WHERE code = 'student.profile.taught');

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code = 'student.profile.taught'
WHERE r.name IN ('Faculty', 'Clinical Instructor') OR r.is_super = 1;

DELETE rp
FROM role_permission rp
JOIN role r ON r.role_id = rp.role_id AND r.name IN ('Faculty', 'Clinical Instructor') AND r.is_super = 0
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code IN ('student.profile.view', 'student.docbook.view', 'student.batch.view', 'core.institution.view',
                 'clinical.health.view', 'clinical.health.record');
