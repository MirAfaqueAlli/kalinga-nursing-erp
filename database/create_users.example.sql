-- =============================================================================
-- Application users (template — replace the passwords before running)
-- =============================================================================
-- Creates two least-privilege accounts:
--   erp_migrator : DDL + DML, used by `npm run db:migrate` (MIGRATE_DATABASE_URL)
--   erp_app      : DML only, used by the Next.js application at runtime
--
-- The live accounts were already created on the server. Keep this file in sync
-- so a fresh machine can be provisioned the same way. Never commit real
-- passwords — replace CHANGE_ME below, or run the GRANTs from a secret store.
--
-- Run as an admin, e.g.:
--   mysql -u root -p < create_users.example.sql
-- =============================================================================

USE nursing_erp;

-- Runtime application user ----------------------------------------------------
CREATE USER IF NOT EXISTS 'erp_app'@'localhost' IDENTIFIED BY 'CHANGE_ME_APP';
CREATE USER IF NOT EXISTS 'erp_app'@'127.0.0.1' IDENTIFIED BY 'CHANGE_ME_APP';
GRANT SELECT, INSERT, UPDATE, DELETE ON nursing_erp.* TO 'erp_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON nursing_erp.* TO 'erp_app'@'127.0.0.1';

-- Migration user --------------------------------------------------------------
CREATE USER IF NOT EXISTS 'erp_migrator'@'localhost' IDENTIFIED BY 'CHANGE_ME_MIGRATOR';
CREATE USER IF NOT EXISTS 'erp_migrator'@'127.0.0.1' IDENTIFIED BY 'CHANGE_ME_MIGRATOR';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES
  ON nursing_erp.* TO 'erp_migrator'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES
  ON nursing_erp.* TO 'erp_migrator'@'127.0.0.1';

FLUSH PRIVILEGES;
