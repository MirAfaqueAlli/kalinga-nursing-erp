-- =============================================================================
-- Migration C6: Student leave ledger & docbook print
-- =============================================================================
-- Reuses C4 leave_type, leave_entitlement (programme_id, year_no, ay_id)
-- and leave_balance (person_type='student', enrollment_id, ay_id, leave_type_id).
-- Extends (additive):
--   student_leave_request : ay_id, leave_type_id, days, requires_principal,
--                           coordinator_approved_by, coordinator_decided_on,
--                           approved_by_user_id, decided_on, decision_note, audit cols
--   certificate_request   : cert_type_id (master), purpose, issued_by, serial_no,
--                           remarks, audit cols
-- =============================================================================

USE nursing_erp;

ALTER TABLE student_leave_request
  MODIFY COLUMN leave_type VARCHAR(100) NULL,
  ADD COLUMN ay_id INT UNSIGNED NULL AFTER enrollment_id,
  ADD COLUMN leave_type_id INT UNSIGNED NULL AFTER leave_type,
  ADD COLUMN days DECIMAL(5, 2) NOT NULL DEFAULT 1.00 AFTER to_date,
  ADD COLUMN requires_principal TINYINT(1) NOT NULL DEFAULT 0 AFTER document_url,
  ADD COLUMN coordinator_approved_by INT UNSIGNED NULL AFTER status,
  ADD COLUMN coordinator_decided_on DATETIME NULL AFTER coordinator_approved_by,
  ADD COLUMN approved_by_user_id INT UNSIGNED NULL AFTER approved_by,
  ADD COLUMN decided_on DATETIME NULL AFTER approved_by_user_id,
  ADD COLUMN decision_note VARCHAR(500) NULL AFTER decided_on,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER decision_note,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD KEY idx_student_leave_type (leave_type_id),
  ADD KEY idx_student_leave_ay (ay_id, status),
  ADD CONSTRAINT fk_student_leave_type
    FOREIGN KEY (leave_type_id) REFERENCES leave_type (leave_type_id),
  ADD CONSTRAINT fk_student_leave_ay
    FOREIGN KEY (ay_id) REFERENCES academic_year (ay_id),
  ADD CONSTRAINT fk_student_leave_coord_user
    FOREIGN KEY (coordinator_approved_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_student_leave_approved_user
    FOREIGN KEY (approved_by_user_id) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_student_leave_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

UPDATE student_leave_request slr
INNER JOIN enrollment e ON e.enrollment_id = slr.enrollment_id
SET slr.ay_id = e.ay_id
WHERE slr.ay_id IS NULL;

UPDATE student_leave_request slr
SET slr.days = GREATEST(1, DATEDIFF(slr.to_date, slr.from_date) + 1)
WHERE slr.to_date >= slr.from_date;

UPDATE student_leave_request slr
INNER JOIN leave_type lt
  ON LOWER(TRIM(lt.name)) = LOWER(TRIM(slr.leave_type))
SET slr.leave_type_id = lt.leave_type_id
WHERE slr.leave_type IS NOT NULL AND slr.leave_type_id IS NULL;

ALTER TABLE certificate_request
  ADD COLUMN cert_type_id INT UNSIGNED NULL AFTER cert_type,
  ADD COLUMN purpose VARCHAR(500) NULL AFTER cert_type_id,
  ADD COLUMN issued_by INT UNSIGNED NULL AFTER issued_on,
  ADD COLUMN serial_no VARCHAR(100) NULL AFTER issued_by,
  ADD COLUMN remarks VARCHAR(500) NULL AFTER serial_no,
  ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER remarks,
  ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at,
  ADD COLUMN created_by INT UNSIGNED NULL AFTER updated_at,
  ADD UNIQUE KEY uk_certificate_serial_no (serial_no),
  ADD KEY idx_certificate_type_master (cert_type_id),
  ADD CONSTRAINT fk_certificate_type_master
    FOREIGN KEY (cert_type_id) REFERENCES master_value (value_id),
  ADD CONSTRAINT fk_certificate_issued_by
    FOREIGN KEY (issued_by) REFERENCES user_account (user_id),
  ADD CONSTRAINT fk_certificate_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id);

UPDATE certificate_request cr
INNER JOIN master_type mt ON mt.code = 'cert_type'
INNER JOIN master_value mv
  ON mv.master_type_id = mt.master_type_id
  AND (
    LOWER(mv.code) = LOWER(TRIM(cr.cert_type))
    OR LOWER(mv.label) = LOWER(TRIM(cr.cert_type))
  )
SET cr.cert_type_id = mv.value_id
WHERE cr.cert_type IS NOT NULL AND cr.cert_type_id IS NULL;

UPDATE certificate_request
SET serial_no = CONCAT(
  'CERT-',
  COALESCE(YEAR(issued_on), YEAR(CURDATE())),
  '-',
  LPAD(request_id, 5, '0')
)
WHERE status = 'issued' AND serial_no IS NULL;
