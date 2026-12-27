-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 75 — Receipts: cancelled receipts and returned cheques
-- =============================================================================
-- receipt_cancel: a receipt that no longer counts, because it was typed wrong or
--   its cheque came back from the bank. The payment and its receipt stay; a row
--   with the same amount below zero in `payment` takes the money off again.
--   One row per payment, so a receipt can be cancelled only once.
-- The time on the first receipts was 5½ hours early (it was kept in UTC). Only
--   those payments are corrected; their date does not change.
--
-- Only adds a table; safe to run again.
-- Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS receipt_cancel (
  payment_id          INT UNSIGNED NOT NULL,
  kind                ENUM('receipt_cancelled', 'cheque_returned') NOT NULL,
  reversal_payment_id INT UNSIGNED NOT NULL,
  happened_on         DATE         NOT NULL,
  reason              VARCHAR(200) NOT NULL,
  charge_line_id      INT UNSIGNED NULL,
  cancelled_by        INT UNSIGNED NOT NULL,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (payment_id),
  UNIQUE KEY uk_receipt_cancel_reversal (reversal_payment_id),
  KEY idx_receipt_cancel_user (cancelled_by),
  CONSTRAINT fk_receipt_cancel_payment  FOREIGN KEY (payment_id) REFERENCES payment (payment_id),
  CONSTRAINT fk_receipt_cancel_reversal FOREIGN KEY (reversal_payment_id) REFERENCES payment (payment_id),
  CONSTRAINT fk_receipt_cancel_charge   FOREIGN KEY (charge_line_id) REFERENCES invoice_line (line_id),
  CONSTRAINT fk_receipt_cancel_user     FOREIGN KEY (cancelled_by) REFERENCES user_account (user_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

UPDATE payment
SET paid_on = DATE_ADD(paid_on, INTERVAL 330 MINUTE)
WHERE TIMESTAMPDIFF(SECOND, paid_on, created_at) BETWEEN 19790 AND 19810
  AND DATE(DATE_ADD(paid_on, INTERVAL 330 MINUTE)) = DATE(paid_on);
