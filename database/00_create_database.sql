-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 00 — Database bootstrap
-- =============================================================================
-- Run files in numeric order (see run_all.sql or migrate.sh).
-- Foreign key checks are left ENABLED; files are ordered so every referenced
-- table already exists. The only circular reference (department.head_staff_id
-- <-> staff.dept_id) is resolved in 12_foreign_keys.sql.

CREATE DATABASE IF NOT EXISTS nursing_erp
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE nursing_erp;

-- Create a dedicated application user (adjust credentials before use).
-- CREATE USER 'erp_app'@'localhost' IDENTIFIED BY 'change_me';
-- GRANT ALL PRIVILEGES ON nursing_erp.* TO 'erp_app'@'localhost';
-- FLUSH PRIVILEGES;
