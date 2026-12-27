-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 69 — What a fee payment was for, and its cheque
-- =============================================================================
-- payment_detail: one row per payment taken from now on.
--   parts          the instalments it paid: [{"no":2,"due":"2027-03-10","amount":1000,"left":2500}]
--   balance_after  what was left to pay right after it, so an old receipt never changes
--   bank_name, cheque_date  of a cheque or demand draft
--
-- Only adds a table; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS payment_detail (
  payment_id    INT UNSIGNED  NOT NULL,
  parts         JSON          NULL,
  balance_after DECIMAL(12,2) NULL,
  bank_name     VARCHAR(120)  NULL,
  cheque_date   DATE          NULL,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (payment_id),
  CONSTRAINT fk_payment_detail_payment FOREIGN KEY (payment_id) REFERENCES payment (payment_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
