-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 70 — The exam cell takes fees and approves refunds
-- =============================================================================
-- No online payment company: a fee paid by UPI or bank transfer is entered by
-- hand by the exam cell, which also approves refunds (the college, 25/12/2026).
-- Only adds rights to the "Exam Cell" role; safe to run again.
-- =============================================================================

USE nursing_erp;

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code IN ('fees.payment.collect', 'fees.refund.approve')
WHERE r.name = 'Exam Cell';
