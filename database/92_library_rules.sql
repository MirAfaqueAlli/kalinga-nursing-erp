-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 92 — Library: no made-up lending rules
-- =============================================================================
-- The first rules (2 books for 14 days, staff 30 days, a fine of 2 a day, 500
-- for a lost book) were examples, not the college's. Its borrower register has
-- up to 3 books at once, no due date and no fine (the user, 28/12/2026).
-- Memberships no longer end every year.
--
-- Changes a rule only while it is still the example; safe to run again.
-- No table is changed.
-- =============================================================================

USE nursing_erp;

UPDATE system_setting
SET value = JSON_OBJECT(
  'student', JSON_OBJECT('maxBooks', 3, 'loanDays', NULL, 'maxRenewals', 1),
  'staff', JSON_OBJECT('maxBooks', 5, 'loanDays', NULL, 'maxRenewals', 2))
WHERE `key` = 'library.loan_rules'
  AND value = CAST('{"student": {"maxBooks": 2, "loanDays": 14, "maxRenewals": 1}, "staff": {"maxBooks": 5, "loanDays": 30, "maxRenewals": 2}}' AS JSON);

UPDATE system_setting SET value = CAST('0' AS JSON) WHERE `key` = 'library.fine_per_day' AND value = CAST('2' AS JSON);
UPDATE system_setting SET value = CAST('0' AS JSON) WHERE `key` = 'library.lost_book_charge' AND value = CAST('500' AS JSON);

UPDATE library_member SET valid_till = NULL WHERE valid_till IS NOT NULL;
