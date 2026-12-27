-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 51 — Fees: scholarship disbursements (sanctioned vs received)
-- =============================================================================
-- Additive only. A scholarship award is credited to the student's invoice when
-- it is sanctioned (billing). This table records the money the college then
-- actually receives from the provider against that sanction, one row per
-- receipt, so "sanctioned vs disbursed" can be tracked and chased.
--
--   scholarship_disbursement
--     student_scholarship_id  the award (FK → student_scholarship)
--     amount                  rupees received (> 0)
--     received_on             date the money arrived
--     reference               UTR / cheque no / sanction order no (required)
--     mode_id                 payment_mode master value (NEFT, cheque, …), optional
--     entry_token             one form submission; several rows share it when a
--                             provider's lump-sum release is entered for many
--                             students at once. UNIQUE with the award, so a
--                             double-submitted form records nothing twice.
--     status                  recorded | cancelled (never deleted; a mistaken
--                             entry is cancelled with a reason)
--
-- student_scholarship.disbursed_amount stays as the running total of recorded
-- rows, and its status moves to 'disbursed' once the full sanction is received
-- (back to 'sanctioned' if a receipt is cancelled). No backfill: every
-- disbursed_amount was 0 when this was written.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE scholarship_disbursement (
  disbursement_id         INT UNSIGNED   NOT NULL AUTO_INCREMENT,
  student_scholarship_id  INT UNSIGNED   NOT NULL,
  amount                  DECIMAL(12, 2) NOT NULL,
  received_on             DATE           NOT NULL,
  reference               VARCHAR(100)   NOT NULL,
  mode_id                 INT UNSIGNED   NULL,
  note                    VARCHAR(255)   NULL,
  entry_token             CHAR(36)       NOT NULL,
  status                  ENUM('recorded', 'cancelled') NOT NULL DEFAULT 'recorded',
  cancel_reason           VARCHAR(255)   NULL,
  cancelled_by            INT UNSIGNED   NULL,
  cancelled_at            DATETIME       NULL,
  created_by              INT UNSIGNED   NULL,
  created_at              DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              DATETIME       NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (disbursement_id),
  UNIQUE KEY uk_sch_disb_entry (entry_token, student_scholarship_id),
  KEY idx_sch_disb_award (student_scholarship_id, status),
  KEY idx_sch_disb_received_on (received_on),
  CONSTRAINT fk_sch_disb_award
    FOREIGN KEY (student_scholarship_id) REFERENCES student_scholarship (id),
  CONSTRAINT fk_sch_disb_mode
    FOREIGN KEY (mode_id) REFERENCES master_value (value_id),
  CONSTRAINT fk_sch_disb_cancelled_by
    FOREIGN KEY (cancelled_by) REFERENCES user_account (user_id),
  CONSTRAINT fk_sch_disb_created_by
    FOREIGN KEY (created_by) REFERENCES user_account (user_id),
  CONSTRAINT chk_sch_disb_amount CHECK (amount > 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
