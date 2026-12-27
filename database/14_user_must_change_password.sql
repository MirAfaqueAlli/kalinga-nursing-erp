-- =============================================================================
-- Migration: temporary-password flag on user accounts.
--
-- Adds `must_change_password` so accounts created with a temporary password are
-- forced to set a new one on first login.
--
-- Run once (DDL-capable user, e.g. erp_migrator or root):
--   ALTER TABLE user_account ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0;
-- =============================================================================

USE nursing_erp;

ALTER TABLE user_account ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0;
