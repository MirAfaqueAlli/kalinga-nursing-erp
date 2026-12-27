-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 72 — Discounts approved by the Principal, extra charges with their own date
-- =============================================================================
-- discount_request: a discount (or a scholarship given by the office) asked for
--   by Accounts and decided by the Principal. The bill changes only when approved.
-- fee_charge: the instalment that belongs to an extra charge, and who took the
--   charge away again and why.
-- The right to approve discounts goes to the Principal and the super admin.
--
-- Only adds; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS discount_request (
  request_id     INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  enrollment_id  INT UNSIGNED  NOT NULL,
  scholarship_id INT UNSIGNED  NULL,
  amount         DECIMAL(12,2) NOT NULL,
  reason         VARCHAR(255)  NOT NULL,
  status         ENUM('asked','approved','refused','withdrawn') NOT NULL DEFAULT 'asked',
  asked_by       INT UNSIGNED  NOT NULL,
  asked_at       DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_by     INT UNSIGNED  NULL,
  decided_at     DATETIME      NULL,
  note           VARCHAR(255)  NULL,
  concession_id  INT UNSIGNED  NULL,
  award_id       INT UNSIGNED  NULL,
  PRIMARY KEY (request_id),
  KEY idx_discount_request_enrollment (enrollment_id, status),
  KEY idx_discount_request_status (status, asked_at),
  CONSTRAINT fk_discount_request_enrollment  FOREIGN KEY (enrollment_id)  REFERENCES enrollment (enrollment_id),
  CONSTRAINT fk_discount_request_scholarship FOREIGN KEY (scholarship_id) REFERENCES scholarship (scholarship_id),
  CONSTRAINT fk_discount_request_asked       FOREIGN KEY (asked_by)       REFERENCES user_account (user_id),
  CONSTRAINT fk_discount_request_decided     FOREIGN KEY (decided_by)     REFERENCES user_account (user_id),
  CONSTRAINT fk_discount_request_concession  FOREIGN KEY (concession_id)  REFERENCES concession (concession_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS fee_charge (
  line_id        INT UNSIGNED  NOT NULL,
  installment_id INT UNSIGNED  NOT NULL,
  removed_by     INT UNSIGNED  NULL,
  removed_at     DATETIME      NULL,
  remove_reason  VARCHAR(255)  NULL,
  PRIMARY KEY (line_id),
  UNIQUE KEY uk_fee_charge_installment (installment_id),
  CONSTRAINT fk_fee_charge_line        FOREIGN KEY (line_id)        REFERENCES invoice_line (line_id),
  CONSTRAINT fk_fee_charge_installment FOREIGN KEY (installment_id) REFERENCES fee_installment (installment_id),
  CONSTRAINT fk_fee_charge_removed     FOREIGN KEY (removed_by)     REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

INSERT INTO permission (code, module, description)
VALUES ('fees.discount.approve', 'fees', 'Approve, refuse or take away discounts and scholarships on a student''s bill')
ON DUPLICATE KEY UPDATE description = VALUES(description);

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM role r
JOIN permission p ON p.code = 'fees.discount.approve'
WHERE r.name = 'Principal' OR r.is_super = 1;
