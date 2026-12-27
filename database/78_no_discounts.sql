-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 78 — Nobody can reduce a student's fees
-- =============================================================================
-- Discounts were taken out of the ERP (the college, 25/12/2026). Their right goes
-- from the roles and a request still waiting is closed. The tables stay.
--
-- Safe to run again. Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

DELETE rp
FROM role_permission rp
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code = 'fees.discount.approve';

DELETE FROM permission WHERE code = 'fees.discount.approve';

UPDATE permission SET description = 'Give and change student fee plans and add invoice lines'
WHERE code = 'fees.billing.assign';

UPDATE discount_request
SET status = 'withdrawn', decided_at = UTC_TIMESTAMP(), note = 'Discounts are not given any more'
WHERE status = 'asked';
