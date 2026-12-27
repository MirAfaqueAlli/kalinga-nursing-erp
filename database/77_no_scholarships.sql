-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 77 — Scholarships taken out of the ERP for now
-- =============================================================================
-- The college does not need scholarships for now (25/12/2026). Their rights go
-- from the roles, their email is switched off, and a grievance about fees no
-- longer mentions them. The scholarship tables stay as they are (all empty).
--
-- Safe to run again. Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

DELETE rp
FROM role_permission rp
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code LIKE 'fees.scholarship.%';

DELETE FROM permission WHERE code LIKE 'fees.scholarship.%';

UPDATE permission SET description = 'Give and change student fee plans, apply discounts, and add invoice lines'
WHERE code = 'fees.billing.assign' AND description LIKE '%scholarship%';

UPDATE permission SET description = 'Approve, refuse or take away discounts on a student''s bill'
WHERE code = 'fees.discount.approve' AND description LIKE '%scholarship%';

UPDATE message_template SET is_active = 0 WHERE code = 'scholarship_application_update';

UPDATE master_value SET label = 'Fees' WHERE label = 'Fees & scholarships';
