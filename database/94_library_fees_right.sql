-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 94 — Library: an amount comes off the fees again
-- =============================================================================
-- A late, lost or damaged book amount that is on a student's fees already is
-- taken off by the Principal only, with a reason (the user, 28/12/2026).
--
-- One new right for the Principal and the super roles. Safe to run again.
-- No table is changed.
-- =============================================================================

USE nursing_erp;

INSERT INTO permission (code, module, description)
SELECT 'library.fine.unbill', 'library', 'Take a library amount off a student''s fees again, with a reason'
WHERE NOT EXISTS (SELECT 1 FROM permission WHERE code = 'library.fine.unbill');

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code = 'library.fine.unbill'
WHERE r.name = 'Principal' OR r.is_super = 1;
