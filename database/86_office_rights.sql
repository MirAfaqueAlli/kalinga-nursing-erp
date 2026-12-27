-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 86 — The office's login: its own work, and nothing it can only look at
-- =============================================================================
-- Office Staff gets the Staff Directory (names and contacts), and leaves Core,
-- exam results, lesson plans, study materials, hours and training. Which teacher
-- has which subject is chosen by the Principal and the admin (the user, 27/12/2026).
--
-- certificate_printed  the first time an issued certificate was opened for
--                      printing; until then it is on the office's to-do list.
--                      Certificates issued before this day count as printed.
--
-- Adds one table and changes the rights of one role; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS certificate_printed (
  request_id INT UNSIGNED NOT NULL,
  printed_by INT UNSIGNED NULL,
  printed_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (request_id),
  KEY idx_certificate_printed_by (printed_by),
  CONSTRAINT fk_certificate_printed_request FOREIGN KEY (request_id) REFERENCES certificate_request (request_id),
  CONSTRAINT fk_certificate_printed_by      FOREIGN KEY (printed_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

INSERT IGNORE INTO certificate_printed (request_id, printed_by, printed_at)
SELECT request_id, NULL, issued_on
FROM certificate_request
WHERE issued_on IS NOT NULL AND issued_on < '2026-12-27';

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code = 'staff.profile.view'
WHERE r.name = 'Office Staff';

DELETE rp
FROM role_permission rp
JOIN role r ON r.role_id = rp.role_id AND r.name = 'Office Staff' AND r.is_super = 0
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code IN ('core.institution.view', 'core.department.view', 'core.programme.view', 'core.academic-year.view', 'core.master.view',
                 'academics.offering.add', 'academics.offering.edit', 'assignments.lesson.view', 'assignments.material.view',
                 'hours.record.view', 'hours.record.edit', 'training.program.view', 'exams.result.view');
