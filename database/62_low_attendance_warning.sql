-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 62 — Low attendance: who sends warnings, and a simpler warning email
-- =============================================================================
-- No table changes. Safe to run again.
--
-- 1. Only the batch coordinator, Principal, Vice-Principal and administrators
--    send warnings. A coordinator needs no right for it: the ERP checks who
--    coordinates the batch. Faculty and Office Staff therefore lose the right to
--    warn every batch.
-- 2. The email gets the shorter text, unless somebody has changed it in
--    Core > Message Templates.
--
-- Apply with root / erp_migrator.
-- =============================================================================

USE nursing_erp;
SET NAMES utf8mb4;

DELETE rp
FROM role_permission rp
JOIN role r USING (role_id)
JOIN permission p USING (permission_id)
WHERE r.name IN ('Faculty', 'Office Staff')
  AND p.code = 'attendance.warning.send';

UPDATE permission
SET description = 'Warn students whose attendance is low, and their parents (a teacher: only of batches they coordinate)'
WHERE code = 'attendance.warning.send';

UPDATE message_template
SET subject = 'Low attendance: {{student_name}}',
    body = CONCAT_WS('\n',
    'Hello {{recipient_name}},',
    '',
    'The attendance of {{student_name}} (Admission No. {{admission_no}}) is below the minimum.',
    '',
    'Low in: {{short_subjects}}',
    'Overall: {{attendance_summary_line}}',
    'Minimum: {{min_theory_pct}} in theory and {{min_practical_pct}} in practical, in every subject',
    '',
    'A student below the minimum may not be allowed to sit the exams. Please attend all classes from now on, and meet the batch coordinator.',
    '',
    'The student can see all classes here: {{action_url}}',
    '',
    '{{institution_name}}'),
    updated_at = CURRENT_TIMESTAMP
WHERE code = 'attendance_shortage_warning'
  AND body = CONCAT_WS('\n',
    'Hello {{recipient_name}},',
    '',
    'This is an attendance shortage notice for {{student_name}} (Admission No. {{admission_no}}, Batch: {{batch_name}}).',
    '',
    'Overall Attendance: {{attendance_summary_line}}',
    'Theory Attendance: {{theory_pct}} (Required: {{min_theory_pct}})',
    'Practical Attendance: {{practical_pct}} (Required: {{min_practical_pct}})',
    'Affected Subject(s): {{short_subjects}}',
    '',
    'Please meet your Batch Coordinator or Faculty Advisor immediately to avoid examination ineligibility.',
    '',
    'View detailed breakdown on Attendance → My Attendance ({{action_url}}).');
