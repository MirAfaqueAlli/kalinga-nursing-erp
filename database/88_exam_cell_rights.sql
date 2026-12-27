-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 88 — The Exam Cell's login: it prepares the results, the Principal publishes
-- =============================================================================
-- The Exam Cell keeps exams, marks, hall tickets, re-evaluation and its fee work.
-- Publishing, taking back and holding results stays with the Principal and the
-- admin. Of a student it sees who it is and how to reach the family (with date of
-- birth, registration no. and category, on the page itself), and the Staff
-- Directory for exam duties. Admissions, Core, hours, lesson plans and the
-- clinical log books leave its menu (the user, 27/12/2026).
--
-- Changes rights of one role, no other data; safe to run again. Run 87 first.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

INSERT INTO permission (code, module, description)
SELECT 'student.profile.contact', 'student', 'See who every student is and how to reach the family, without papers, health, religion or category'
WHERE NOT EXISTS (SELECT 1 FROM permission WHERE code = 'student.profile.contact');

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code IN ('student.profile.contact', 'staff.profile.view')
WHERE r.name = 'Exam Cell';

DELETE rp
FROM role_permission rp
JOIN role r ON r.role_id = rp.role_id AND r.name = 'Exam Cell' AND r.is_super = 0
JOIN permission p ON p.permission_id = rp.permission_id
WHERE p.code IN ('exams.result.publish', 'exams.mark.enter', 'student.profile.view', 'student.batch.view', 'core.institution.view',
                 'core.academic-year.view', 'hours.record.view', 'assignments.lesson.view', 'clinical.procedure.view', 'clinical.logbook.view');
