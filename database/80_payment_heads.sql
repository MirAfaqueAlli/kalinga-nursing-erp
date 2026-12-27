-- =============================================================================
-- Nursing College ERP — MySQL 8 schema
-- 80 — Which fees each payment paid for
-- =============================================================================
-- payment_head  one row per fee of a payment, saved on the day it is taken, so the
--               report of an old month stays as it is when a bill changes later.
--               bucket: 'head:<fee_head.head_id>', 'late_fine' or 'other'.
--               A row below zero is money given back, or a cancelled receipt.
--
-- Payments taken before this change are shared over the fees of their bill as it is now.
--
-- Only adds; safe to run again. Apply with a DDL-capable user (root / erp_migrator).
-- =============================================================================

USE nursing_erp;

CREATE TABLE IF NOT EXISTS payment_head (
  payment_id INT UNSIGNED  NOT NULL,
  bucket     VARCHAR(20)   NOT NULL,
  amount     DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (payment_id, bucket),
  CONSTRAINT fk_payment_head_payment FOREIGN KEY (payment_id) REFERENCES payment (payment_id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;

INSERT INTO payment_head (payment_id, bucket, amount)
WITH line AS (
  SELECT invoice_id,
         CASE WHEN source = 'late_fine' THEN 'late_fine' WHEN head_id IS NOT NULL THEN CONCAT('head:', head_id) ELSE 'other' END AS bucket,
         amount
  FROM invoice_line
  WHERE is_active = 1 AND source NOT IN ('concession', 'scholarship')
),
fee AS (
  SELECT invoice_id, bucket, SUM(amount) AS charged FROM line GROUP BY invoice_id, bucket HAVING SUM(amount) > 0
),
share AS (
  SELECT p.payment_id, p.amount AS paid, COALESCE(f.bucket, 'other') AS bucket,
         COALESCE(ROUND(p.amount * f.charged / SUM(f.charged) OVER (PARTITION BY p.payment_id), 2), p.amount) AS part,
         ROW_NUMBER() OVER (PARTITION BY p.payment_id ORDER BY f.charged DESC, f.bucket) AS place
  FROM payment p
  LEFT JOIN fee f ON f.invoice_id = p.invoice_id
  WHERE p.amount <> 0 AND NOT EXISTS (SELECT 1 FROM payment_head h WHERE h.payment_id = p.payment_id)
),
-- What rounding leaves over goes to the largest fee.
whole AS (
  SELECT payment_id, bucket,
         part + IF(place = 1, paid - SUM(part) OVER (PARTITION BY payment_id), 0) AS part
  FROM share
)
SELECT payment_id, bucket, part FROM whole WHERE part <> 0;
