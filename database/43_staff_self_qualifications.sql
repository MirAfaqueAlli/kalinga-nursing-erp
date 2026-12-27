-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 43 — Staff self-service qualifications with office verification, and
--      council registration number change requests
-- =============================================================================
-- Additive: four columns on faculty_qualification and one new table.
--
--   faculty_qualification  verification_status: pending | verified | rejected.
--                          A staff member adds their own as pending; the office
--                          (staff.profile.edit) verifies or rejects with a
--                          reason. Rows that already exist were entered by the
--                          office, so they are marked verified.
--   faculty_profile_request
--                          A staff member proposes a new value for one
--                          office-owned profile field, with proof. Only
--                          field_code 'council_faculty_reg_no' is used today.
--                          status: pending | approved | rejected | withdrawn.
--                          Approval writes the value to faculty_profile.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

ALTER TABLE faculty_qualification
  ADD COLUMN verification_status VARCHAR(20) NOT NULL DEFAULT 'pending' AFTER file_url,
  ADD COLUMN verified_by INT UNSIGNED NULL AFTER verification_status,
  ADD COLUMN verified_at DATETIME NULL AFTER verified_by,
  ADD COLUMN rejection_reason VARCHAR(500) NULL AFTER verified_at,
  ADD KEY idx_faculty_qual_verification (verification_status, is_active),
  ADD CONSTRAINT fk_faculty_qual_verified_by
    FOREIGN KEY (verified_by) REFERENCES user_account (user_id);

UPDATE faculty_qualification SET verification_status = 'verified';

CREATE TABLE faculty_profile_request (
  request_id      INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  staff_id        INT UNSIGNED  NOT NULL,
  field_code      VARCHAR(50)   NOT NULL,
  current_value   VARCHAR(255)  NULL,
  proposed_value  VARCHAR(255)  NOT NULL,
  proof_file_url  VARCHAR(500)  NULL,
  note            VARCHAR(500)  NULL,
  status          VARCHAR(20)   NOT NULL DEFAULT 'pending',
  requested_by    INT UNSIGNED  NOT NULL,
  decided_by      INT UNSIGNED  NULL,
  decided_at      DATETIME      NULL,
  decision_note   VARCHAR(500)  NULL,
  created_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by      INT UNSIGNED  NULL,
  PRIMARY KEY (request_id),
  KEY idx_fpr_staff_field_status (staff_id, field_code, status),
  KEY idx_fpr_status (status),
  CONSTRAINT fk_fpr_staff FOREIGN KEY (staff_id) REFERENCES staff (staff_id),
  CONSTRAINT fk_fpr_requested_by FOREIGN KEY (requested_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_fpr_decided_by FOREIGN KEY (decided_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_fpr_created_by FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
