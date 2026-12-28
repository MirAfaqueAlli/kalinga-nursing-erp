-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 93 — Roll No. in the certificates and messages
-- =============================================================================
-- The Roll No. is a student's one number (the user, 28/12/2026). The
-- Admission No. is for admission work and stays on the Transfer Certificate.
-- The Registration No. is not used any more.
--
-- Changes only the ERP's own lines in the saved wording; the college's own
-- text stays as it is. Issued certificates are not touched. Safe to run again.
-- No table is changed.
-- =============================================================================

USE nursing_erp;

SET @nl = CHAR(10 USING utf8mb4), @crnl = CHAR(13, 10 USING utf8mb4);
SET @reg = 'Registration No.: {{registration_no}}', @adm = 'Admission No.: {{admission_no}}', @roll = 'Roll No.: {{roll_no}}';

-- The Registration No. line: out where the Roll No. already stands, else the Roll No. in its place.
UPDATE message_template
SET body = REPLACE(REPLACE(body, CONCAT(@reg, @crnl), ''), CONCAT(@reg, @nl), '')
WHERE code LIKE 'cert\_template\_%' AND INSTR(body, @reg) > 0 AND INSTR(body, '{{roll_no}}') > 0;

UPDATE message_template
SET body = REPLACE(body, @reg, @roll)
WHERE code LIKE 'cert\_template\_%' AND INSTR(body, @reg) > 0;

-- The Admission No. line: the same, except on the Transfer Certificate.
UPDATE message_template
SET body = REPLACE(REPLACE(body, CONCAT(@adm, @crnl), ''), CONCAT(@adm, @nl), '')
WHERE code LIKE 'cert\_template\_%' AND code <> 'cert_template_tc' AND INSTR(body, @adm) > 0 AND INSTR(body, '{{roll_no}}') > 0;

UPDATE message_template
SET body = REPLACE(body, @adm, @roll)
WHERE code LIKE 'cert\_template\_%' AND code <> 'cert_template_tc' AND INSTR(body, @adm) > 0;

-- Fee reminders and the low attendance warning.
UPDATE message_template
SET body = REPLACE(REPLACE(body, '(Admission No. {{admission_no}})', '(Roll No. {{roll_no}})'), '({{admission_no}})', '({{roll_no}})')
WHERE (code LIKE 'fee\_%' OR code = 'attendance_shortage_warning') AND INSTR(body, '{{admission_no}}') > 0;
