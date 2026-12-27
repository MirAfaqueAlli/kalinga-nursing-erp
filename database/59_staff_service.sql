-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 59 — Staff service details and documents
-- =============================================================================
-- Additive only.
--
-- staff_service: one row per staff member who needs it. When and why someone
-- left (cleared if they come back; the audit log keeps the old values), and
-- the last day their council registration is valid.
--
-- staff_document: papers kept on a staff record (appointment letter, ID proof,
-- experience certificate…). Rows are never deleted, only switched off.
--
-- Separate tables instead of new staff columns, so the app keeps working
-- before this is applied.
--
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE staff_service (
  staff_id            INT UNSIGNED NOT NULL,
  left_on             DATE         NULL,
  left_reason         VARCHAR(30)  NULL,
  left_note           VARCHAR(255) NULL,
  council_valid_till  DATE         NULL,
  updated_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updated_by          INT UNSIGNED NULL,
  PRIMARY KEY (staff_id),
  KEY idx_staff_service_council (council_valid_till),
  CONSTRAINT fk_staff_service_staff FOREIGN KEY (staff_id) REFERENCES staff (staff_id),
  CONSTRAINT fk_staff_service_user FOREIGN KEY (updated_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE staff_document (
  doc_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  staff_id    INT UNSIGNED NOT NULL,
  doc_type    VARCHAR(30)  NOT NULL,
  title       VARCHAR(150) NULL,
  file_url    VARCHAR(500) NOT NULL,
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by  INT UNSIGNED NULL,
  PRIMARY KEY (doc_id),
  KEY idx_staff_document_staff (staff_id, is_active),
  CONSTRAINT fk_staff_document_staff FOREIGN KEY (staff_id) REFERENCES staff (staff_id),
  CONSTRAINT fk_staff_document_user FOREIGN KEY (created_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
