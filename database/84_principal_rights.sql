-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 84 — The admin's pages are not for the Principal
-- =============================================================================
-- Users, Roles, Masters, Settings, Templates and Outbox leave the Principal's
-- menu (the user, 26/12/2026). The Principal could only look at them. The other
-- rights stay, and the admin can give these back in Core, Roles.
--
-- Takes rights from one role, no other data; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

DELETE rp
FROM role_permission rp
JOIN role r ON r.role_id = rp.role_id AND r.name = 'Principal' AND r.is_super = 0
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code IN ('core.user.view', 'core.role.view', 'core.master.view',
                 'core.setting.view', 'core.template.view', 'core.outbox.view');
