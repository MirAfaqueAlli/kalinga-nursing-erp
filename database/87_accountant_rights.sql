-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 87 — The Accountant's login: who a student is and how to reach the family
-- =============================================================================
-- student.profile.contact  every student's photo, name, batch, phone, address,
--                          parents and guardians; no papers, health, religion,
--                          category, docbook or download
--
-- The Accountant gets it instead of the whole record, and leaves Admissions,
-- Core and Training (the user, 27/12/2026). The admin can change this in Core, Roles.
--
-- Changes rights of one role, no other data; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

INSERT INTO permission (code, module, description)
SELECT 'student.profile.contact', 'student', 'See who every student is and how to reach the family, without papers, health, religion or category'
WHERE NOT EXISTS (SELECT 1 FROM permission WHERE code = 'student.profile.contact');

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code = 'student.profile.contact'
WHERE r.name = 'Accountant' OR r.is_super = 1;

DELETE rp
FROM role_permission rp
JOIN role r ON r.role_id = rp.role_id AND r.name = 'Accountant' AND r.is_super = 0
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code IN ('student.profile.view', 'student.application.view', 'student.batch.view', 'core.institution.view', 'training.program.view');
