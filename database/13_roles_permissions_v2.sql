-- =============================================================================
-- Migration: fine-grained permissions (view / add / edit / delete / approve)
-- and the full role set (Super Admin + 11 functional roles).
--
-- Run once against an existing DB, then `npm run db:seed` to repopulate
-- PERMISSION and ROLE_PERMISSION from src/lib/permissions.ts.
-- =============================================================================

USE nursing_erp;

-- 1. Rename the legacy bootstrap role to the requested "Super Admin".
UPDATE role SET name = 'Super Admin' WHERE name = 'Admin';

-- 2. Ensure every role in the requested list exists.
INSERT IGNORE INTO role (name) VALUES
  ('Super Admin'),
  ('Principal'),
  ('Vice-Principal'),
  ('HOD'),
  ('Faculty'),
  ('Clinical Instructor'),
  ('Accountant'),
  ('Exam Cell'),
  ('Librarian'),
  ('Warden'),
  ('Office Staff'),
  ('Student');

-- 3. Clear legacy permission codes and grants. db:seed rebuilds them.
DELETE FROM role_permission;
DELETE FROM permission;
